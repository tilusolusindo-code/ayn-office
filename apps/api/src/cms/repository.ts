import type { CmsCreate, CmsDecision, CmsEdit, CmsPage } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'

type Entry = CmsPage['entries'][number]
type Row = Omit<Entry,'canEdit'|'canSubmit'|'canDecide'> & {canEdit:number;canSubmit:number;canDecide:number}
type Action = {kind:'edit';input:CmsEdit}|{kind:'submit';version:number}|{kind:'decide';input:CmsDecision}

const actorScope = `WITH actor AS (
  SELECT m.* FROM sessions s JOIN identities i ON i.subject=s.subject
  JOIN active_mandates m ON m.subject=i.subject
  WHERE s.id_hash=?1 AND i.subject=?2 AND i.email=?3 AND m.id=?4
    AND s.revoked_at IS NULL AND s.expires_at>unixepoch()
    AND m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL
)`
const latest = `r.version=(SELECT max(v.version) FROM cms_draft_revisions v
  WHERE v.workspace_id=r.workspace_id AND v.id=r.id)`
const records = `FROM actor a JOIN cms_draft_revisions f ON f.workspace_id=a.workspace_id AND f.version=1
  JOIN mandates author ON author.id=f.actor_mandate_id
  JOIN cms_draft_revisions r ON r.workspace_id=f.workspace_id AND r.id=f.id AND ${latest}`
const edit = "author.subject=a.subject AND r.status IN ('draft','changes_requested')"
const submit = "author.subject=a.subject AND r.status='draft'"
const decide = "a.role='owner' AND author.subject<>a.subject AND r.status='in_review'"

export function cmsRepository(db:D1Database,identity:AccessIdentity,sessionHash:string,mandate:string) {
  const actor = [sessionHash,identity.subject,identity.email,mandate] as const
  const query = (sql:string) => db.prepare(actorScope+sql)
  const mayCreate = () => query("SELECT 1 FROM actor WHERE role='assistant'").bind(...actor).first()
  const visible = (id:string) => query(`SELECT 1 ${records} WHERE r.id=?5`).bind(...actor,id).first()
  return {
    async list(after:string|undefined,demo:boolean):Promise<CmsPage|null> {
      const [allowed,result] = await db.batch([
        query('SELECT role FROM actor').bind(...actor),
        query(`SELECT r.id,r.slug,r.title,r.content,r.version,r.status,r.reason,
          (${edit}) AS canEdit,(${submit}) AS canSubmit,(${decide}) AS canDecide
          ${records} WHERE (?5 IS NULL OR r.id>?5) ORDER BY r.id LIMIT 21`).bind(...actor,after??null),
      ])
      if (!allowed?.results.length || !result) return null
      const rows = result.results as Row[]
      return {entries:rows.slice(0,20).map(r=>({...r,canEdit:!!r.canEdit,canSubmit:!!r.canSubmit,canDecide:!!r.canDecide})),
        next:rows.length>20 ? rows[19]!.id : null,canCreate:(allowed.results[0] as {role:string}|undefined)?.role==='assistant',
        demoEnabled:demo,canExport:demo&&(allowed.results[0] as {role:string}|undefined)?.role==='owner'}
    },
    async create(input:CmsCreate) {
      const args = [...actor,input.id,input.slug,input.title,input.content] as const
      const created = await query(`INSERT INTO cms_draft_revisions
        (workspace_id,id,version,slug,title,content,status,reason,actor_mandate_id,created_at)
        SELECT a.workspace_id,?5,1,?6,?7,?8,'draft',NULL,a.id,unixepoch() FROM actor a WHERE a.role='assistant'
        ON CONFLICT DO NOTHING RETURNING id`).bind(...args).first()
      if (created) return 'created'
      const replay = await query(`SELECT 1 ${records}
        WHERE r.id=?5 AND r.version=1 AND r.slug=?6 AND r.title=?7 AND r.content=?8 AND f.actor_mandate_id=a.id`)
        .bind(...args).first()
      if (replay) return 'replayed'
      return await mayCreate()?'conflict':'not_found'
    },
    async exportSnapshot(id:string,version:number) {
      const args=[...actor,id,version,crypto.randomUUID()] as const
      const scope=`${records} WHERE a.role='owner' AND r.id=?5 AND r.version=?6 AND r.status='approved'`
      const [write,read] = await db.batch([
        query(`INSERT INTO cms_snapshot_exports (workspace_id,export_id,draft_id,version,actor_mandate_id,occurred_at)
          SELECT r.workspace_id,?7,r.id,r.version,a.id,unixepoch() ${scope}`).bind(...args),
        query(`SELECT r.slug,r.title,r.content ${scope}
          AND EXISTS (SELECT 1 FROM cms_snapshot_exports e WHERE e.workspace_id=a.workspace_id AND e.export_id=?7)`)
          .bind(...args),
      ])
      return write?.meta.changes===1 ? read?.results[0] : undefined
    },
    async change(id:string,action:Action) {
      const version=action.kind==='submit'?action.version:action.input.version
      const change=action.kind==='edit'?action.input:null
      const verdict=action.kind==='decide'?action.input:null
      const status=action.kind==='edit'?'draft':action.kind==='submit'?'in_review':verdict?.decision==='approve'?'approved':'changes_requested'
      const reason=verdict?.decision==='request_changes'?verdict.reason:null
      const condition=action.kind==='edit'?edit:action.kind==='submit'?submit:decide
      const updated = await query(`INSERT INTO cms_draft_revisions
        (workspace_id,id,version,slug,title,content,status,reason,actor_mandate_id,created_at)
        SELECT r.workspace_id,r.id,r.version+1,r.slug,COALESCE(?7,r.title),COALESCE(?8,r.content),?9,?10,a.id,unixepoch()
        ${records} WHERE r.id=?5 AND r.version=?6 AND (${condition})
        ON CONFLICT(workspace_id,id,version) DO NOTHING RETURNING id`)
        .bind(...actor,id,version,change?.title??null,change?.content??null,status,reason).first()
      return updated?'updated':await visible(id)?'conflict':'not_found'
    },
  }
}
