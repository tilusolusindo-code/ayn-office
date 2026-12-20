import { useState,useRef,useEffect,useCallback } from 'react'
import { runtimeCampaignCatalogBinding,type runtimeCampaignCatalogBindingInput } from '../../../packages/contracts/src/campaign-runtime-catalog-binding'
import { runtimeCampaignId,runtimeCampaignWorkspace } from '../../../packages/contracts/src/campaign-runtime'
import { delegationId } from '../../../packages/contracts/src/delegation'
import { poraLocations } from '../../../packages/contracts/src/pora-gis'
import { DeskState } from './desk-system'
import { formatWib } from './wib-display'

type Props={workspaceId:string;mandateId:string;campaignId:string;entryId:string;enabled:boolean}
type Binding=ReturnType<typeof runtimeCampaignCatalogBinding.parse>
type Input=ReturnType<typeof runtimeCampaignCatalogBindingInput.parse>
const unavailable='Pengaitan lokasi tidak tersedia untuk pilihan ini.'
const timeoutMs=12_000

export function CampaignRuntimeCatalogBinding({workspaceId,mandateId,campaignId,entryId,enabled}:Props) {
  if(!enabled||!runtimeCampaignWorkspace.safeParse(workspaceId).success||!delegationId.safeParse(mandateId).success||
    !runtimeCampaignId.safeParse(campaignId).success||!runtimeCampaignId.safeParse(entryId).success)return null
  const campaign=campaignId.toLowerCase(),entry=entryId.toLowerCase()
  const endpoint='/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/mandates/'+encodeURIComponent(mandateId)+
    '/campaigns/'+campaign+'/register/'+entry+'/location-binding'
  return <Disclosure key={endpoint} endpoint={endpoint} campaign={campaign} entry={entry}/>
}

function Disclosure({endpoint,campaign,entry}:{endpoint:string;campaign:string;entry:string}) {
  const [opened,setOpened]=useState(false)
  const [open,setOpen]=useState(false)
  return <details onToggle={event=>{setOpen(event.currentTarget.open);if(event.currentTarget.open)setOpened(true)}}>
    <summary>Konfirmasi katalog lokasi</summary>
    {opened&&<BindingForm endpoint={endpoint} campaign={campaign} entry={entry} open={open}/>}
  </details>
}

