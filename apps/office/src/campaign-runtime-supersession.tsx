import {
  runtimeCampaignId,runtimeCampaignRegisterEntry,runtimeCampaignWorkspace,
} from '../../../packages/contracts/src/campaign-runtime'
import {
  runtimeCampaignSuccessor,runtimeCampaignSupersede,runtimeCampaignSupersessionDecision,
} from '../../../packages/contracts/src/campaign-runtime-supersession'
import { delegationId } from '../../../packages/contracts/src/delegation'
import { useEffect,useRef,useState } from 'react'
import type { FormEvent } from 'react'
import { agendaInstant,dateTimeInput } from './agenda-period'
import { DeskState } from './desk-system'
import { useOfficePage } from './office-page'

type Entry=ReturnType<typeof runtimeCampaignRegisterEntry.parse>
type Edit=ReturnType<typeof runtimeCampaignSupersede.parse>
type Props={workspaceId:string;mandateId:string;campaignId:string;entry:Entry;canEdit:boolean;onSaved?:()=>void}
const reasons={schedule_changed:'Perubahan jadwal',scope_changed:'Perubahan cakupan',correction:'Koreksi'}
const neutral='Riwayat penggantian belum tersedia untuk pilihan ini.'
const denied=(status:number|undefined)=>status===401||status===403||status===404
const text=(form:FormData,key:string)=>String(form.get(key)??'').trim()
const instant=(value:string)=>{
  const date=agendaInstant(value)
  return Number.isFinite(date.getTime())?date.toISOString():undefined
}

export function CampaignRuntimeSupersession(props:Props) {
  if(!runtimeCampaignWorkspace.safeParse(props.workspaceId).success||!delegationId.safeParse(props.mandateId).success||
    !runtimeCampaignId.safeParse(props.campaignId).success||!runtimeCampaignId.safeParse(props.entry.id).success)return null
  const key=[props.workspaceId,props.mandateId,props.campaignId,props.entry.id,String(props.entry.version)].map(encodeURIComponent).join('/')
  return <SupersessionScope key={key} {...props}/>
}

export default CampaignRuntimeSupersession

