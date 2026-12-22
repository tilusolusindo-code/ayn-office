import type { CmsCreate, CmsDecision, CmsEdit, CmsPage } from '@ayn/contracts'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'

type Entry = CmsPage['entries'][number]
type Action = {kind:'edit';input:CmsEdit}|{kind:'submit';version:number}|{kind:'decide';input:CmsDecision}
type Param=string|number|null
const actor=`WITH actor AS (
  SELECT * FROM ayn_office.staging_actor()
  WHERE role IN ('owner','assistant') AND event_id IS NULL AND division_id IS NULL
)`
const table='ayn_office.cms_draft_revisions'
const records=`FROM actor a JOIN ${table} f ON f.workspace_id=a.workspace_id AND f.version=1
  JOIN ayn_office.mandates author ON author.id=f.actor_mandate_id
  JOIN ${table} r ON r.workspace_id=f.workspace_id AND r.id=f.id AND r.version=(
    SELECT MAX(v.version) FROM ${table} v WHERE v.workspace_id=f.workspace_id AND v.id=f.id)`
const edit="author.subject=a.subject AND r.status IN ('draft','changes_requested')"
const submit="author.subject=a.subject AND r.status='draft'"
const decide="a.role='owner' AND author.subject<>a.subject AND r.status='in_review'"
const columns='workspace_id,id,version,slug,title,content,status,reason,actor_mandate_id'

export function postgresCms(db:QueryClient & TransactionClient) {
  const first=async <T>(query:string,params:Param[],client:QueryClient=db)=>(await client.query<T>(actor+query,params)).rows[0]??null
  const visible=(id:string,tx:QueryClient)=>first(` SELECT 1 ${records} WHERE r.id=$1`,[id],tx)
  const mutate=<T>(operation:(tx:QueryClient)=>Promise<T>)=>db.transaction(async tx=>{
    const locked=await first(' SELECT w.id FROM actor a JOIN ayn_office.workspaces w ON w.id=a.workspace_id FOR UPDATE OF w',[],tx)
    return locked?operation(tx):'not_found' as const
  })

  return {
    async list(after:string|undefined,demo:boolean):Promise<CmsPage|null> {
      const row=await first<{role:string;page:Entry[]}>(`, page AS (
        SELECT r.id,r.slug,r.title,r.content,r.version::double precision AS version,r.status,r.reason,
          (${edit}) AS "canEdit",(${submit}) AS "canSubmit",(${decide}) AS "canDecide"
        ${records} WHERE $1::text IS NULL OR r.id COLLATE "C">$1 ORDER BY r.id COLLATE "C" LIMIT 21
      ) SELECT role,(SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page FROM actor`,[after??null])
      return row?{entries:row.page.slice(0,20),next:row.page.length>20?row.page[19]!.id:null,
        canCreate:row.role==='assistant',demoEnabled:demo,canExport:demo&&row.role==='owner'}:null
    },

    create(input:CmsCreate) {
      return mutate(async tx=>{
        const args=[input.id,input.slug,input.title,input.content]
        const created=await first(`INSERT INTO ${table}(${columns})
          SELECT workspace_id,$1,1,$2,$3,$4,'draft',NULL,id FROM actor WHERE role='assistant'
          ON CONFLICT DO NOTHING RETURNING id`,args,tx)
        if (created) return 'created' as const
        const replay=await first(` SELECT 1 ${records} WHERE r.id=$1 AND r.version=1 AND
          r.slug=$2 AND r.title=$3 AND r.content=$4 AND f.actor_mandate_id=a.id`,args,tx)
        if (replay) return 'replayed' as const
        return await first(" SELECT 1 FROM actor WHERE role='assistant'",[],tx)?'conflict' as const:'not_found' as const
      })
    },

    async exportSnapshot(id:string,version:number) {
      return await first<{slug:string;title:string;content:string}>(`, approved AS MATERIALIZED (
        SELECT r.workspace_id,r.id,r.version,r.slug,r.title,r.content,a.id AS actor_id
        ${records} WHERE a.role='owner' AND r.id=$1 AND r.version=$2 AND r.status='approved'
      ), recorded AS (
        INSERT INTO ayn_office.cms_snapshot_exports(workspace_id,export_id,draft_id,version,actor_mandate_id)
          SELECT workspace_id,$3,id,version,actor_id FROM approved RETURNING 1
      ) SELECT slug,title,content FROM approved CROSS JOIN recorded`,[id,version,crypto.randomUUID()])??undefined
    },

    change(id:string,action:Action) {
      return mutate(async tx=>{
        const version=action.kind==='submit'?action.version:action.input.version
        const change=action.kind==='edit'?action.input:null
        const verdict=action.kind==='decide'?action.input:null
        const status=action.kind==='edit'?'draft':action.kind==='submit'?'in_review':verdict?.decision==='approve'?'approved':'changes_requested'
        const reason=verdict?.decision==='request_changes'?verdict.reason:null
        const condition=action.kind==='edit'?edit:action.kind==='submit'?submit:decide
        const updated=await first(`INSERT INTO ${table}(${columns})
          SELECT r.workspace_id,r.id,r.version+1,r.slug,COALESCE($3,r.title),COALESCE($4,r.content),$5,$6,a.id
          ${records} WHERE r.id=$1 AND r.version=$2 AND (${condition})
          ON CONFLICT(workspace_id,id,version) DO NOTHING RETURNING id`,[id,version,change?.title??null,change?.content??null,status,reason],tx)
        return updated?'updated' as const:await visible(id,tx)?'conflict' as const:'not_found' as const
      })
    },
  }
}
