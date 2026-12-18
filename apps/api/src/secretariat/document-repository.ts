import type { DocumentCreate, DocumentDetail, DocumentList, DocumentUpdate } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'
import { secretariatActorScope } from './repository'

const latestVersion = `(SELECT MAX(v.version) FROM secretariat_document_versions v WHERE v.workspace_id=d.workspace_id AND v.id=d.id)`
const visible = "d.workspace_id=a.workspace_id AND (d.confidentiality='office' OR a.role='owner')"
const entryFields = 'd.id,d.kind,d.category,d.confidentiality,d.title,d.status,d.version'
type DetailRow = Omit<DocumentDetail,'source'|'canEdit'|'canFinalize'|'createdAt'> & {
  sourceId:string|null; sourceVersion:number|null; role:'owner'|'assistant'; latest:number; createdAt:number;
}

export function documentRepository(db:D1Database, identity:AccessIdentity, sessionHash:string, mandate:string) {
  const actor = [sessionHash,identity.subject,identity.email,mandate] as const
  const query = (sql:string) => db.prepare(secretariatActorScope + sql)
  const hasAccess = (id:string) => query(`SELECT 1 FROM actor a JOIN secretariat_document_versions d ON ${visible}
    WHERE d.id=?5 AND d.version=1`).bind(...actor,id).first()

  return {
    async list(kind:DocumentCreate['kind'], after?:string):Promise<DocumentList|null> {
      const [permission, rows] = await db.batch([
        query("SELECT role FROM actor").bind(...actor),
        query(`SELECT ${entryFields}
          FROM actor a JOIN secretariat_document_versions first ON first.workspace_id=a.workspace_id
          JOIN secretariat_document_versions d ON ${visible} AND d.id=first.id AND d.version=${latestVersion}
          WHERE first.version=1 AND first.kind=?5 AND (?6 IS NULL OR first.id>?6) ORDER BY first.id LIMIT 21`)
          .bind(...actor,kind,after ?? null),
      ])
      const role = (permission?.results[0] as {role:string} | undefined)?.role
      if (!role || !rows) return null
      const entries = rows.results.slice(0,20) as DocumentList['entries']
      return { entries, next:rows.results.length>20 ? entries[19]!.id : null, canRestrict:role==='owner' }
    },

    async detail(id:string, version?:number):Promise<DocumentDetail|null> {
      const row = await query(`SELECT ${entryFields},d.content,d.source_template_id AS sourceId,
        d.source_template_version AS sourceVersion,d.created_at AS createdAt,a.role,${latestVersion} AS latest
        FROM actor a JOIN secretariat_document_versions d ON ${visible}
        WHERE d.id=?5 AND d.version=COALESCE(?6,${latestVersion})`).bind(...actor,id,version ?? null).first<DetailRow>()
      if (!row) return null
      const {sourceId,sourceVersion,role,latest,createdAt,...document} = row
      const canEdit = latest===document.version && document.status==='draft'
      return { ...document, createdAt:new Date(createdAt*1000).toISOString(),
        source:sourceId && sourceVersion ? {id:sourceId,version:sourceVersion} : null,
        canEdit,canFinalize:canEdit && role==='owner' && document.kind==='document' }
    },

    async history(id:string, before?:number) {
      const [permission, result] = await db.batch([
        query(`SELECT 1 FROM actor a JOIN secretariat_document_versions d ON ${visible} WHERE d.id=?5 AND d.version=1`).bind(...actor,id),
        query(`SELECT d.version,d.title,d.status,d.created_at AS createdAt
          FROM actor a JOIN secretariat_document_versions d ON ${visible}
          WHERE d.id=?5 AND (?6 IS NULL OR d.version<?6) ORDER BY d.version DESC LIMIT 21`).bind(...actor,id,before ?? null),
      ])
      if (!permission?.results.length || !result) return null
      const rows = result.results as {version:number;title:string;status:string;createdAt:number}[]
      return {entries:rows.slice(0,20).map(({createdAt,...row})=>({...row,createdAt:new Date(createdAt*1000).toISOString()})),
        next:rows.length>20 ? rows[19]!.version : null}
    },

    async create(input:DocumentCreate) {
      const source = 'source' in input ? input.source : null
      const args = [...actor,input.id,input.kind,input.category,input.confidentiality,
        'title' in input ? input.title : null,'content' in input ? input.content : null,source?.id ?? null,source?.version ?? null] as const
      const result = await query(`INSERT INTO secretariat_document_versions (
          workspace_id,id,version,kind,category,confidentiality,title,content,status,source_template_id,source_template_version,actor_mandate_id,created_at
        ) SELECT a.workspace_id,?5,1,?6,?7,?8,COALESCE(?9,t.title),COALESCE(?10,t.content),'draft',?11,?12,a.id,unixepoch()
          FROM actor a LEFT JOIN secretariat_document_versions t ON t.workspace_id=a.workspace_id AND t.id=?11 AND t.version=?12
            AND t.kind='template' AND (t.confidentiality='office' OR ?8='confidential')
          WHERE (?8='office' OR a.role='owner') AND (?11 IS NULL OR t.id IS NOT NULL)
          ON CONFLICT(workspace_id,id,version) DO NOTHING RETURNING id`).bind(...args).first()
      if (result) return 'created'
      const replay = await query(`SELECT 1 FROM actor a JOIN secretariat_document_versions d ON ${visible}
        WHERE d.id=?5 AND d.version=1 AND d.kind=?6 AND d.category=?7 AND d.confidentiality=?8 AND d.actor_mandate_id=a.id
          AND d.source_template_id IS ?11 AND d.source_template_version IS ?12 AND (?11 IS NOT NULL OR (d.title=?9 AND d.content=?10))`).bind(...args).first()
      if (replay) return 'replayed'
      return await hasAccess(input.id) ? 'conflict' : 'not_found'
    },

    async auditExport(id:string,version:number) {
      return query(`INSERT INTO secretariat_document_exports(id,workspace_id,document_id,version,actor_mandate_id,occurred_at)
        SELECT ?7,d.workspace_id,d.id,d.version,a.id,unixepoch() FROM actor a
        JOIN secretariat_document_versions d ON ${visible}
        WHERE d.id=?5 AND d.version=?6 AND d.kind='document' AND d.status='final' RETURNING id`)
        .bind(...actor,id,version,crypto.randomUUID()).first()
    },

    async change(id:string, version:number, update?:DocumentUpdate) {
      const result = await query(`INSERT INTO secretariat_document_versions (
          workspace_id,id,version,kind,category,confidentiality,title,content,status,source_template_id,source_template_version,actor_mandate_id,created_at
        ) SELECT d.workspace_id,d.id,d.version+1,d.kind,d.category,d.confidentiality,
          COALESCE(?7,d.title),COALESCE(?8,d.content),?9,d.source_template_id,d.source_template_version,a.id,unixepoch()
          FROM actor a JOIN secretariat_document_versions d ON ${visible}
          WHERE d.id=?5 AND d.version=?6 AND d.version=${latestVersion} AND d.status='draft'
            AND (?9='draft' OR (d.kind='document' AND a.role='owner'))
          ON CONFLICT(workspace_id,id,version) DO NOTHING RETURNING id`)
        .bind(...actor,id,version,update?.title ?? null,update?.content ?? null,update ? 'draft' : 'final').first()
      return result ? 'updated' : await hasAccess(id) ? 'conflict' : 'not_found'
    },
  }
}
