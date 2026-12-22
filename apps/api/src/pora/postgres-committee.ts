import type { CommitteeDivisionCreate, CommitteeDivisionUpdate, CommitteeDivisionsPage, CommitteeHistoryPage, CommitteeMembersPage, CommitteeMembersQuery } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import { postgresPoraActor } from './postgres-scope'

const scope = postgresPoraActor + `, committee AS (
  SELECT e.workspace_id,e.id AS event_id,a.id AS actor_id,a.role,a.division_id,
    (a.can_manage OR a.role='event_lead') AS can_manage,
    (e.status IN ('planned','active') AND p.status IN ('planned','active')) AS is_open
  FROM scoped_actor a JOIN ayn_office.pora_events e
    ON e.workspace_id=a.workspace_id AND (a.can_manage OR e.id=a.event_id)
  JOIN ayn_office.pora_programs p ON p.workspace_id=e.workspace_id AND p.id=e.program_id
  WHERE e.id=$5
)`
const division = 'd.workspace_id=c.workspace_id AND d.event_id=c.event_id'
const version = `COALESCE((SELECT max(h.version) FROM ayn_office.pora_division_audit h
  WHERE h.workspace_id=d.workspace_id AND h.event_id=d.event_id AND h.division_id=d.id),1)`
const invite = `(SELECT r.child_role FROM ayn_office.access_delegation_rules r
  WHERE r.parent_role=c.role AND r.scope_kind<>'workspace')`
const size = 20
type Division = CommitteeDivisionsPage['entries'][number]
type Member = CommitteeMembersPage['entries'][number]
type MemberRow = Omit<Member,'expiresAt'> & {expires_at:number}
type HistoryRow = MemberRow & {starts_at:number;revoked_at:number|null}
type Capabilities = {can_edit:boolean;invite_role:CommitteeDivisionsPage['invitationRole']}
const utc = (seconds:number) => new Date(seconds*1000).toISOString()
const member = ({expires_at,...entry}:MemberRow) => ({...entry,expiresAt:utc(expires_at)})

