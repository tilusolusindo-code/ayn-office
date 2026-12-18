import type { DelegatedInvitationCreate, DelegatedMandateHandover, DelegatedMandateRenewal } from '@ayn/contracts'
import type { AccessIdentity } from './identity'
import { hashToken, opaqueToken } from './repository'

type Param = string | number | null
export interface QueryClient {
  query<Row>(sql:string,params?:Param[]):Promise<{rows:Row[]}>
}
export interface TransactionClient {
  transaction<T>(operation:(client:QueryClient)=>Promise<T>):Promise<T>
}

const now = 'ayn_office.epoch_seconds()'
const parent = `WITH parent AS (
  SELECT m.* FROM ayn_office.active_mandates m
  JOIN ayn_office.identities i ON i.subject=m.subject
  JOIN ayn_office.sessions s ON s.subject=i.subject
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4
    AND s.revoked_at IS NULL AND s.expires_at>${now}
    AND EXISTS (SELECT 1 FROM ayn_office.access_delegation_rules r WHERE r.parent_role=m.role)
)`
const child = `SELECT m.id FROM parent p JOIN ayn_office.active_mandates m ON m.parent_id=p.id WHERE m.id=$5`
type Issued = {expires_at:number|string; membership_expires_at:number|string}
const issued = (id:string,token:string,row:Issued) => ({
  id,token,expiresAt:new Date(Number(row.expires_at)*1000).toISOString(),
  membershipExpiresAt:new Date(Number(row.membership_expires_at)*1000).toISOString(),
})

export function postgresInvitationAcceptance(db:TransactionClient) {
  return async (identity:AccessIdentity,token:string) => {
    const hash = await hashToken(token)
    try {
      return await db.transaction(async (tx)=>{
        const locked = await tx.query(`SELECT w.id FROM ayn_office.workspaces w JOIN ayn_office.invitations i ON w.id=i.workspace_id
          WHERE i.token_hash=$1 AND i.email=$2 FOR UPDATE OF w`,[hash,identity.email])
        if (!locked.rows.length) return false
        const claim = await tx.query(`UPDATE ayn_office.invitations SET accepted_at=${now}, accepted_subject=$3
          WHERE id=(SELECT id FROM ayn_office.redeemable_invitations WHERE token_hash=$1 AND email=$2)
            AND NOT EXISTS (SELECT 1 FROM ayn_office.identities
              WHERE (subject=$3 AND email<>$2) OR (email=$2 AND subject<>$3))
          RETURNING id`,[hash,identity.email,identity.subject])
        return claim.rows.length===1
      })
    } catch (error) {
      if (error && typeof error==='object' && 'code' in error && error.code==='P1001') return false
      throw error
    }
  }
}