function SupersessionScope({workspaceId,mandateId,campaignId,entry,canEdit,onSaved}:Props) {
  const [open,setOpen]=useState(false)
  const [refresh,setRefresh]=useState(0)
  const [blocked,setBlocked]=useState(false)
  const [committed,setCommitted]=useState(false)
  const [feedback,setFeedback]=useState<{text:string;error:boolean}>()
  const [pending,setPending]=useState<{command:Edit;phase:'confirm'|'saving'|'retry'}>()
  const request=useRef<AbortController|null>(null)
  const decision=useRef<HTMLButtonElement>(null)
  const root='/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/mandates/'+encodeURIComponent(mandateId)+
    '/campaigns/'+encodeURIComponent(campaignId)+'/register/'+encodeURIComponent(entry.id)
  const editAllowed=canEdit&&entry.status==='planned'&&entry.version===1&&!committed

  useEffect(()=>()=>{request.current?.abort();request.current=null},[])
  useEffect(()=>{
    if(open&&(pending?.phase==='confirm'||pending?.phase==='retry'))decision.current?.focus()
  },[open,pending])

  function stage(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(!editAllowed||pending||request.current)return
    const form=new FormData(event.currentTarget)
    const parsed=runtimeCampaignSupersede.safeParse({
      successorId:crypto.randomUUID(),requestId:crypto.randomUUID(),expectedVersion:1,reasonCode:text(form,'reasonCode'),
      kind:text(form,'kind'),title:text(form,'title'),
      startsAt:instant(text(form,'startsAt')),endsAt:instant(text(form,'endsAt')),
    })
    if(!parsed.success){setFeedback({text:'Periksa alasan, judul, dan rentang waktu WIB.',error:true});return}
    setFeedback(undefined)
    setPending({command:parsed.data,phase:'confirm'})
  }

  async function write() {
    if(!open||!editAllowed||!pending||pending.phase==='saving'||request.current)return
    const {command}=pending
    const controller=new AbortController()
    request.current=controller
    const active=()=>request.current===controller
    const timer=window.setTimeout(()=>controller.abort(),12_000)
    setFeedback(undefined)
    setPending({command,phase:'saving'})
    try{
      const response=await fetch(root+'/supersede',{
        method:'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify(command),
      })
      if(!active())return
      if(!response.ok){
        if(response.status===408||response.status===429||response.status>=500)throw new Error('Unknown supersession outcome')
        setPending(undefined)
        if(denied(response.status)){setBlocked(true);return}
        setFeedback({text:response.status===409?'Rencana telah berubah atau permintaan bertentangan. Periksa register.':
          'Periksa kembali rencana pengganti.',error:true})
        if(response.status===409)setRefresh(value=>value+1)
        return
      }
      const body:unknown=await response.json()
      if(!active())return
      const status=runtimeCampaignSupersessionDecision.parse((body as {status?:unknown}|null)?.status)
      if(status!=='recorded'&&status!=='replayed')throw new Error('Unknown supersession outcome')
      setPending(undefined)
      setCommitted(true)
      setFeedback({text:status==='replayed'?'Rencana pengganti ini sudah tercatat.':'Rencana pengganti tersimpan.',error:false})
      setRefresh(value=>value+1)
    }catch{
      if(active()){
        setPending({command,phase:'retry'})
        setFeedback({text:'Hasil belum dapat dipastikan. Coba lagi dengan permintaan yang sama.',error:true})
      }
      return
    }finally{
      window.clearTimeout(timer)
      if(active())request.current=null
    }
    onSaved?.()
  }

  return <details onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{editAllowed?'Ganti rencana':'Riwayat penggantian'}</summary>
    {open&&<>
      {blocked?<DeskState kind="empty" title={neutral} action="Periksa lagi" onAction={()=>{
        setBlocked(false);setRefresh(value=>value+1)
      }}/>:<Successor key={refresh} endpoint={root+'/successor'} entry={entry} canEdit={editAllowed&&!pending} onStage={stage}/>}
      {feedback&&(feedback.error?<DeskState kind="error" title={feedback.text}/>:<p role="status">{feedback.text}</p>)}
      {pending&&editAllowed&&<aside aria-label="Konfirmasi penggantian rencana">
        <p>Ganti dengan “{pending.command.title}”? Rencana lama tetap tersimpan sebagai riwayat. Tautan sumber tidak disalin.</p>
        {pending.phase==='saving'?<DeskState kind="loading" title="Menyimpan rencana pengganti…"/>:
          <button ref={decision} className="native-secondary" type="button" onClick={()=>void write()}>
            {pending.phase==='retry'?'Coba lagi dengan permintaan yang sama':'Konfirmasi penggantian'}
          </button>}
        {pending.phase==='confirm'&&<button className="native-secondary" type="button" onClick={()=>setPending(undefined)}>Batal</button>}
        {pending.phase==='retry'&&<button className="native-secondary" type="button" onClick={()=>{
          setPending(undefined);setFeedback(undefined);setRefresh(value=>value+1)
        }}>Periksa riwayat tanpa mengulang</button>}
      </aside>}
    </>}
  </details>
}

function Successor({endpoint,entry,canEdit,onStage}:{
  endpoint:string;entry:Entry;canEdit:boolean;onStage:(event:FormEvent<HTMLFormElement>)=>void
}) {
  const result=useOfficePage(endpoint,runtimeCampaignSuccessor)
  if(result.loading)return <DeskState kind="loading" title="Memeriksa riwayat penggantian…"/>
  if(denied(result.status))return <DeskState kind="empty" title={neutral}/>
  if(!result.page)return <DeskState kind="error" title="Riwayat belum dapat dimuat." action="Muat ulang" onAction={result.refresh}/>
  if(result.page.originalEntryId!==entry.id.toLowerCase())return <DeskState kind="empty" title={neutral}/>
  const successor=result.page.successor
  if(successor)return <p className="desk-page-description">
    Rencana pengganti <code style={{overflowWrap:'anywhere'}}>{successor.id}</code> · {reasons[successor.reasonCode]}
  </p>
  if(!canEdit)return <p className="desk-page-description">Belum ada rencana pengganti.</p>
  return <form aria-label="Rencana pengganti" onSubmit={onStage}>
    <div className="agenda-fields">
      <label>Alasan penggantian<select name="reasonCode" required defaultValue="">
        <option value="" disabled>Pilih alasan</option>
        {Object.entries(reasons).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>Jenis rencana<select name="kind" defaultValue={entry.kind}>
        <option value="activity">Kegiatan</option><option value="visit">Kunjungan</option>
      </select></label>
      <label>Judul rencana baru<input name="title" defaultValue={entry.title} required maxLength={160}/></label>
      <label>Waktu mulai baru (WIB)<input type="datetime-local" name="startsAt" defaultValue={dateTimeInput(entry.startsAt)} required/></label>
      <label>Waktu selesai baru (WIB)<input type="datetime-local" name="endsAt" defaultValue={dateTimeInput(entry.endsAt)} required/></label>
    </div>
    <button className="native-secondary" type="submit">Tinjau rencana pengganti</button>
  </form>
}