function BindingForm({endpoint,campaign,entry,open}:{endpoint:string;campaign:string;entry:string;open:boolean}) {
  const [value,setValue]=useState<Binding|null>(null)
  const [review,setReview]=useState<Input|null>(null)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [state,setState]=useState<'loading'|'ready'|'unavailable'|'error'|'retry'|'stale'>('loading')
  const active=useRef<AbortController|null>(null)
  const request=useRef<Input|null>(null)
  const writeInFlight=useRef(false)
  const mounted=useRef(true)

  const read=useCallback(async(message='')=>{
    active.current?.abort()
    const controller=new AbortController()
    active.current=controller
    const timeout=window.setTimeout(()=>controller.abort(),timeoutMs)
    request.current=null
    setReview(null);setValue(null);setNotice(message);setState('loading')
    try {
      const response=await fetch(endpoint,{cache:'no-store',credentials:'same-origin',signal:controller.signal})
      if(controller.signal.aborted)throw new Error()
      if([401,403,404].includes(response.status)){setState('unavailable');return}
      if(!response.ok)throw new Error()
      const parsed=runtimeCampaignCatalogBinding.safeParse(await response.json())
      if(controller.signal.aborted)throw new Error()
      if(!parsed.success||parsed.data.campaignId!==campaign||parsed.data.entryId!==entry){setState('unavailable');return}
      setValue(parsed.data);setState('ready')
    } catch {
      if(mounted.current&&active.current===controller)setState('error')
    } finally {
      window.clearTimeout(timeout)
      if(active.current===controller)active.current=null
    }
  },[endpoint,campaign,entry])

  useEffect(()=>{
    mounted.current=true
    return ()=>{mounted.current=false;active.current?.abort();active.current=null}
  },[])
  useEffect(()=>{if(open&&!request.current&&!writeInFlight.current)void read()},[open,read])

  function startReview() {
    if(!value?.current.canBind||value.recorded||request.current||writeInFlight.current)return
    const {eventId:sourceEventId,sourceVersion,catalogId}=value.current
    const next:Input={requestId:crypto.randomUUID(),sourceEventId,sourceVersion,catalogId,confirmed:true}
    request.current=next
    setReview(next)
    setNotice('')
  }

  async function confirm() {
    const pending=request.current
    if(!pending||writeInFlight.current)return
    writeInFlight.current=true
    setBusy(true)
    const controller=new AbortController()
    active.current=controller
    const timeout=window.setTimeout(()=>controller.abort(),timeoutMs)
    try {
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',
        credentials:'same-origin',signal:controller.signal,body:JSON.stringify(pending)})
      if(controller.signal.aborted)throw new Error()
      if([401,403,404].includes(response.status)){
        request.current=null;setReview(null);setValue(null);setNotice('');setState('unavailable');return
      }
      if(response.status===409){
        request.current=null;setReview(null);setValue(null);setState('stale');return
      }
      if(response.status===400||response.status===413){
        request.current=null;setReview(null);setValue(null);setState('error');return
      }
      if(!response.ok)throw new Error()
      const result:unknown=await response.json()
      if(controller.signal.aborted)throw new Error()
      if(!result||typeof result!=='object'||!('status' in result)||
        !((response.status===201&&result.status==='recorded')||(response.status===200&&result.status==='replayed')))throw new Error()
      await read('Pengaitan tersimpan.')
    } catch {
      if(mounted.current&&active.current===controller)setState('retry')
    } finally {
      window.clearTimeout(timeout)
      if(active.current===controller)active.current=null
      writeInFlight.current=false
      if(mounted.current)setBusy(false)
    }
  }

  if(state==='loading')return <DeskState kind="loading" title="Memeriksa katalog lokasi…"/>
  if(state==='unavailable')return <DeskState kind="empty" title={unavailable}/>
  if(state==='stale')return <DeskState kind="error" title="Katalog atau status rencana berubah. Muat ulang dan tinjau kembali." action="Muat ulang" onAction={()=>void read()}/>
  if(state==='error'||!value)return <DeskState kind="error" title="Katalog lokasi belum dapat dimuat." action="Muat ulang" onAction={()=>void read()}/>
  return <>
    {notice&&<p role="status">{notice}</p>}
    <p>Katalog PORA saat ini: {poraLocations[value.current.catalogId].name} · versi {value.current.sourceVersion}</p>
    {value.recorded&&<p>Tercatat saat konfirmasi: {poraLocations[value.recorded.catalogId].name} · versi {value.recorded.sourceVersion} · <time dateTime={value.recorded.confirmedAt}>{formatWib(value.recorded.confirmedAt)}</time></p>}
    <p className="desk-page-description">Katalog sintetis. Pengaitan ini bukan bukti kunjungan atau lokasi pelaksanaan.</p>
    {!review&&value.current.canBind&&<button type="button" className="native-secondary" disabled={busy} onClick={startReview}>Tinjau pengaitan</button>}
    {review&&<div>
      <p>Catat {poraLocations[review.catalogId].name} · versi {review.sourceVersion} untuk rencana ini. Catatan tidak mengikuti perubahan katalog berikutnya.</p>
      {state==='retry'&&<p role="status">Hasil belum diketahui. Coba lagi untuk memeriksa konfirmasi yang sama.</p>}
      <button type="button" className="native-secondary" disabled={busy} onClick={()=>void confirm()}>{state==='retry'?'Coba konfirmasi lagi':'Konfirmasi pengaitan'}</button>
      {state!=='retry'&&<button type="button" className="native-secondary" disabled={busy} onClick={()=>{request.current=null;setReview(null)}}>Batal</button>}
    </div>}
  </>
}
