import { archiveAttachmentLimit } from '@ayn/contracts'
import type { ArchiveAttachmentPage } from '@ayn/contracts'
import type { QueryClient, TransactionClient } from './access/postgres-delegation'
import type { archiveAttachmentRepository } from './archive-repository'
import type { AttachmentBucket } from './env'
import { attachmentDigest } from './private-file'

type Param=string|number
type Metadata={key:string;name:string;size:number;digest:string}
const scope=`WITH target AS (
  SELECT a.workspace_id,t.actor_id,t.version,t.can_upload,$1::text AS id,$3::text AS kind
  FROM ayn_office.staging_actor() a CROSS JOIN LATERAL ayn_office.staging_archive_target(a.workspace_id,$3,$1,$2) t
)`
const match='f.workspace_id=t.workspace_id AND f.kind=t.kind AND f.target_id=t.id AND f.version<=t.version'
const count=`(SELECT COUNT(*) FROM ayn_office.archive_attachments f WHERE ${match})`

export function postgresArchive(db:QueryClient & TransactionClient,kind:'document'|'report',bucket?:AttachmentBucket):ReturnType<typeof archiveAttachmentRepository> {
  const first=async <T>(query:string,params:Param[],client:QueryClient=db)=>(await client.query<T>(scope+query,params)).rows[0]??null
  const access=(args:Param[])=>first<{can_upload:boolean}>(' SELECT can_upload FROM target',args)
  return {
    async list(id,version) {
      const row=await first<{can_upload:boolean;entries:ArchiveAttachmentPage['entries']}>(`, page AS (
        SELECT f.id,f.name,f.content_type AS "contentType",f.byte_count AS size,f.version,f.uploaded_at
        FROM target t JOIN ayn_office.archive_attachments f ON ${match}
        ORDER BY f.uploaded_at,f.id COLLATE "C" LIMIT ${archiveAttachmentLimit}
      ) SELECT can_upload,(SELECT COALESCE(jsonb_agg(to_jsonb(page)-'uploaded_at' ORDER BY uploaded_at,id COLLATE "C"),'[]') FROM page) AS entries
        FROM target`,[id,version,kind])
      return row?{entries:row.entries,canUpload:Boolean(bucket&&row.can_upload&&row.entries.length<archiveAttachmentLimit),
        canDownload:Boolean(bucket)}:null
    },

    async upload(id,version,input,bytes) {
      const target=[id,version,kind]
      const allowed=await access(target)
      if (!allowed) return 'not_found'
      if (!bucket) return 'unavailable'
      const digest=await attachmentDigest(bytes)
      const params=[...target,input.id,input.name,input.contentType,bytes.byteLength,digest]
      const replay=(client?:QueryClient)=>first(`
        SELECT 1 FROM target t JOIN ayn_office.archive_attachments f ON ${match}
        WHERE f.version=t.version AND f.id=$4 AND f.name=$5 AND f.content_type=$6 AND f.byte_count=$7 AND f.digest=$8
          AND f.uploader_mandate_id=t.actor_id`,params,client)
      if (await replay()) return 'replayed'
      if (!allowed.can_upload||!await first(` SELECT 1 FROM target t WHERE ${count}<${archiveAttachmentLimit}`,target)) return 'conflict'

      const key='archive/'+crypto.randomUUID()
      let wroteObject=false
      try {
        await bucket.put(key,bytes)
        wroteObject=true
        const result=await db.transaction(async tx=>{
          const locked=await first(` SELECT w.id FROM target t
            JOIN ayn_office.workspaces w ON w.id=t.workspace_id FOR UPDATE OF w`,target,tx)
          if (!locked) return 'not_found' as const
          if (kind==='report'&&!await first(` SELECT r.event_id FROM target t JOIN ayn_office.pora_event_reports r
            ON r.workspace_id=t.workspace_id AND r.event_id=t.id AND r.version=t.version
            WHERE t.can_upload FOR NO KEY UPDATE OF r`,target,tx)) return 'conflict' as const
          const saved=await first(`INSERT INTO ayn_office.archive_attachments(
            workspace_id,target_id,kind,id,document_id,event_id,version,uploader_mandate_id,name,content_type,byte_count,digest,storage_key)
            SELECT t.workspace_id,t.id,t.kind,$4,CASE WHEN t.kind='document' THEN t.id END,
              CASE WHEN t.kind='report' THEN t.id END,t.version,t.actor_id,$5,$6,$7,$8,$9
            FROM target t WHERE t.can_upload AND ${count}<${archiveAttachmentLimit}
            ON CONFLICT(workspace_id,kind,target_id,id) DO NOTHING RETURNING id`,[...params,key],tx)
          if (saved) return 'created' as const
          if (await replay(tx)) return 'replayed' as const
          return 'conflict' as const
        })
        if (result!=='created') await bucket.delete(key)
        return result
      } catch {
        if (!wroteObject) return 'unavailable'
        // If scope disappeared or the read itself fails, retain bytes for reconciliation.
        try {
          const state=await first<{persisted:boolean}>(`SELECT EXISTS(
            SELECT 1 FROM ayn_office.archive_attachments f WHERE ${match} AND f.storage_key=$4
          ) AS persisted FROM target t`,[...target,key])
          if (state&&!state.persisted) await bucket.delete(key)
        } catch { /* no evidence that cleanup is safe */ }
        return 'unavailable'
      }
    },

    async download(id,version,attachmentId) {
      const args=[id,version,kind,attachmentId]
      const selected=await first<Metadata>(`SELECT f.storage_key AS key,f.name,f.byte_count AS size,f.digest
        FROM target t JOIN ayn_office.archive_attachments f ON ${match} WHERE f.id=$4`,args)
      if (!selected) return {status:'not_found'}
      if (!bucket) return {status:'unavailable'}
      try {
        const object=await bucket.get(selected.key)
        if (!object||object.size!==selected.size) return {status:'unavailable'}
        const bytes=await object.arrayBuffer()
        if (bytes.byteLength!==selected.size||await attachmentDigest(bytes)!==selected.digest) return {status:'unavailable'}
        const audit=await first(`INSERT INTO ayn_office.archive_attachment_reads(id,workspace_id,kind,target_id,attachment_id,actor_mandate_id)
          SELECT $6,t.workspace_id,t.kind,t.id,f.id,t.actor_id
          FROM target t JOIN ayn_office.archive_attachments f ON ${match} WHERE f.id=$4 AND f.storage_key=$5 RETURNING 1`,
        [...args,selected.key,crypto.randomUUID()])
        return audit?{status:'ok',name:selected.name,bytes}:{status:'not_found'}
      } catch {return {status:'unavailable'}}
    },
  }
}
