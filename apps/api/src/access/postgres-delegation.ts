import type { DelegatedInvitationCreate, DelegatedInvitationList, DelegatedInvitationsQuery,
  DelegatedHandoverContinuity, DelegatedMandateHandover, DelegatedMandateList, DelegatedMandateRenewal, DelegatedMandateRoleChange, DelegationScopes } from '@ayn/contracts'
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
export type RoleChangeOutcome = 'changed'|'conflict'|'has_children'|'invalid_role'|'not_found'
const pageSize = 20
const utc = (seconds:number|string)=>new Date(Number(seconds)*1000).toISOString()
const child = `SELECT m.id FROM parent p JOIN ayn_office.active_mandates m ON m.parent_id=p.id WHERE m.id=$5`
type Issued = {expires_at:number|string; membership_expires_at:number|string}
type Invitation = DelegatedInvitationList['entries'][number]
type InvitationRow = Issued & Omit<Invitation,'issuedAt'|'expiresAt'|'membershipExpiresAt'> & {issued_at:number|string}
type MandateRow = Omit<DelegatedMandateList['entries'][number],'expiresAt'> & {expires_at:number|string}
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

/** Scoped delegation. Mutations serialize on the workspace in a Read Committed transaction. */
export function postgresDelegation(db:TransactionClient & QueryClient,identity:AccessIdentity,idHash:string,mandateId:string) {
  const actor = [idHash,identity.subject,identity.email,mandateId]
  function mutate<T>(denied:T,operation:(tx:QueryClient)=>Promise<T>) {
    return db.transaction(async (tx)=>{
      const result = await tx.query(parent+`
        SELECT w.id FROM ayn_office.workspaces w JOIN parent p ON p.workspace_id=w.id FOR UPDATE OF w`,actor)
      return result.rows.length ? operation(tx) : denied
    })
  }

  const first = async <Row>(sql:string,params:Param[]=[]) =>
    (await db.query<Row>(parent+sql,[...actor,...params])).rows[0] ?? null

  return {
    async canDelegate() {
      return Boolean(await first('SELECT 1 FROM parent'))
    },

    async canManageChild(id:string) {
      return Boolean(await first(child,[id]))
    },

    async scopes(after?:string):Promise<DelegationScopes|null> {
      const row=await first<{roles:DelegationScopes['roles'];options:DelegationScopes['options']}>(`
        , options AS (
          SELECT e.id,e.name FROM parent p JOIN ayn_office.access_events e ON e.workspace_id=p.workspace_id
          WHERE EXISTS (SELECT 1 FROM ayn_office.access_delegation_rules r WHERE r.parent_role=p.role AND r.scope_kind='event')
          UNION ALL
          SELECT d.id,d.name FROM parent p JOIN ayn_office.access_divisions d
            ON d.workspace_id=p.workspace_id AND d.event_id=p.event_id
          WHERE EXISTS (SELECT 1 FROM ayn_office.access_delegation_rules r WHERE r.parent_role=p.role AND r.scope_kind='division')
        ), page AS (
          SELECT id,name FROM options WHERE $5::text IS NULL OR id COLLATE "C">$5
          ORDER BY id COLLATE "C" LIMIT $6
        )
        SELECT (SELECT jsonb_agg(jsonb_build_object('role',r.child_role,'scope',r.scope_kind) ORDER BY r.child_role)
          FROM ayn_office.access_delegation_rules r WHERE r.parent_role=p.role) AS roles,
          (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS options
        FROM parent p`,[after??null,pageSize+1])
      if (!row) return null
      const options=row.options.slice(0,pageSize)
      return {roles:row.roles,options,next:row.options.length>pageSize ? options.at(-1)!.id : null}
    },

    async list(cursor:DelegatedInvitationsQuery):Promise<DelegatedInvitationList|null> {
      const row=await first<{page:InvitationRow[]}>(`
        , page AS (
          SELECT i.id,i.email,i.role,i.issued_at,i.expires_at,i.membership_expires_at,i.replaces_mandate_id AS "replacesMandateId",
            e.name AS "eventName",d.name AS "divisionName",
            CASE
              WHEN i.accepted_at IS NOT NULL THEN 'accepted'
              WHEN i.revoked_at IS NOT NULL THEN 'revoked'
              WHEN i.expires_at<=${now} THEN 'expired'
              WHEN i.replaces_mandate_id IS NOT NULL AND NOT EXISTS
                (SELECT 1 FROM ayn_office.eligible_mandate_handovers h WHERE h.invitation_id=i.id) THEN 'invalidated'
              ELSE 'active'
            END AS status
          FROM parent p JOIN ayn_office.invitations i ON i.parent_id=p.id
          LEFT JOIN ayn_office.access_events e ON e.workspace_id=i.workspace_id AND e.id=i.event_id
          LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=i.workspace_id AND d.event_id=i.event_id AND d.id=i.division_id
          WHERE $5::numeric IS NULL OR (i.issued_at,i.id COLLATE "C")<($5::numeric,$6::text)
          ORDER BY i.issued_at DESC,i.id COLLATE "C" DESC LIMIT $7
        )
        SELECT (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY issued_at DESC,id COLLATE "C" DESC),'[]') FROM page) AS page
        FROM parent`,[cursor.beforeAt?Date.parse(cursor.beforeAt)/1000:null,cursor.beforeId??null,pageSize+1])
      if (!row) return null
      const entries=row.page.slice(0,pageSize).map(({issued_at,expires_at,membership_expires_at,...entry})=>({
        ...entry,issuedAt:utc(issued_at),expiresAt:utc(expires_at),membershipExpiresAt:utc(membership_expires_at),
      }))
      const last=row.page.length>pageSize?entries.at(-1):undefined
      return {entries,next:last?{at:last.issuedAt,id:last.id}:null}
    },

    // Historical predecessor is read only on explicit opt-in; it grants no current access.
    async handoverContinuity(invitationId: string, includePredecessor=false): Promise<DelegatedHandoverContinuity | null> {
      const row = await first<{
        id: string; state: DelegatedHandoverContinuity['state']; observed_at: number | string;
        active_until: number | string | null; accepted_at: number | string | null;
        previous_id: string | null; previous_until: number | string | null;
        previous_state: 'active' | 'inactive' | 'replaced';
      }>(`
        SELECT i.id,${now} AS observed_at,valid.expires_at AS active_until,i.accepted_at,
          previous.id AS previous_id,previous.expires_at AS previous_until,
          CASE
            WHEN previous_active.id IS NOT NULL THEN 'active'
            WHEN i.accepted_at IS NOT NULL AND previous.revoked_at=i.accepted_at
              AND previous.starts_at<=i.accepted_at AND previous.expires_at>i.accepted_at THEN 'replaced'
            ELSE 'inactive'
          END AS previous_state,
          CASE WHEN i.accepted_at IS NOT NULL THEN
            CASE WHEN valid.id IS NULL THEN 'accepted_inactive' ELSE 'accepted_active' END
          WHEN i.revoked_at IS NULL AND i.expires_at>${now} AND EXISTS
            (SELECT 1 FROM ayn_office.eligible_mandate_handovers h WHERE h.invitation_id=i.id)
            THEN 'awaiting_acceptance' ELSE 'closed' END AS state
        FROM parent p JOIN ayn_office.invitations i ON i.parent_id=p.id AND i.workspace_id=p.workspace_id
        LEFT JOIN ayn_office.active_mandates valid ON i.accepted_at IS NOT NULL AND valid.id=i.id
          AND valid.subject=i.accepted_subject AND valid.parent_id=i.parent_id AND valid.workspace_id=i.workspace_id
          AND valid.role=i.role AND valid.event_id IS NOT DISTINCT FROM i.event_id
          AND valid.division_id IS NOT DISTINCT FROM i.division_id AND valid.starts_at=i.accepted_at
        LEFT JOIN ayn_office.mandates previous ON $6::integer=1 AND previous.id=i.replaces_mandate_id
          AND previous.parent_id=p.id AND previous.workspace_id=p.workspace_id AND previous.role=i.role
          AND previous.event_id IS NOT DISTINCT FROM i.event_id
          AND previous.division_id IS NOT DISTINCT FROM i.division_id
        LEFT JOIN ayn_office.active_mandates previous_active ON previous_active.id=previous.id
        WHERE i.id=$5 AND i.replaces_mandate_id IS NOT NULL`,[invitationId,Number(includePredecessor)])
      return row ? { invitationId: row.id, state: row.state, observedAt: utc(row.observed_at),
        activeUntil: row.active_until === null ? null : utc(row.active_until),
        ...(includePredecessor ? {transition:{
          acceptedAt:row.accepted_at===null ? null : utc(row.accepted_at),
          predecessor:row.previous_id===null || row.previous_until===null ? null :
            {mandateId:row.previous_id,state:row.previous_state,expiresAt:utc(row.previous_until)},
        }} : {}),
      } : null
    },

    // `tree` lists every active descendant, and only for an owner; anyone else still gets direct children.
    async listMandates(after?:string,includeSummary=false,tree=false):Promise<DelegatedMandateList|null> {
      const head=parent.replace('WITH parent AS','WITH RECURSIVE parent AS')
      const row=(await db.query<{page:MandateRow[];observed_at:number|string;active:number;week:number;month:number}>(head+`
        , clock AS (SELECT ${now} AS observed_at),
        tree_ids(id) AS (
          SELECT m.id FROM parent p JOIN ayn_office.active_mandates m ON m.parent_id=p.id AND m.workspace_id=p.workspace_id
          WHERE $8::text='yes' AND p.role='owner'
          UNION ALL
          SELECT c.id FROM tree_ids t JOIN ayn_office.active_mandates c ON c.parent_id=t.id
        ),
        direct AS (
          SELECT m.id,i.email,m.role,e.name AS "eventName",d.name AS "divisionName",m.expires_at
          FROM parent p JOIN ayn_office.active_mandates m ON m.workspace_id=p.workspace_id
            AND (CASE WHEN $8::text='yes' AND p.role='owner' THEN m.id IN (SELECT id FROM tree_ids) ELSE m.parent_id=p.id END)
          JOIN ayn_office.identities i ON i.subject=m.subject
          LEFT JOIN ayn_office.access_events e ON e.workspace_id=m.workspace_id AND e.id=m.event_id
          LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=m.workspace_id AND d.event_id=m.event_id AND d.id=m.division_id
        ), page AS (
          SELECT * FROM direct WHERE $5::text IS NULL OR id COLLATE "C">$5
          ORDER BY id COLLATE "C" LIMIT $6
        )
        SELECT (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page,
          clock.observed_at,totals.active,totals.week,totals.month
        FROM parent CROSS JOIN clock CROSS JOIN LATERAL (
          SELECT count(*)::int AS active,
            count(*) FILTER (WHERE expires_at<=clock.observed_at+7*86400)::int AS week,
            count(*) FILTER (WHERE expires_at<=clock.observed_at+30*86400)::int AS month
          FROM direct WHERE $7::text='yes'
        ) totals`,[...actor,after??null,pageSize+1,includeSummary?'yes':'no',tree?'yes':'no'])).rows[0]
      if (!row) return null
      const entries=row.page.slice(0,pageSize).map(({expires_at,...entry})=>({...entry,expiresAt:utc(expires_at)}))
      return {entries,next:row.page.length>pageSize ? entries.at(-1)!.id : null,
        ...(includeSummary?{summary:{observedAt:utc(row.observed_at),active:row.active,endingWithin7Days:row.week,endingWithin30Days:row.month}}:{})}
    },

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

    async changeRole(targetId:string,input:DelegatedMandateRoleChange) {
      const next=crypto.randomUUID()
      return mutate<RoleChangeOutcome>('not_found',async (tx)=>{
        const result=await tx.query<{outcome:RoleChangeOutcome}>(parent+`
          SELECT ayn_office.change_mandate_role($4,$5,$6,$7,$8) AS outcome FROM parent`,
          [...actor,targetId,input.expectedRole,input.role,next])
        return result.rows[0]?.outcome ?? 'not_found'
      })
    },

    async revokeMandate(childId:string) {
      return mutate(false,async (tx)=>Boolean((await tx.query(parent+`
        UPDATE ayn_office.mandates SET revoked_at=${now}
        WHERE id=(${child}) RETURNING id`,[...actor,childId])).rows.length))
    },
  }
}