export function postgresCommittee(db:QueryClient & TransactionClient,identity:AccessIdentity,idHash:string,mandateId:string) {
  const credentials = [idHash,identity.subject,identity.email,mandateId]
  type Mutation = 'created'|'replayed'|'updated'|'not_found'|'conflict'

  function mutate<T extends Mutation>(event:string,operation:(tx:QueryClient)=>Promise<T>):Promise<T|'not_found'> {
    return db.transaction(async tx=>{
      const result=await tx.query(scope+`SELECT w.id FROM committee c JOIN ayn_office.workspaces w ON w.id=c.workspace_id
        WHERE c.can_manage FOR UPDATE OF w`,[...credentials,event])
      return result.rows.length ? operation(tx) : 'not_found'
    })
  }

  return {
    async invitationRole(event:string) {
      const result=await db.query<{role:Capabilities['invite_role']}>(scope+`SELECT ${invite} AS role FROM committee c`,[...credentials,event])
      return result.rows[0]?.role??null
    },

    async divisions(event:string,after?:string):Promise<CommitteeDivisionsPage|null> {
      const {rows}=await db.query<Capabilities & {entry:Division|null}>(scope+`
        SELECT c.can_manage AND c.is_open AS can_edit,CASE WHEN c.is_open THEN ${invite} END AS invite_role,
          to_jsonb(page) AS entry
        FROM committee c LEFT JOIN LATERAL (
          SELECT d.id,d.name,${version} AS version FROM ayn_office.access_divisions d
          WHERE ${division} AND (c.division_id IS NULL OR d.id=c.division_id)
            AND ($6::text IS NULL OR d.id COLLATE "C">$6)
          ORDER BY d.id COLLATE "C" LIMIT $7
        ) page ON true ORDER BY page.id COLLATE "C"`,[...credentials,event,after??null,size+1])
      const first=rows[0]
      if (!first) return null
      const entries=rows.slice(0,size).flatMap(row=>row.entry ? [row.entry] : [])
      return {canManage:first.can_edit,invitationRole:first.invite_role,entries,next:rows.length>size ? entries.at(-1)!.id : null}
    },

    createDivision(event:string,input:CommitteeDivisionCreate) {
      return mutate(event,async tx=>{
        const args=[...credentials,event,input.id,input.name]
        const inserted=await tx.query(scope+`
          INSERT INTO ayn_office.pora_division_audit(workspace_id,event_id,division_id,version,actor_mandate_id,previous_name,name,occurred_at)
          SELECT c.workspace_id,c.event_id,$6,1,c.actor_id,NULL,$7,ayn_office.epoch_seconds() FROM committee c
          WHERE c.can_manage AND c.is_open AND NOT EXISTS (
            SELECT 1 FROM ayn_office.access_divisions d WHERE ${division} AND d.id=$6
          ) RETURNING division_id`,args)
        if (inserted.rows.length) return 'created'
        const replay=await tx.query(scope+`SELECT 1 FROM committee c JOIN ayn_office.access_divisions d ON ${division}
          JOIN ayn_office.pora_division_audit h ON h.workspace_id=d.workspace_id AND h.event_id=d.event_id AND h.division_id=d.id
          WHERE c.can_manage AND c.is_open AND d.id=$6 AND d.name=$7
            AND h.version=1 AND h.actor_mandate_id=c.actor_id AND h.name=$7 AND ${version}=1`,args)
        if (replay.rows.length) return 'replayed'
        const visible=await tx.query(scope+'SELECT 1 FROM committee WHERE can_manage',[...credentials,event])
        return visible.rows.length ? 'conflict' : 'not_found'
      })
    },

    updateDivision(event:string,id:string,input:CommitteeDivisionUpdate) {
      return mutate(event,async tx=>{
        const updated=await tx.query(scope+`
          INSERT INTO ayn_office.pora_division_audit(workspace_id,event_id,division_id,version,actor_mandate_id,previous_name,name,occurred_at)
          SELECT c.workspace_id,c.event_id,d.id,$7::bigint+1,c.actor_id,d.name,$8,ayn_office.epoch_seconds()
          FROM committee c JOIN ayn_office.access_divisions d ON ${division}
          WHERE c.can_manage AND c.is_open AND d.id=$6 AND d.name<>$8 AND ${version}=$7 RETURNING division_id`,
          [...credentials,event,id,input.version,input.name])
        if (updated.rows.length) return 'updated'
        const visible=await tx.query(scope+`SELECT 1 FROM committee c JOIN ayn_office.access_divisions d ON ${division}
          WHERE c.can_manage AND d.id=$6`,[...credentials,event,id])
        return visible.rows.length ? 'conflict' : 'not_found'
      })
    },

    async members(event:string,input:CommitteeMembersQuery):Promise<CommitteeMembersPage|null> {
      const {rows}=await db.query<{entry:MemberRow|null}>(scope+`
        SELECT to_jsonb(page) AS entry FROM committee c LEFT JOIN LATERAL (
          SELECT m.id AS "mandateId",i.email,m.role,d.name AS "divisionName",m.expires_at
          FROM ayn_office.active_mandates m JOIN ayn_office.identities i ON i.subject=m.subject
          LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=m.workspace_id AND d.event_id=m.event_id AND d.id=m.division_id
          WHERE m.workspace_id=c.workspace_id AND m.event_id=c.event_id
            AND ($6::text IS NULL OR m.id COLLATE "C">$6) AND ($7::text IS NULL OR m.division_id=$7)
            AND (c.division_id IS NULL OR m.division_id=c.division_id) AND (c.role<>'member' OR m.id=c.actor_id)
          ORDER BY m.id COLLATE "C" LIMIT $8
        ) page ON true ORDER BY page."mandateId" COLLATE "C"`,
        [...credentials,event,input.after??null,input.divisionId??null,size+1])
      if (!rows.length) return null
      const entries=rows.slice(0,size).flatMap(row=>row.entry ? [member(row.entry)] : [])
      return {entries,next:rows.length>size ? entries.at(-1)!.mandateId : null}
    },

    async history(event:string,after?:string):Promise<CommitteeHistoryPage|null> {
      const {rows}=await db.query<{entry:HistoryRow|null}>(scope+`
        SELECT to_jsonb(page) AS entry FROM committee c LEFT JOIN LATERAL (
          SELECT m.id AS "mandateId",i.email,m.role,d.name AS "divisionName",m.starts_at,m.expires_at,m.revoked_at
          FROM ayn_office.mandates m JOIN ayn_office.identities i ON i.subject=m.subject
          LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=m.workspace_id AND d.event_id=m.event_id AND d.id=m.division_id
          WHERE m.workspace_id=c.workspace_id AND m.event_id=c.event_id AND ($6::text IS NULL OR m.id COLLATE "C">$6)
          ORDER BY m.id COLLATE "C" LIMIT $7
        ) page ON true WHERE c.role IN ('owner','assistant') AND NOT c.is_open ORDER BY page."mandateId" COLLATE "C"`,
        [...credentials,event,after??null,size+1])
      if (!rows.length) return null
      const entries=rows.slice(0,size).flatMap(({entry})=>{
        if (!entry) return []
        const {starts_at,revoked_at,...rest}=entry
        return [{...member(rest),startsAt:utc(starts_at),revokedAt:revoked_at===null ? null : utc(revoked_at)}]
      })
      return {entries,next:rows.length>size ? entries.at(-1)!.mandateId : null}
    },
  }
}
