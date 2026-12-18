import { archiveAttachmentLimit } from '@ayn/contracts'
import type { ArchiveAttachment, ArchiveAttachmentPage } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AttachmentBucket } from './env'
import { poraActorScope } from './pora/scope'
import { attachmentDigest } from './private-file'
import { secretariatActorScope } from './secretariat/repository'

const documentAccess = secretariatActorScope + `
  , target AS (
    SELECT a.workspace_id,a.id AS actor_id,d.id,d.version,'document' AS kind,
      (d.status='draft' AND NOT EXISTS (
        SELECT 1 FROM secretariat_document_versions later
        WHERE later.workspace_id=d.workspace_id AND later.id=d.id AND later.version>d.version
      )) AS can_upload
    FROM actor a JOIN secretariat_document_versions d ON d.workspace_id=a.workspace_id
    WHERE d.kind='document' AND d.id=?5 AND d.version=?6 AND (d.confidentiality='office' OR a.role='owner')
  )`

const reportAccess = poraActorScope + `
  , target AS (
    SELECT a.workspace_id,a.id AS actor_id,r.event_id AS id,r.version,'report' AS kind,
      (r.status='draft' AND a.role='assistant' AND a.subject=author.subject) AS can_upload
    FROM actor a JOIN pora_event_reports r ON r.workspace_id=a.workspace_id
    JOIN mandates author ON author.id=r.author_mandate_id
    WHERE a.can_manage=1 AND r.event_id=?5 AND r.version=?6
  )`

const matching = 'f.workspace_id=t.workspace_id AND f.kind=t.kind AND f.target_id=t.id AND f.version<=t.version'
const currentCount = `(SELECT COUNT(*) FROM archive_attachments f WHERE ${matching})`
type StoredAttachment = {key:string;name:string;size:number;digest:string}

export function archiveAttachmentRepository(db:D1Database,actor:readonly [string,string,string,string],
  kind:'document'|'report',bucket?:AttachmentBucket) {
  const query=(sql:string)=>db.prepare((kind==='document'?documentAccess:reportAccess)+sql)
  const access=(id:string,version:number)=>query('SELECT can_upload FROM target').bind(...actor,id,version).first<{can_upload:number}>()

  return {
    async list(id:string,version:number):Promise<ArchiveAttachmentPage|null> {
      const args=[...actor,id,version] as const
      const [allowed,result] = await db.batch([
        query('SELECT can_upload FROM target').bind(...args),
        query(`SELECT f.id,f.name,f.content_type AS contentType,f.byte_count AS size,f.version
          FROM target t JOIN archive_attachments f ON ${matching} ORDER BY f.uploaded_at,f.id LIMIT ${archiveAttachmentLimit}`).bind(...args),
      ])
      if (!allowed?.results.length || !result) return null
      const entries = result.results as ArchiveAttachmentPage['entries']
      const permission = allowed.results[0] as {can_upload:number}
      return {entries,canUpload:Boolean(bucket&&permission.can_upload&&entries.length<archiveAttachmentLimit),
        canDownload:Boolean(bucket)}
    },

    async upload(id:string,version:number,input:ArchiveAttachment,bytes:ArrayBuffer) {
      const allowed = await access(id,version)
      if (!allowed) return 'not_found'
      if (!bucket) return 'unavailable'
      const hash = await attachmentDigest(bytes)
      const args = [...actor,id,version,input.id,input.name,input.contentType,bytes.byteLength,hash] as const
      const replay=()=>query(`SELECT 1 FROM target t JOIN archive_attachments f ON ${matching}
        WHERE f.version=t.version AND f.id=?7 AND f.uploader_mandate_id=t.actor_id
          AND f.name=?8 AND f.content_type=?9 AND f.byte_count=?10 AND f.digest=?11`).bind(...args).first()
      if (await replay()) return 'replayed'
      if (!allowed.can_upload || !await query(`SELECT 1 FROM target t WHERE ${currentCount}<${archiveAttachmentLimit}`)
        .bind(...actor,id,version).first()) return 'conflict'
      const key='archive/'+crypto.randomUUID()
      try {
        await bucket.put(key,bytes)
        const saved=await query(`INSERT INTO archive_attachments(
            workspace_id,target_id,kind,id,document_id,event_id,version,uploader_mandate_id,name,content_type,byte_count,digest,storage_key,uploaded_at
          ) SELECT t.workspace_id,t.id,t.kind,?7,
            CASE WHEN t.kind='document' THEN t.id END,CASE WHEN t.kind='report' THEN t.id END,
            t.version,t.actor_id,?8,?9,?10,?11,?12,unixepoch() FROM target t
          WHERE t.can_upload=1 AND ${currentCount}<${archiveAttachmentLimit}
          ON CONFLICT(workspace_id,kind,target_id,id) DO NOTHING RETURNING id`).bind(...args,key).first()
        if (saved) return 'created'
        await bucket.delete(key)
        if (await replay()) return 'replayed'
        return await access(id,version)?'conflict':'not_found'
      } catch {
        // Keep the bytes if D1 already committed the reference.
        try {
          if (!await db.prepare('SELECT 1 FROM archive_attachments WHERE storage_key=?').bind(key).first()) await bucket.delete(key)
        } catch { /* reconcile storage before enabling production */ }
        return 'unavailable'
      }
    },

    async download(id:string,version:number,attachmentId:string) {
      const args=[...actor,id,version,attachmentId] as const
      const selected=await query(`SELECT f.storage_key AS key,f.name,f.byte_count AS size,f.digest
        FROM target t JOIN archive_attachments f ON ${matching} WHERE f.id=?7`).bind(...args).first<StoredAttachment>()
      if (!selected) return {status:'not_found'} as const
      if (!bucket) return {status:'unavailable'} as const
      try {
        const object=await bucket.get(selected.key)
        if (!object || object.size!==selected.size) return {status:'unavailable'} as const
        const bytes=await object.arrayBuffer()
        if (bytes.byteLength!==selected.size || await attachmentDigest(bytes)!==selected.digest) return {status:'unavailable'} as const
        const audit=await query(`INSERT INTO archive_attachment_reads(id,workspace_id,kind,target_id,attachment_id,actor_mandate_id,read_at)
          SELECT ?9,t.workspace_id,t.kind,t.id,f.id,t.actor_id,unixepoch()
          FROM target t JOIN archive_attachments f ON ${matching}
          WHERE f.id=?7 AND f.storage_key=?8 RETURNING id`).bind(...args,selected.key,crypto.randomUUID()).first()
        return audit?{status:'ok',name:selected.name,bytes} as const:{status:'not_found'} as const
      } catch {return {status:'unavailable'} as const}
    },
  }
}
