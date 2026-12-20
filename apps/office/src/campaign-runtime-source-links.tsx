import {
  runtimeCampaignSourceAttach,runtimeCampaignSourceDecision,runtimeCampaignSourceLinks,
} from '../../../packages/contracts/src/campaign-runtime-source-links'
import { runtimeCampaignId,runtimeCampaignWorkspace } from '../../../packages/contracts/src/campaign-runtime'
import { delegationId } from '../../../packages/contracts/src/delegation'
import { useEffect,useRef,useState } from 'react'
import type { FormEvent } from 'react'
import { DeskState } from './desk-system'
import { useOfficePage } from './office-page'

type Props={workspaceId:string;mandateId:string;campaignId:string;entryId:string;canAttach:boolean}
type Attachment=ReturnType<typeof runtimeCampaignSourceAttach.parse>
const kinds={agenda:'Agenda kantor',task:'Tugas'}
const unavailable='Tautan sumber belum tersedia untuk pilihan ini.'
const denied=(status:number|undefined)=>status===401||status===403||status===404

export function CampaignRuntimeSourceLinks(props:Props) {
  if(!runtimeCampaignWorkspace.safeParse(props.workspaceId).success||!delegationId.safeParse(props.mandateId).success||
    !runtimeCampaignId.safeParse(props.campaignId).success||!runtimeCampaignId.safeParse(props.entryId).success)return null
  const id=props.campaignId.toLowerCase(),entry=props.entryId.toLowerCase()
  return <SourceLinksScope key={[props.workspaceId,props.mandateId,id,entry].map(encodeURIComponent).join('/')}
    {...props} campaignId={id} entryId={entry}/>
}

export default CampaignRuntimeSourceLinks

function SourceLinksScope({workspaceId,mandateId,campaignId,entryId,canAttach}:Props) {
  const [open,setOpen]=useState(false)
  const [reload,setReload]=useState(0)
  const [hide,setHide]=useState(false)
  const [message,setMessage]=useState<{text:string;error:boolean}>()
  const [pending,setPending]=useState<{input:Attachment;phase:'confirm'|'saving'|'retry'}>()
  const request=useRef<AbortController|null>(null)
  const decision=useRef<HTMLButtonElement>(null)
  const endpoint='/api/v1/workspaces/'+encodeURIComponent(workspaceId)+'/mandates/'+encodeURIComponent(mandateId)+
    '/campaigns/'+encodeURIComponent(campaignId)+'/register/'+encodeURIComponent(entryId)+'/links'

  useEffect(()=>()=>{request.current?.abort();request.current=null},[])
  useEffect(()=>{
    if(open&&(pending?.phase==='confirm'||pending?.phase==='retry'))decision.current?.focus()
  },[open,pending])

  function begin(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(!canAttach||pending||request.current)return
    const form=new FormData(event.currentTarget)
    const parsed=runtimeCampaignSourceAttach.safeParse({
      kind:form.get('kind'),sourceId:String(form.get('sourceId')??'').trim().toLowerCase(),requestId:crypto.randomUUID(),
    })
    if(!parsed.success){setMessage({text:'Masukkan UUID sumber yang valid.',error:true});return}
    setMessage(undefined)
    setPending({input:parsed.data,phase:'confirm'})
  }

  async function commit() {
    if(!open||!canAttach||!pending||pending.phase==='saving'||request.current)return
    const abort=new AbortController()
    const {input}=pending
    request.current=abort
    const active=()=>request.current===abort
    const timer=window.setTimeout(()=>abort.abort(),12_000)
    setMessage(undefined)
    setPending({input,phase:'saving'})
    try{
      const response=await fetch(endpoint,{
        method:'POST',credentials:'same-origin',cache:'no-store',signal:abort.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify(input),
      })
      if(!active())return
      if(!response.ok){
        if(response.status===408||response.status===429||response.status>=500)throw new Error('Unknown linkage result')
        setPending(undefined)
        if(denied(response.status)){
          setHide(true)
          setMessage(undefined)
        }else{
          setMessage({text:response.status===409?'Jenis sumber tersebut sudah ditautkan atau permintaannya bertentangan.':
            'Periksa jenis dan UUID sumber.',error:true})
          if(response.status===409)setReload(current=>current+1)
        }
        return
      }
      const result:unknown=await response.json()
      if(!active())return
      const status=runtimeCampaignSourceDecision.parse((result as {status?:unknown}|null)?.status)
      if(status!=='recorded'&&status!=='replayed')throw new Error('Unknown linkage result')
      setPending(undefined)
      setMessage({text:status==='replayed'?'Permintaan ini sudah tercatat.':'Tautan sumber tercatat.',error:false})
      setReload(current=>current+1)
    }catch{
      if(active()){
        setPending({input,phase:'retry'})
        setMessage({text:'Hasil belum dapat dipastikan. Coba lagi dengan permintaan yang sama.',error:true})
      }
    }finally{
      window.clearTimeout(timer)
      if(active())request.current=null
    }
  }

  return <details onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Tautan sumber</summary>
    {open&&<>
      {hide?<DeskState kind="empty" title={unavailable} action="Periksa lagi"
        onAction={()=>{setHide(false);setReload(current=>current+1)}}/>
        :<SourcePointers key={reload} endpoint={endpoint} campaignId={campaignId} entryId={entryId}
          canAttach={canAttach&&!pending} onBegin={begin}/>}
      {message&&(message.error?<DeskState kind="error" title={message.text}/>:<p role="status">{message.text}</p>)}
      {pending&&canAttach&&<aside aria-label="Konfirmasi tautan sumber">
        <p>Tautkan {kinds[pending.input.kind]} <code style={{overflowWrap:'anywhere'}}>{pending.input.sourceId}</code>?</p>
        {pending.phase==='saving'?<DeskState kind="loading" title="Menyimpan tautan…"/>:
          <button ref={decision} className="native-secondary" type="button" onClick={()=>void commit()}>
            {pending.phase==='retry'?'Coba lagi dengan permintaan yang sama':'Konfirmasi tautan'}
          </button>}
        {pending.phase==='confirm'&&<button className="native-secondary" type="button" onClick={()=>setPending(undefined)}>Batal</button>}
        {pending.phase==='retry'&&<button className="native-secondary" type="button" onClick={()=>{
          setPending(undefined);setMessage(undefined);setReload(current=>current+1)
        }}>Periksa tautan tanpa mengulang</button>}
      </aside>}
    </>}
  </details>
}