/** Scoped mutation pilot. A Read Committed transaction must retain one PostgreSQL connection. */
export function postgresDelegation(db:TransactionClient,identity:AccessIdentity,idHash:string,mandateId:string) {
  const actor = [idHash,identity.subject,identity.email,mandateId]
  function mutate<T>(denied:T,operation:(tx:QueryClient)=>Promise<T>) {
    return db.transaction(async (tx)=>{
      const result = await tx.query(parent+`
        SELECT w.id FROM ayn_office.workspaces w JOIN parent p ON p.workspace_id=w.id FOR UPDATE OF w`,actor)
      return result.rows.length ? operation(tx) : denied
    })
  }

  return {
    async issue(input:DelegatedInvitationCreate,poraEvent:string|null=null) {
      const id=crypto.randomUUID(),token=opaqueToken(),hash=await hashToken(token)
      const expiry=Math.floor(Date.parse(input.membershipExpiresAt)/1000)
      return mutate(null,async (tx)=>{
        const result = await tx.query<Issued>(parent+`
          , eligible AS (
            SELECT p.id AS parent_id,p.workspace_id,r.child_role AS role,
              CASE WHEN r.scope_kind='event' THEN $10::text ELSE p.event_id END AS event_id,
              CASE WHEN r.scope_kind='division' THEN $10::text ELSE p.division_id END AS division_id
            FROM parent p JOIN ayn_office.access_delegation_rules r ON r.parent_role=p.role AND r.child_role=$8
            WHERE $9>${now} AND $9<=p.expires_at AND (
              (r.scope_kind IN ('workspace','inherit') AND $10::text IS NULL)
              OR (r.scope_kind='event' AND EXISTS (SELECT 1 FROM ayn_office.access_events e
                WHERE e.workspace_id=p.workspace_id AND e.id=$10))
              OR (r.scope_kind='division' AND EXISTS (SELECT 1 FROM ayn_office.access_divisions d
                WHERE d.workspace_id=p.workspace_id AND d.event_id=p.event_id AND d.id=$10))
            )
          )
          INSERT INTO ayn_office.invitations(id,token_hash,email,workspace_id,event_id,division_id,role,parent_id,
            issued_at,expires_at,membership_expires_at)
          SELECT $5,$6,$7,e.workspace_id,e.event_id,e.division_id,e.role,e.parent_id,${now},LEAST(${now}+86400,$9),$9
          FROM eligible e WHERE ($11::text IS NULL OR e.event_id=$11)
            AND NOT EXISTS (SELECT 1 FROM ayn_office.pora_events pe JOIN ayn_office.pora_programs pp
              ON pp.workspace_id=pe.workspace_id AND pp.id=pe.program_id
              WHERE pe.workspace_id=e.workspace_id AND pe.id=e.event_id
                AND (pe.status IN ('completed','cancelled') OR pp.status IN ('completed','cancelled')))
            AND NOT EXISTS (SELECT 1 FROM ayn_office.invitations i WHERE i.parent_id=e.parent_id AND i.email=$7 AND i.role=$8
              AND i.event_id IS NOT DISTINCT FROM e.event_id AND i.division_id IS NOT DISTINCT FROM e.division_id
              AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>${now})
          RETURNING expires_at,membership_expires_at`,[...actor,id,hash,input.email,input.role,expiry,input.scopeId,poraEvent])
        const row=result.rows[0]
        return row ? issued(id,token,row) : null
      })
    },

    async issueHandover(childId:string,input:DelegatedMandateHandover) {
      const id=crypto.randomUUID(),token=opaqueToken(),hash=await hashToken(token)
      return mutate(null,async (tx)=>{
        const result = await tx.query<Issued>(parent+`
          INSERT INTO ayn_office.invitations(id,token_hash,email,workspace_id,event_id,division_id,role,parent_id,issued_at,
            expires_at,membership_expires_at,replaces_mandate_id)
          SELECT $6,$7,$8,m.workspace_id,m.event_id,m.division_id,m.role,m.parent_id,${now},
            LEAST(${now}+86400,m.expires_at),m.expires_at,m.id
          FROM ayn_office.active_mandates m JOIN ayn_office.identities holder ON holder.subject=m.subject
          WHERE m.id=(${child}) AND m.expires_at::numeric=$9::numeric AND $8<>holder.email AND $8<>$3
            AND NOT EXISTS (SELECT 1 FROM ayn_office.identities recipient JOIN ayn_office.active_mandates current ON current.subject=recipient.subject
              WHERE recipient.email=$8 AND current.workspace_id=m.workspace_id AND current.role=m.role
                AND current.event_id IS NOT DISTINCT FROM m.event_id AND current.division_id IS NOT DISTINCT FROM m.division_id)
            AND NOT EXISTS (SELECT 1 FROM ayn_office.redeemable_invitations i WHERE i.replaces_mandate_id=m.id)
          RETURNING expires_at,membership_expires_at`,[...actor,childId,id,hash,input.email,Date.parse(input.expectedExpiresAt)/1000])
        const row=result.rows[0]
        return row ? issued(id,token,row) : null
      })
    },

    async revokeInvitation(id:string) {
      return mutate(false,async (tx)=>Boolean((await tx.query(parent+`
        UPDATE ayn_office.invitations SET revoked_at=${now}
        WHERE id=$5 AND parent_id=(SELECT id FROM parent)
          AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>${now}
        RETURNING id`,[...actor,id])).rows.length))
    },

    async renewMandate(childId:string,input:DelegatedMandateRenewal) {
      return mutate<'renewed'|'conflict'|'not_found'>('not_found',async (tx)=>{
        const result = await tx.query(parent+`
          UPDATE ayn_office.mandates SET expires_at=$7
          WHERE id=(${child}) AND expires_at::numeric=$6::numeric AND $7>expires_at AND $7<=(SELECT expires_at FROM parent)
          RETURNING id`,[...actor,childId,Date.parse(input.expectedExpiresAt)/1000,Math.floor(Date.parse(input.expiresAt)/1000)])
        if (result.rows.length) return 'renewed'
        return (await tx.query(parent+child,[...actor,childId])).rows.length ? 'conflict' : 'not_found'
      })
    },

    async revokeMandate(childId:string) {
      return mutate(false,async (tx)=>Boolean((await tx.query(parent+`
        UPDATE ayn_office.mandates SET revoked_at=${now}
        WHERE id=(${child}) RETURNING id`,[...actor,childId])).rows.length))
    },
  }
}
