import type { DocumentCreate, DocumentDetail, DocumentList, DocumentUpdate } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import { postgresMandateActor } from '../access/postgres-mandate-actor'

const actorSql = postgresMandateActor + `, office_actor AS (
  SELECT * FROM actor WHERE role IN ('owner','assistant') AND event_id IS NULL AND division_id IS NULL
)`
const versions='ayn_office.secretariat_document_versions'
const visible="d.workspace_id=a.workspace_id AND (d.confidentiality='office' OR a.role='owner')"
const latest=`(SELECT MAX(v.version) FROM ${versions} v WHERE v.workspace_id=d.workspace_id AND v.id=d.id)`
const entryFields='d.id,d.kind,d.category,d.confidentiality,d.title,d.status,d.version::double precision AS version'
const mutationFields='workspace_id,id,version,kind,category,confidentiality,title,content,status,source_template_id,source_template_version,actor_mandate_id'
type Entry=DocumentList['entries'][number]
type Detail=Omit<DocumentDetail,'source'|'canEdit'|'canFinalize'|'createdAt'>&{
  sourceId:string|null;sourceVersion:number|null;role:'owner'|'assistant';latest:number;seconds:number
}
type History={version:number;title:string;status:string;seconds:number}
type Param=string|number|null
const iso=(seconds:number)=>new Date(seconds*1000).toISOString()