function SourcePointers({endpoint,campaignId,entryId,canAttach,onBegin}:{
  endpoint:string;campaignId:string;entryId:string;canAttach:boolean;onBegin:(event:FormEvent<HTMLFormElement>)=>void
}) {
  const result=useOfficePage(endpoint,runtimeCampaignSourceLinks)
  if(result.loading)return <DeskState kind="loading" title="Memeriksa tautan sumber…"/>
  if(denied(result.status))return <DeskState kind="empty" title={unavailable}/>
  if(!result.page)return <DeskState kind="error" title="Tautan sumber belum dapat dimuat." action="Muat ulang" onAction={result.refresh}/>
  const page=result.page
  if(page.campaignId!==campaignId||page.entryId!==entryId)return <DeskState kind="empty" title={unavailable}/>
  return <>
    {page.links.length===0?<DeskState kind="empty" title="Tidak ada tautan sumber yang dapat ditampilkan."/>:
      <ul className="desk-worklist" aria-label="Daftar tautan sumber">
        {page.links.map(link=><li key={link.kind}>
          <p>{kinds[link.kind]} · <code style={{overflowWrap:'anywhere'}}>{link.id}</code></p>
        </li>)}
      </ul>}
    {canAttach&&<form aria-label="Tautkan sumber yang sudah ada" onSubmit={onBegin}>
      <div className="agenda-fields">
        <label>Jenis sumber<select name="kind"><option value="agenda">Agenda kantor</option><option value="task">Tugas</option></select></label>
        <label>UUID sumber yang sudah ada<input name="sourceId" maxLength={36} required/></label>
      </div>
      <button className="native-secondary" type="submit">Tinjau tautan</button>
    </form>}
  </>
}
