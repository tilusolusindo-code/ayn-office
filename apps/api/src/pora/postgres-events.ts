import type { PoraEventUpdate } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'
import type { TransactionClient } from '../access/postgres-delegation'

const actor = `WITH actor AS (
  SELECT m.id,m.workspace_id FROM ayn_office.sessions s
  JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL
)`

/** Uses the same workspace lock as invitation issuance before changing the event. */
export function postgresPoraEvents(db:TransactionClient,identity:AccessIdentity,idHash:string,mandateId:string) {
  const credentials=[idHash,identity.subject,identity.email,mandateId]
  return {
    async updateEvent(id:string,input:PoraEventUpdate) {
      return db.transaction(async(tx)=>{
        const allowed=await tx.query(actor+`SELECT w.id FROM ayn_office.workspaces w
          JOIN actor a ON a.workspace_id=w.id FOR UPDATE OF w`,credentials)
        if (!allowed.rows.length) return 'not_found'
        const result=await tx.query(actor+`
          UPDATE ayn_office.pora_events e SET name=$7,description=$8,venue=$9,starts_at_ms=$10,ends_at_ms=$11,
            status=$12,version=e.version+1,updated_by_mandate_id=$4,updated_at=ayn_office.epoch_seconds(),
            synthetic_location_id=CASE WHEN $13::integer=1 THEN $14::text ELSE e.synthetic_location_id END
          FROM actor a JOIN ayn_office.pora_programs p ON p.workspace_id=a.workspace_id
          WHERE e.workspace_id=a.workspace_id AND e.id=$5 AND e.version=$6 AND p.id=e.program_id
            AND p.status IN ('planned','active') AND e.status IN ('planned','active')
            AND ($12=e.status OR $12='cancelled' OR (e.status='planned' AND $12='active')
                OR (e.status='active' AND $12='completed'))
          RETURNING e.id`,[...credentials,id,input.version,input.name,input.description,input.venue,
            Date.parse(input.startsAt),Date.parse(input.endsAt),input.status,Number(input.locationId!==undefined),input.locationId??null])
        if (result.rows.length) return 'updated'
        const visible=await tx.query(actor+`SELECT e.id FROM actor a JOIN ayn_office.pora_events e ON e.workspace_id=a.workspace_id
          WHERE e.id=$5`,[...credentials,id])
        return visible.rows.length?'conflict':'not_found'
      })
    },
  }
}