export function postgresDocuments(db:QueryClient & TransactionClient,identity:AccessIdentity,hash:string,mandate:string) {
  const actor=[hash,identity.subject,identity.email,mandate]
  const first=async <Row>(statement:string,args:Param[]=[],client:QueryClient=db)=>(
    await client.query<Row>(actorSql+statement,[...actor,...args])).rows[0]??null
  const hasAccess=(id:string,tx:QueryClient)=>first(`
    SELECT 1 FROM office_actor a JOIN ${versions} d ON ${visible} WHERE d.id=$5 AND d.version=1`,[id],tx)
  const mutate=<T>(operation:(tx:QueryClient)=>Promise<T>)=>db.transaction(async tx=>{
    const locked=await first('SELECT w.id FROM office_actor a JOIN ayn_office.workspaces w ON w.id=a.workspace_id FOR UPDATE OF w',[],tx)
    return locked?operation(tx):'not_found' as const
  })

  return {
    async list(kind:DocumentCreate['kind'],after?:string):Promise<DocumentList|null> {
      const row=await first<{role:string;page:Entry[]}>(`, page AS (
        SELECT ${entryFields} FROM office_actor a JOIN ${versions} initial ON initial.workspace_id=a.workspace_id
        JOIN ${versions} d ON ${visible} AND d.id=initial.id AND d.version=${latest}
        WHERE initial.version=1 AND initial.kind=$5 AND ($6::text IS NULL OR initial.id COLLATE "C">$6)
        ORDER BY initial.id COLLATE "C" LIMIT 21
      ) SELECT role,(SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page
        FROM office_actor`,[kind,after??null])
      return row?{entries:row.page.slice(0,20),next:row.page.length>20?row.page[19]!.id:null,canRestrict:row.role==='owner'}:null
    },
    async detail(id:string,version?:number):Promise<DocumentDetail|null> {
      const row=await first<Detail>(`SELECT ${entryFields},d.content,d.source_template_id AS "sourceId",
        d.source_template_version::double precision AS "sourceVersion",d.created_at::double precision AS seconds,
        a.role,${latest}::double precision AS latest
        FROM office_actor a JOIN ${versions} d ON ${visible}
        WHERE d.id=$5 AND d.version=COALESCE($6::bigint,${latest})`,[id,version??null])
      if (!row) return null
      const {sourceId,sourceVersion,role,latest:head,seconds,...document}=row
      const canEdit=head===document.version && document.status==='draft'
      return {...document,createdAt:iso(seconds),source:sourceId&&sourceVersion?{id:sourceId,version:sourceVersion}:null,
        canEdit,canFinalize:canEdit&&role==='owner'&&document.kind==='document'}
    },
    async history(id:string,before?:number) {
      const row=await first<{page:History[]}>(`, page AS (
        SELECT d.version::double precision AS version,d.title,d.status,d.created_at::double precision AS seconds
        FROM office_actor a JOIN ${versions} d ON ${visible}
        WHERE d.id=$5 AND ($6::bigint IS NULL OR d.version<$6) ORDER BY d.version DESC LIMIT 21
      ) SELECT (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY version DESC),'[]') FROM page) AS page
        FROM office_actor a WHERE EXISTS(SELECT 1 FROM ${versions} d WHERE ${visible} AND d.id=$5 AND d.version=1)`,[id,before??null])
      return row?{entries:row.page.slice(0,20).map(({seconds,...entry})=>({...entry,createdAt:iso(seconds)})),
        next:row.page.length>20?row.page[19]!.version:null}:null
    },
    create(input:DocumentCreate) {
      return mutate(async tx=>{
        const source='source' in input?input.source:null
        const args=[input.id,input.kind,input.category,input.confidentiality,
          'title' in input?input.title:null,'content' in input?input.content:null,source?.id??null,source?.version??null]
        const inserted=await first(`INSERT INTO ${versions}(${mutationFields})
          SELECT a.workspace_id,$5,1,$6,$7,$8,COALESCE($9,t.title),COALESCE($10,t.content),'draft',$11,$12,a.id
          FROM office_actor a LEFT JOIN ${versions} t ON t.workspace_id=a.workspace_id AND t.id=$11 AND t.version=$12
            AND t.kind='template' AND (t.confidentiality='office' OR $8='confidential')
          WHERE ($8='office' OR a.role='owner') AND ($11 IS NULL OR t.id IS NOT NULL)
          ON CONFLICT(workspace_id,id,version) DO NOTHING RETURNING id`,args,tx)
        if (inserted) return 'created' as const
        const replay=await first(`SELECT 1 FROM office_actor a JOIN ${versions} d ON ${visible}
          WHERE d.id=$5 AND d.version=1 AND d.kind=$6 AND d.category=$7 AND d.confidentiality=$8 AND d.actor_mandate_id=a.id
            AND d.source_template_id IS NOT DISTINCT FROM $11 AND d.source_template_version IS NOT DISTINCT FROM $12
            AND ($11 IS NOT NULL OR (d.title=$9 AND d.content=$10))`,args,tx)
        return replay?'replayed' as const:await hasAccess(input.id,tx)?'conflict' as const:'not_found' as const
      })
    },
    auditExport(id:string,version:number) {
      return first(`INSERT INTO ayn_office.secretariat_document_exports(id,workspace_id,document_id,version,actor_mandate_id)
        SELECT $7,d.workspace_id,d.id,d.version,a.id FROM office_actor a JOIN ${versions} d ON ${visible}
        WHERE d.id=$5 AND d.version=$6 AND d.kind='document' AND d.status='final' RETURNING 1`,[id,version,crypto.randomUUID()])
    },
    change(id:string,version:number,update?:DocumentUpdate) {
      return mutate(async tx=>{
        const inserted=await first(`INSERT INTO ${versions}(${mutationFields})
          SELECT d.workspace_id,d.id,d.version+1,d.kind,d.category,d.confidentiality,COALESCE($7,d.title),COALESCE($8,d.content),
            $9,d.source_template_id,d.source_template_version,a.id
          FROM office_actor a JOIN ${versions} d ON ${visible}
          WHERE d.id=$5 AND d.version=$6 AND d.version=${latest} AND d.status='draft'
            AND ($9='draft' OR (d.kind='document' AND a.role='owner'))
          ON CONFLICT(workspace_id,id,version) DO NOTHING RETURNING id`,
          [id,version,update?.title??null,update?.content??null,update?'draft':'final'],tx)
        return inserted?'updated' as const:await hasAccess(id,tx)?'conflict' as const:'not_found' as const
      })
    },
  }
}
