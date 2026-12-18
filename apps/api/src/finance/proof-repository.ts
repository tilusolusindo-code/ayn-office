import type { FinanceProof, FinanceProofView } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AttachmentBucket } from '../env'
import { attachmentDigest } from '../private-file'
import { financeScope } from './repository'

const scopedEntry = `
  , visible_entry AS (
    SELECT f.workspace_id,f.id,a.id AS mandate_id,
      a.subject=submitter.subject AS own,
      (a.subject=submitter.subject AND (f.status IN ('pending','approved') OR f.book_kind='personal')) AS can_upload
    FROM actor a JOIN finance_entries f ON f.workspace_id=a.workspace_id
    JOIN mandates submitter ON submitter.id=f.submitted_by
    WHERE f.id=?5 AND f.direction='expense'
      AND (f.book_kind<>'personal' OR (a.role='owner' AND f.personal_subject=a.subject))
      AND (a.role<>'assistant' OR (f.kind='reimbursement' AND a.subject=submitter.subject))
  )
`
type ProofRow =
  | (FinanceProof & {sha:string;key:string;size:number;own:number;allowed:number})
  | {name:null;contentType:null;sha:null;key:null;size:null;own:number;allowed:number}

export function financeProofRepository(db:D1Database,actor:readonly [string,string,string,string],bucket?:AttachmentBucket) {
  const statement = (sql:string) => db.prepare(financeScope('claims')+scopedEntry+sql)
  const get = (entryId:string) => statement(`
    SELECT p.name,p.content_type AS contentType,p.byte_count AS size,p.digest AS sha,p.storage_key AS key,
      e.own,e.can_upload AS allowed
    FROM visible_entry e LEFT JOIN finance_proofs p ON p.workspace_id=e.workspace_id AND p.entry_id=e.id
  `).bind(...actor,entryId).first<ProofRow>()

  return {
    async info(entryId:string):Promise<FinanceProofView|null> {
      const row = await get(entryId)
      if (!row) return null
      return {
        file:row.key?{name:row.name,contentType:row.contentType,size:row.size}:null,
        canUpload:Boolean(bucket && row.allowed && !row.key),
        canDownload:Boolean(bucket && row.key),
      }
    },

    async upload(entryId:string,input:FinanceProof,bytes:ArrayBuffer) {
      const row = await get(entryId)
      if (!row) return 'not_found'
      if (!row.own) return 'conflict'
      if (!bucket) return 'unavailable'
      const sha = await attachmentDigest(bytes)
      const same = (current:ProofRow|null) => current?.own && current.name===input.name && current.contentType===input.contentType
        && current.sha===sha && current.size===bytes.byteLength
      if (same(row)) return 'replayed'
      if (!row.allowed || row.key) return 'conflict'

      const key = 'finance/' + crypto.randomUUID()
      try {
        await bucket.put(key,bytes)
        const saved = await statement(`
          INSERT INTO finance_proofs(workspace_id,entry_id,uploader_mandate_id,name,content_type,byte_count,digest,storage_key,uploaded_at)
          SELECT e.workspace_id,e.id,e.mandate_id,?6,?7,?8,?9,?10,unixepoch()
          FROM visible_entry e WHERE e.can_upload=1
          ON CONFLICT(workspace_id,entry_id) DO NOTHING RETURNING entry_id
        `).bind(...actor,entryId,input.name,input.contentType,bytes.byteLength,sha,key).first()
        if (saved) return 'created'
        await bucket.delete(key)
        const current = await get(entryId)
        return same(current)?'replayed':current?'conflict':'not_found'
      } catch {
        // Preserve the bytes if a database acknowledgement failed after committing metadata.
        try {
          const persisted = await db.prepare('SELECT 1 FROM finance_proofs WHERE storage_key=?').bind(key).first()
          if (!persisted) await bucket.delete(key)
        } catch { /* reconcile storage before enabling production */ }
        return 'unavailable'
      }
    },

    async download(entryId:string) {
      const row = await get(entryId)
      if (!row?.key) return {status:'not_found'} as const
      if (!bucket) return {status:'unavailable'} as const
      try {
        const object = await bucket.get(row.key)
        if (!object || object.size!==row.size) return {status:'unavailable'} as const
        const bytes = await object.arrayBuffer()
        if (bytes.byteLength!==row.size || await attachmentDigest(bytes)!==row.sha) return {status:'unavailable'} as const
        const audit = await statement(`
          INSERT INTO finance_proof_reads(id,workspace_id,entry_id,actor_mandate_id,read_at)
          SELECT ?7,e.workspace_id,e.id,e.mandate_id,unixepoch()
          FROM visible_entry e JOIN finance_proofs p ON p.workspace_id=e.workspace_id AND p.entry_id=e.id
          WHERE p.storage_key=?6 RETURNING id
        `).bind(...actor,entryId,row.key,crypto.randomUUID()).first()
        return audit?{status:'ok',name:row.name,bytes} as const:{status:'not_found'} as const
      } catch { return {status:'unavailable'} as const }
    },
  }
}
