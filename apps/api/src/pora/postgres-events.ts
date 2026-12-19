import type { PoraEventCreate, PoraEventsPage, PoraEventsQuery, PoraEventUpdate, PoraProgramCreate, PoraProgramsPage, PoraProgramUpdate } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import { postgresPoraActor } from './postgres-scope'

const actor = postgresPoraActor+
  ', actor AS (SELECT * FROM scoped_actor WHERE can_manage)'
const pageSize = 20
type EventEntry = PoraEventsPage['entries'][number]
type EventRow = Omit<EventEntry,'startsAt'|'endsAt'> & {startsAtMs:number;endsAtMs:number}
type EventPageRow = {can_manage:boolean;id:null} | ({can_manage:boolean;event:EventRow;id:string})

const epoch = 'ayn_office.epoch_seconds()'
const transition = (alias:'p'|'e',status:'$9'|'$12') => `
  ${alias}.status IN ('planned','active')
  AND (${status}=${alias}.status OR ${status}='cancelled'
    OR (${alias}.status='planned' AND ${status}='active')
    OR (${alias}.status='active' AND ${status}='completed'))
`

/** Share the workspace lock with delegation so closure and mandate changes serialize. */
export function postgresPoraEvents(db:QueryClient & TransactionClient,identity:AccessIdentity,idHash:string,mandateId:string) {
  const credentials=[idHash,identity.subject,identity.email,mandateId]
  type Mutation = 'created'|'replayed'|'updated'|'not_found'|'conflict'
  function mutate<T extends Mutation>(operation:(tx:QueryClient)=>Promise<T>):Promise<T|'not_found'> {
    return db.transaction(async tx=>{
      const allowed=await tx.query(actor+`SELECT w.id FROM ayn_office.workspaces w
        JOIN actor a ON a.workspace_id=w.id FOR UPDATE OF w`,credentials)
      return allowed.rows.length ? operation(tx) : 'not_found'
    })
  }
  async function conflictOrMissing(tx:QueryClient,table:'pora_events'|'pora_programs',id:string) {
    const visible=await tx.query(actor+`SELECT 1 FROM actor a
      JOIN ayn_office.${table} target ON target.workspace_id=a.workspace_id WHERE target.id=$5`,[...credentials,id])
    return visible.rows.length ? 'conflict' : 'not_found'
  }

  return {
    async programs(after?:string):Promise<PoraProgramsPage|null> {
      const {rows}=await db.query<{entry:PoraProgramsPage['entries'][number]|null}>(actor+`
        SELECT to_jsonb(page) AS entry FROM actor a LEFT JOIN LATERAL (
          SELECT p.id,p.name,p.description,p.status,p.version,(
            SELECT count(*) FROM ayn_office.pora_events e JOIN ayn_office.pora_event_reports r
              ON r.workspace_id=e.workspace_id AND r.event_id=e.id AND r.status='final'
            WHERE e.workspace_id=p.workspace_id AND e.program_id=p.id
          ) AS "finalReports" FROM ayn_office.pora_programs p
          WHERE p.workspace_id=a.workspace_id AND ($5::text IS NULL OR p.id COLLATE "C">$5)
          ORDER BY p.id COLLATE "C" LIMIT $6
        ) page ON true ORDER BY page.id COLLATE "C"`,[...credentials,after??null,pageSize+1])
      if (!rows.length) return null
      const entries=rows.slice(0,pageSize).flatMap(row=>row.entry?[row.entry]:[])
      return {entries,next:rows.length>pageSize?entries.at(-1)!.id:null}
    },

    async events(input:PoraEventsQuery):Promise<PoraEventsPage|null> {
      const {rows}=await db.query<EventPageRow>(postgresPoraActor+`
        SELECT a.can_manage,page.id,to_jsonb(page) AS event FROM scoped_actor a LEFT JOIN LATERAL (
          SELECT e.id,e.program_id AS "programId",p.name AS "programName",p.status AS "programStatus",
            e.name,e.description,e.venue,e.starts_at_ms::double precision AS "startsAtMs",
            e.ends_at_ms::double precision AS "endsAtMs",e.status,e.version::double precision AS version,
            e.synthetic_location_id AS "locationId"
          FROM ayn_office.pora_events e
          JOIN ayn_office.pora_programs p ON p.workspace_id=e.workspace_id AND p.id=e.program_id
          WHERE e.workspace_id=a.workspace_id AND (a.can_manage OR e.id=a.event_id)
            AND ($5::text IS NULL OR e.id COLLATE "C" > $5) AND ($6::text IS NULL OR p.id=$6)
          ORDER BY e.id COLLATE "C" LIMIT $7
        ) page ON true ORDER BY page.id COLLATE "C"`,[...credentials,input.after??null,input.programId??null,pageSize+1])
      const viewer=rows[0]
      if (!viewer) return null
      const entries=rows.slice(0,pageSize).flatMap(row=>{
        if (row.id===null) return []
        const {startsAtMs,endsAtMs,locationId,...entry}=row.event
        return [{...entry,startsAt:new Date(startsAtMs).toISOString(),endsAt:new Date(endsAtMs).toISOString(),
          ...(locationId ? {locationId} : {})}]
      })
      return {canManage:viewer.can_manage,entries,next:rows.length>pageSize ? entries.at(-1)!.id : null}
    },

    createProgram(input:PoraProgramCreate) {
      const params=[...credentials,input.id,input.name,input.description]
      return mutate(async tx=>{
        const inserted=await tx.query(actor+`
          INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,
            created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
          SELECT a.workspace_id,$5,$6,$7,a.id,a.id,${epoch},${epoch} FROM actor a
          ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id`,params)
        if (inserted.rows.length) return 'created'

        const replay=await tx.query(actor+`SELECT 1 FROM actor a
          JOIN ayn_office.pora_programs p ON p.workspace_id=a.workspace_id
          WHERE p.id=$5 AND p.name=$6 AND p.description=$7 AND p.created_by_mandate_id=a.id AND p.version=1`,params)
        if (replay.rows.length) return 'replayed'
        return conflictOrMissing(tx,'pora_programs',input.id)
      })
    },

    updateProgram(id:string,input:PoraProgramUpdate) {
      return mutate(async tx=>{
        const updated=await tx.query(actor+`
          UPDATE ayn_office.pora_programs p SET name=$7,description=$8,status=$9,
            version=p.version+1,updated_by_mandate_id=a.id,updated_at=${epoch}
          FROM actor a WHERE p.workspace_id=a.workspace_id AND p.id=$5 AND p.version=$6
            AND ${transition('p','$9')}
            AND ($9 NOT IN ('completed','cancelled') OR NOT EXISTS (
              SELECT 1 FROM ayn_office.pora_events e WHERE e.workspace_id=p.workspace_id
                AND e.program_id=p.id AND e.status IN ('planned','active')
            )) RETURNING p.id`,[...credentials,id,input.version,input.name,input.description,input.status])
        return updated.rows.length ? 'updated' : conflictOrMissing(tx,'pora_programs',id)
      })
    },

    createEvent(input:PoraEventCreate) {
      const params=[...credentials,input.id,input.programId,input.name,input.description,input.venue,
        Date.parse(input.startsAt),Date.parse(input.endsAt),input.locationId??null]
      return mutate(async tx=>{
        const inserted=await tx.query(actor+`
          INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
            starts_at_ms,ends_at_ms,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,
            synthetic_location_id)
          SELECT a.workspace_id,$5,p.id,$7,$8,$9,$10,$11,a.id,a.id,${epoch},${epoch},$12
          FROM actor a JOIN ayn_office.pora_programs p ON p.workspace_id=a.workspace_id AND p.id=$6
          WHERE p.status IN ('planned','active') AND NOT EXISTS (
            SELECT 1 FROM ayn_office.access_events e WHERE e.workspace_id=a.workspace_id AND e.id=$5
          ) RETURNING id`,params)
        if (inserted.rows.length) return 'created'

        const replay=await tx.query(actor+`SELECT 1 FROM actor a
          JOIN ayn_office.pora_events e ON e.workspace_id=a.workspace_id
          WHERE e.id=$5 AND e.program_id=$6 AND e.name=$7 AND e.description=$8 AND e.venue=$9
            AND e.starts_at_ms=$10 AND e.ends_at_ms=$11 AND e.created_by_mandate_id=a.id AND e.version=1
            AND e.synthetic_location_id IS NOT DISTINCT FROM $12`,params)
        if (replay.rows.length) return 'replayed'
        return conflictOrMissing(tx,'pora_programs',input.programId)
      })
    },

    updateEvent(id:string,input:PoraEventUpdate) {
      return mutate(async tx=>{
        const result=await tx.query(actor+`
          UPDATE ayn_office.pora_events e SET name=$7,description=$8,venue=$9,starts_at_ms=$10,ends_at_ms=$11,
            status=$12,version=e.version+1,updated_by_mandate_id=$4,updated_at=ayn_office.epoch_seconds(),
            synthetic_location_id=CASE WHEN $13::integer=1 THEN $14::text ELSE e.synthetic_location_id END
          FROM actor a JOIN ayn_office.pora_programs p ON p.workspace_id=a.workspace_id
          WHERE e.workspace_id=a.workspace_id AND e.id=$5 AND e.version=$6 AND p.id=e.program_id
            AND p.status IN ('planned','active') AND ${transition('e','$12')}
          RETURNING e.id`,[...credentials,id,input.version,input.name,input.description,input.venue,
            Date.parse(input.startsAt),Date.parse(input.endsAt),input.status,Number(input.locationId!==undefined),input.locationId??null])
        return result.rows.length ? 'updated' : conflictOrMissing(tx,'pora_events',id)
      })
    },
  }
}
