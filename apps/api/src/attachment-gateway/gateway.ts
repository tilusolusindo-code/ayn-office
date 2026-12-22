import { passiveArchivePage } from '../../../../packages/contracts/src/passive-archive-gateway'
import type { PassiveArchiveReason } from '../../../../packages/contracts/src/passive-archive-gateway'
import type { QueryClient } from '../access/postgres-delegation'
import type { AttachmentBucket } from '../env'
import { attachmentDigest } from '../private-file'
import { inspectPassiveText, PASSIVE_TEXT_MAX_BYTES, passivePreviewHtml } from './passive-policy'

export type GatewayTarget={kind:'document'|'report';id:string;version:number}
type Uploaded={id:string;name:string;type:string;bytes:ArrayBuffer}
const key=(prefix:string,value:unknown):value is string=>typeof value==='string'
  && value.startsWith(prefix) && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value.slice(prefix.length))
const hash=/^[0-9a-f]{64}$/

export function passiveArchiveGateway(db:QueryClient,store:AttachmentBucket|undefined) {
  const identity=(target:GatewayTarget)=>[target.kind,target.id,target.version] as const
  async function first<Row>(query:string,params:(string|number|null)[]) {
    return (await db.query<Row>(query,params)).rows[0]??null
  }
  async function decision(target:GatewayTarget,id:string,digest:string,status:'sealed'|'blocked'|'failed',reason:PassiveArchiveReason|null){
    return (await first<{ok:boolean}>(
      'SELECT ayn_office.passive_archive_decide($1,$2,$3,$4::uuid,$5,$6,$7) AS ok',
      [...identity(target),id,digest,status,reason]))?.ok===true
  }
  async function readAudit(target:GatewayTarget,id:string,sealedKey:string,digest:string,mode:'preview'|'download'|'integrity_failed'){
    return (await first<{ok:boolean}>(
      'SELECT ayn_office.passive_archive_record_read($1,$2,$3,$4::uuid,$5,$6,$7) AS ok',
      [...identity(target),id,sealedKey,digest,mode]))?.ok===true
  }
  async function readObject(objectKey:string,size:number){
    const object=await store?.get(objectKey)
    if(!object)return {status:'missing' as const}
    if(object.size!==size||object.size>PASSIVE_TEXT_MAX_BYTES)return {status:'mismatch' as const}
    const bytes=await object.arrayBuffer()
    if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==size)return {status:'mismatch' as const}
    // Nullify aliasing between the object reader, the verifier and the eventual response.
    return {status:'ok' as const,bytes:bytes.slice(0)}
  }
  return {
    async list(target:GatewayTarget){
      const row=await first<{page:unknown}>('SELECT ayn_office.passive_archive_list($1,$2,$3) AS page',[...identity(target)])
      return row?.page==null?null:passiveArchivePage.parse(row.page)
    },
    async upload(target:GatewayTarget,source:Uploaded){
      if(!store)return {status:'unavailable' as const}
      const bytes=source.bytes.slice(0), size=bytes.byteLength, digest=await attachmentDigest(bytes)
      const row=await first<{result:string;quarantineKey:string|null;sealedKey:string|null}>(
        'SELECT * FROM ayn_office.passive_archive_begin($1,$2,$3,$4::uuid,$5,$6,$7,$8)',
        [...identity(target),source.id,source.name,source.type,size,digest])
      if(!row)return {status:'not_found' as const}
      if(row.result==='replayed')return {status:'replayed' as const}
      if(row.result==='limited')return {status:'limited' as const}
      if(row.result==='conflict')return {status:'conflict' as const}
      if(row.result!=='new'||!key('gate-quarantine/',row.quarantineKey)||!key('gate-sealed/',row.sealedKey))
        return {status:'unavailable' as const}
      try {
        await store.put(row.quarantineKey,bytes)
        const quarantine=await readObject(row.quarantineKey,size)
        if(quarantine.status!=='ok'||await attachmentDigest(quarantine.bytes)!==digest) {
          await decision(target,source.id,digest,'failed',quarantine.status==='missing'?'storage':'integrity')
          return {status:'unavailable' as const}
        }
        const inspection=await inspectPassiveText(source.name,source.type,new Uint8Array(quarantine.bytes))
        if(!inspection.ok) {
          return await decision(target,source.id,digest,'blocked',inspection.reason)
            ?{status:'blocked' as const,reason:inspection.reason}:{status:'not_found' as const}
        }
        if(inspection.sha256!==digest) {
          await decision(target,source.id,digest,'failed','integrity')
          return {status:'unavailable' as const}
        }
        await store.put(row.sealedKey,quarantine.bytes)
        const sealed=await readObject(row.sealedKey,size)
        if(sealed.status!=='ok'||await attachmentDigest(sealed.bytes)!==digest){
          await decision(target,source.id,digest,'failed',sealed.status==='missing'?'storage':'integrity')
          return {status:'unavailable' as const}
        }
        const published=await decision(target,source.id,digest,'sealed',null)
        // Never clean up unknown objects on a failed/ambiguous commit. Quarantine stays
        // inaccessible and an uncommitted sealed key also remains inaccessible.
        return published?{status:'sealed' as const}:{status:'not_found' as const}
      } catch {
        try{await decision(target,source.id,digest,'failed','storage')}catch{/* do not release bytes */}
        return {status:'unavailable' as const}
      }
    },
    /** Owner-only legal-hold marker. It only records intent; the gateway never deletes objects. */
    async setHold(target:GatewayTarget,id:string,hold:boolean){
      return (await first<{ok:boolean}>(
        'SELECT ayn_office.passive_archive_set_hold($1,$2,$3,$4::uuid,$5::boolean) AS ok',[...identity(target),id,hold?'true':'false']))?.ok===true
    },
    /**
     * Owner-only recovery. Re-creates the sealed copy from the verified quarantine copy under a new key.
     * Never overwrites or deletes: an unreadable or tampered old sealed object is left in place as evidence.
     */
    async reseal(target:GatewayTarget,id:string){
      if(!store)return {status:'unavailable' as const}
      const row=await first<{quarantineKey:string;oldSealedKey:string;newSealedKey:string;name:string;size:number;digest:string}>(
        'SELECT * FROM ayn_office.passive_archive_reseal_begin($1,$2,$3,$4::uuid)',[...identity(target),id])
      if(!row)return {status:'not_found' as const}
      if(!key('gate-quarantine/',row.quarantineKey)||!key('gate-sealed/',row.oldSealedKey)||!key('gate-sealed/',row.newSealedKey)
        ||!hash.test(row.digest)||!Number.isSafeInteger(row.size)||row.size<1||row.size>PASSIVE_TEXT_MAX_BYTES)
        return {status:'unavailable' as const}
      try{
        const current=await readObject(row.oldSealedKey,row.size)
        if(current.status==='ok'){
          const check=await inspectPassiveText(row.name,'text/plain',new Uint8Array(current.bytes))
          if(check.ok&&check.sha256===row.digest){
            // A healthy sealed copy needs no recovery; failed entries with a healthy object stay failed (investigate).
            return {status:'not_needed' as const}
          }
        }
        const source=await readObject(row.quarantineKey,row.size)
        if(source.status!=='ok')return {status:'unrecoverable' as const}
        const verified=await inspectPassiveText(row.name,'text/plain',new Uint8Array(source.bytes))
        if(!verified.ok||verified.sha256!==row.digest)return {status:'unrecoverable' as const}
        await store.put(row.newSealedKey,source.bytes)
        const copy=await readObject(row.newSealedKey,row.size)
        if(copy.status!=='ok'||await attachmentDigest(copy.bytes)!==row.digest)return {status:'unrecoverable' as const}
        const committed=await first<{ok:boolean}>(
          'SELECT ayn_office.passive_archive_reseal_commit($1,$2,$3,$4::uuid,$5,$6,$7) AS ok',
          [...identity(target),id,row.oldSealedKey,row.newSealedKey,row.digest])
        return committed?.ok===true?{status:'resealed' as const}:{status:'not_found' as const}
      }catch{return {status:'unavailable' as const}}
    },
    async read(target:GatewayTarget,id:string,mode:'preview'|'download'){
      const row=await first<{sealedKey:string;name:string;size:number;digest:string}>(
        'SELECT * FROM ayn_office.passive_archive_get($1,$2,$3,$4::uuid)',[...identity(target),id])
      if(!row)return {status:'not_found' as const}
      if(!store||!key('gate-sealed/',row.sealedKey)||!hash.test(row.digest)||!Number.isSafeInteger(row.size)
        ||row.size<1||row.size>PASSIVE_TEXT_MAX_BYTES)return {status:'unavailable' as const}
      try{
        const object=await readObject(row.sealedKey,row.size)
        if(object.status==='missing')return {status:'unavailable' as const}
        const check=object.status==='ok'
          ?await inspectPassiveText(row.name,'text/plain',new Uint8Array(object.bytes)):null
        if(object.status!=='ok'||!check?.ok||check.sha256!==row.digest) {
          await readAudit(target,id,row.sealedKey,row.digest,'integrity_failed')
          return {status:'unavailable' as const}
        }
        // This is after private Storage I/O and checks the same evidence atomically
        // with the read audit. Revocation or a failed audit suppresses the response.
        if(!await readAudit(target,id,row.sealedKey,row.digest,mode))return {status:'not_found' as const}
        return mode==='preview'?{status:'preview' as const,html:passivePreviewHtml(check.text)}
          :{status:'download' as const,bytes:object.bytes,name:row.name}
      }catch{return {status:'unavailable' as const}}
    },
  }
}
