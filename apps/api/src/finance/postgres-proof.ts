import type {FinanceProof,FinanceProofView} from '@ayn/contracts'
import type {QueryClient} from '../access/postgres-delegation'
import type {AttachmentBucket} from '../env'
import {attachmentDigest} from '../private-file'
import type {financeProofRepository} from './proof-repository'

const scope=`WITH entry AS (
  SELECT * FROM ayn_office.finance_proof_access WHERE entry_id=$1
)`
type Metadata=FinanceProof&{size:number;key:string;digest:string}
type Row={own:boolean;can_upload:boolean;file:Metadata|null}

export function postgresFinanceProof(db:QueryClient,bucket?:AttachmentBucket):ReturnType<typeof financeProofRepository> {
  const first=async <T>(sql:string,params:(string|number)[])=>(await db.query<T>(scope+sql,params)).rows[0]??null
  const get=(id:string)=>first<Row>(`
    SELECT e.own,e.can_upload,CASE WHEN p.entry_id IS NOT NULL THEN jsonb_build_object(
      'name',p.name,'contentType',p.content_type,'size',p.byte_count,'digest',p.digest,'key',p.storage_key) END AS file
    FROM entry e LEFT JOIN ayn_office.finance_proofs p ON p.workspace_id=e.workspace_id AND p.entry_id=e.entry_id`,[id])

  return {
    async info(id):Promise<FinanceProofView|null> {
      const row=await get(id)
      if (!row) return null
      const file=row.file
      return {file:file?{name:file.name,contentType:file.contentType,size:file.size}:null,
        canUpload:Boolean(bucket&&row.can_upload&&!file),canDownload:Boolean(bucket&&file)}
    },

    async upload(id,input,bytes) {
      const row=await get(id)
      if (!row) return 'not_found'
      if (!row.own) return 'conflict'
      if (!bucket) return 'unavailable'
      const digest=await attachmentDigest(bytes)
      const same=(current:Row|null)=>current?.own&&current.file?.digest===digest
        &&current.file.name===input.name&&current.file.contentType===input.contentType&&current.file.size===bytes.byteLength
      if (same(row)) return 'replayed'
      if (!row.can_upload||row.file) return 'conflict'

      const key='finance/'+crypto.randomUUID()
      try {
        await bucket.put(key,bytes)
        const inserted=await first(`
          INSERT INTO ayn_office.finance_proofs(workspace_id,entry_id,uploader_mandate_id,name,
            content_type,byte_count,digest,storage_key,uploaded_at)
          SELECT e.workspace_id,e.entry_id,e.mandate_id,$2,$3,$4,$5,$6,ayn_office.epoch_seconds()
          FROM entry e WHERE e.can_upload ON CONFLICT(workspace_id,entry_id) DO NOTHING RETURNING entry_id`,
        [id,input.name,input.contentType,bytes.byteLength,digest,key])
        if (inserted) return 'created'
        await bucket.delete(key)
        const current=await get(id)
        return same(current)?'replayed':current?'conflict':'not_found'
      } catch {
        try {
          const current=await get(id)
          if (current&&current.file?.key!==key) await bucket.delete(key)
        } catch { /* Keep the object when commit or rollback cannot be proved. */ }
        return 'unavailable'
      }
    },

    async download(id) {
      const file=(await get(id))?.file
      if (!file) return {status:'not_found'}
      if (!bucket) return {status:'unavailable'}
      try {
        const object=await bucket.get(file.key)
        if (!object||object.size!==file.size) return {status:'unavailable'}
        const bytes=await object.arrayBuffer()
        if (bytes.byteLength!==file.size||await attachmentDigest(bytes)!==file.digest) return {status:'unavailable'}
        const audit=await first(`
          , visible AS MATERIALIZED (
            SELECT e.workspace_id,e.entry_id,e.mandate_id FROM entry e
            JOIN ayn_office.finance_proofs p ON p.workspace_id=e.workspace_id AND p.entry_id=e.entry_id
            WHERE p.storage_key=$2
          ), recorded AS (
            INSERT INTO ayn_office.finance_proof_reads(id,workspace_id,entry_id,actor_mandate_id,read_at)
            SELECT $3,workspace_id,entry_id,mandate_id,ayn_office.epoch_seconds() FROM visible
          ) SELECT 1 FROM visible`,[id,file.key,crypto.randomUUID()])
        return audit?{status:'ok',name:file.name,bytes}:{status:'not_found'}
      } catch { return {status:'unavailable'} }
    },
  }
}
