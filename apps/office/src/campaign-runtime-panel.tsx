import {CampaignRuntimeSupersession} from './campaign-runtime-supersession'
import {CampaignRuntimeSourceLinks} from './campaign-runtime-source-links'
import {CampaignReconciliationPanel} from './campaign-reconciliation-panel'
import {CampaignRuntimeCatalogBinding} from './campaign-runtime-catalog-binding'
import {CampaignRuntimePoraContext} from './campaign-runtime-pora-context'
import {
  runtimeCampaignCommand,runtimeCampaignCreate,runtimeCampaignCreateDecision,runtimeCampaignDecision,
  runtimeCampaignId,runtimeCampaignRegisterPage,runtimeCampaignRegisterQuery,
} from '../../../packages/contracts/src/campaign-runtime'
import {useEffect,useRef,useState} from 'react'
import type {FormEvent} from 'react'
import type {AccessMandate} from './access-labels'
import {mandateLabel} from './access-labels'
import {agendaInstant,agendaPeriod,dateInput} from './agenda-period'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'
import {formatWib} from './wib-display'

type Filter=ReturnType<typeof runtimeCampaignRegisterQuery.parse>
type CampaignPage=ReturnType<typeof runtimeCampaignRegisterPage.parse>
type Entry=CampaignPage['entries'][number]
type CampaignInput=ReturnType<typeof runtimeCampaignCreate.parse>
type Command=ReturnType<typeof runtimeCampaignCommand.parse>
type Search={campaignId:string;filter:Filter;revision:number}
type Action=({kind:'campaign';body:CampaignInput}|{kind:'command';body:Command}) & {url:string;summary:string}
const kinds={activity:'Kegiatan',visit:'Kunjungan'}
const statuses={planned:'Direncanakan',completed:'Selesai',cancelled:'Dibatalkan'}
const evidences={activity_confirmed:'Kegiatan dikonfirmasi',minutes_verified:'Notulen diverifikasi'}
const value=(form:FormData,key:string)=>String(form.get(key)??'').trim()
const stamp=(text:string)=>{
  const date=agendaInstant(text)
  return Number.isFinite(date.getTime())?date.toISOString():undefined
}
const prefix=(m:AccessMandate)=>'/api/v1/workspaces/'+encodeURIComponent(m.workspaceId)+'/mandates/'+encodeURIComponent(m.id)+'/campaigns'

export function CampaignRuntimePanel({mandate,enabled,supportsPlanSupersession=false,supportsLocationBinding=false}:{
  mandate:AccessMandate;enabled:boolean;supportsPlanSupersession?:boolean;supportsLocationBinding?:boolean;
}) {
  const allowed=mandate.divisionId===null&&((mandate.eventId===null&&(mandate.role==='owner'||mandate.role==='assistant'))||
    (mandate.eventId!==null&&mandate.role==='event_lead'))
  if(!enabled||!allowed)return null
  return <RuntimeCampaignScope key={mandate.workspaceId+'/'+mandate.id} mandate={mandate} supportsPlanSupersession={supportsPlanSupersession}
    supportsLocationBinding={supportsLocationBinding&&mandate.role==='owner'}/>
}

export default CampaignRuntimePanel

function RuntimeCampaignScope({mandate,supportsPlanSupersession,supportsLocationBinding}:{
  mandate:AccessMandate;supportsPlanSupersession:boolean;supportsLocationBinding:boolean
}) {
  const [campaignId,setCampaignId]=useState('')
  const [search,setSearch]=useState<Search>()
  const [message,setMessage]=useState<{text:string;error:boolean}>()
  const [pending,setPending]=useState<{action:Action;phase:'confirm'|'saving'|'retry'}>()
  const controller=useRef<AbortController|null>(null)
  const confirmation=useRef<HTMLButtonElement>(null)
  const root=prefix(mandate)
  const initial=agendaPeriod(dateInput(new Date()),'month')

  useEffect(()=>()=>{controller.current?.abort();controller.current=null},[])
  useEffect(()=>{
    if(pending?.phase==='confirm'||pending?.phase==='retry')confirmation.current?.focus()
  },[pending])

  function fail(text:string) {setMessage({text,error:true})}
  function stage(action:Action) {
    if(pending||controller.current)return
    setMessage(undefined)
    setPending({action,phase:'confirm'})
  }
  function load(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(pending)return
    const form=new FormData(event.currentTarget)
    const id=runtimeCampaignId.safeParse(value(form,'campaignId'))
    const filter=runtimeCampaignRegisterQuery.safeParse({
      from:value(form,'from'),toExclusive:value(form,'toExclusive'),
      kind:value(form,'kind')||undefined,status:value(form,'status')||undefined,
    })
    if(!id.success||!filter.success){
      fail(!id.success?'Masukkan UUID kampanye yang valid.':'Pilih rentang WIB 1–92 hari; tanggal akhir tidak termasuk.')
      setSearch(undefined)
      return
    }
    setMessage(undefined)
    setSearch(current=>({campaignId:id.data.toLowerCase(),filter:filter.data,revision:(current?.revision??0)+1}))
  }
  function registerCampaign(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(pending||mandate.role!=='owner')return
    const form=new FormData(event.currentTarget)
    const parsed=runtimeCampaignCreate.safeParse({
      id:crypto.randomUUID(),eventId:value(form,'eventId'),name:value(form,'name'),
    })
    if(!parsed.success){fail('Isi nama kampanye dan ID event yang sah.');return}
    stage({kind:'campaign',url:root,body:parsed.data,summary:'Daftarkan “'+parsed.data.name+'” pada event '+parsed.data.eventId+'? UUID '+parsed.data.id})
  }
  function validateCommand(campaign:string,value:unknown,summary:string) {
    const parsed=runtimeCampaignCommand.safeParse(value)
    if(!parsed.success){fail('Periksa tanggal dan waktu WIB serta kolom yang wajib diisi.');return}
    stage({kind:'command',url:root+'/'+encodeURIComponent(campaign)+'/commands',body:parsed.data,summary})
  }

  async function submitAction() {
    if(!pending||pending.phase==='saving'||controller.current)return
    const {action}=pending
    const abort=new AbortController()
    controller.current=abort
    const timer=window.setTimeout(()=>abort.abort(),12_000)
    const isCurrent=()=>controller.current===abort
    setMessage(undefined)
    setPending({action,phase:'saving'})
    try{
      const response=await fetch(action.url,{
        method:'POST',credentials:'same-origin',cache:'no-store',signal:abort.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify(action.body),
      })
      if(!isCurrent())return
      if(!response.ok){
        if(response.status===408||response.status===429||response.status>=500)throw new Error('Ambiguous write')
        setPending(undefined)
        if(response.status===401||response.status===403||response.status===404)setSearch(undefined)
        fail(response.status===401?'Sesi berakhir. Masuk kembali sebelum melanjutkan.'
          :response.status===403||response.status===404?'Kampanye atau tindakan tidak tersedia untuk mandat ini.'
          :response.status===409?'Data berubah atau permintaan bertentangan. Register dimuat ulang; periksa hasilnya.'
          :'Permintaan tidak valid. Periksa pilihan dan waktu WIB.')
        if(response.status===409)setSearch(current=>current?{...current,revision:current.revision+1}:undefined)
        return
      }
      const payload:unknown=await response.json()
      if(!isCurrent())return
      const status=action.kind==='campaign'
        ?runtimeCampaignCreateDecision.parse((payload as {status?:unknown}|null)?.status)
        :runtimeCampaignDecision.parse(payload).status
      if(status!=='recorded'&&status!=='replayed')throw new Error('Unexpected write result')
      setPending(undefined)
      setMessage({text:status==='replayed'?'Permintaan ini sudah tersimpan. Tidak ada pencatatan ganda.':'Perubahan tersimpan.',error:false})
      if(action.kind==='campaign'){
        setCampaignId(action.body.id)
        setSearch(undefined)
      }else{
        setSearch(current=>current?{...current,revision:current.revision+1}:undefined)
      }
    }catch{
      if(isCurrent()){
        setPending({action,phase:'retry'})
        fail('Hasil penyimpanan belum dapat dipastikan. Coba lagi dengan permintaan yang sama.')
      }
    }finally{
      window.clearTimeout(timer)
      if(isCurrent())controller.current=null
    }
  }

  return <DeskSection title="Register kegiatan dan kunjungan" kicker="Operasional · Waktu Indonesia Barat">
    <p className="desk-page-description">{mandateLabel(mandate)}</p>
    {mandate.role==='owner'&&<details>
      <summary>Daftarkan kampanye</summary>
      <form aria-label="Daftarkan kampanye" onSubmit={registerCampaign}>
        <div className="agenda-fields">
          <label>Nama kampanye<input name="name" maxLength={160} required disabled={!!pending}/></label>
          <label>ID event yang sudah ada<input name="eventId" maxLength={128} required disabled={!!pending}/></label>
        </div>
        <button type="submit" className="native-secondary" disabled={!!pending}>Tinjau pendaftaran</button>
      </form>
    </details>}
    <form aria-label="Filter register kampanye" onSubmit={load}>
      <div className="agenda-fields">
        <label>UUID kampanye<input name="campaignId" value={campaignId} maxLength={36} required disabled={!!pending}
          onChange={event=>{setCampaignId(event.target.value);setSearch(undefined);setMessage(undefined)}}/></label>
        <label>Mulai (WIB)<input type="date" name="from" defaultValue={initial.first} required disabled={!!pending}/></label>
        <label>Sebelum tanggal (WIB)<input type="date" name="toExclusive" defaultValue={initial.next} required disabled={!!pending}/></label>
        <label>Jenis<select name="kind" disabled={!!pending}><option value="">Semua jenis</option>
          {Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Status<select name="status" disabled={!!pending}><option value="">Semua status</option>
          {Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>
      <button className="native-secondary" type="submit" disabled={!!pending}>Muat register</button>
    </form>
    {message&&(message.error?<DeskState kind="error" title={message.text}/>:<p role="status">{message.text}</p>)}
    {pending&&<aside aria-label="Konfirmasi perubahan register">
      <p>{pending.action.summary}</p>
      {pending.phase==='saving'?<DeskState kind="loading" title="Menyimpan perubahan…"/>:
        <button ref={confirmation} type="button" className="native-secondary" onClick={()=>void submitAction()}>
          {pending.phase==='retry'?'Coba lagi dengan permintaan yang sama':'Konfirmasi dan simpan'}
        </button>}
      {pending.phase==='confirm'&&<button type="button" className="native-secondary" onClick={()=>setPending(undefined)}>Kembali tanpa menyimpan</button>}
      {pending.phase==='retry'&&<button type="button" className="native-secondary" onClick={()=>{
        setPending(undefined)
        if(pending.action.kind==='campaign'){
          setCampaignId(pending.action.body.id)
          setSearch(undefined)
        }else setSearch(current=>current?{...current,revision:current.revision+1}:undefined)
        fail('Periksa register sebelum membuat tindakan baru.')
      }}>Periksa register tanpa mengulang</button>}
    </aside>}
    {search&&<RuntimeCampaignEntries key={search.revision} scope={search} mandate={mandate} root={root}
      disabled={!!pending} stageCommand={validateCommand} supportsPlanSupersession={supportsPlanSupersession}
      supportsLocationBinding={supportsLocationBinding}/>}
  </DeskSection>
}

function RuntimeCampaignEntries({scope,mandate,root,disabled,stageCommand,supportsPlanSupersession,supportsLocationBinding}:{
  scope:Search;mandate:AccessMandate;root:string;disabled:boolean;supportsPlanSupersession:boolean;supportsLocationBinding:boolean
  stageCommand:(campaignId:string,input:unknown,summary:string)=>void
}) {
  const [cursors,setCursors]=useState<NonNullable<CampaignPage['next']>[]>([])
  const cursor=cursors.at(-1)
  const {campaignId,filter}=scope
  const params=new URLSearchParams({from:filter.from,toExclusive:filter.toExclusive})
  if(filter.kind)params.set('kind',filter.kind)
  if(filter.status)params.set('status',filter.status)
  if(cursor){params.set('afterAt',cursor.afterAt);params.set('afterId',cursor.afterId)}
  const result=useOfficePage(root+'/'+encodeURIComponent(campaignId)+'/register?'+params,runtimeCampaignRegisterPage)

  function plan(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(disabled)return
    const form=new FormData(event.currentTarget)
    const title=value(form,'title')
    stageCommand(campaignId,{action:'create',entryId:crypto.randomUUID(),requestId:crypto.randomUUID(),expectedVersion:0,
      title,kind:value(form,'kind'),startsAt:stamp(value(form,'startsAt')),endsAt:stamp(value(form,'endsAt'))},'Simpan rencana “'+title+'”?')
  }
  function complete(event:FormEvent<HTMLFormElement>,entry:Entry) {
    event.preventDefault()
    if(disabled)return
    const form=new FormData(event.currentTarget)
    stageCommand(campaignId,{action:'complete',entryId:entry.id,requestId:crypto.randomUUID(),expectedVersion:entry.version,
      occurredAt:stamp(value(form,'occurredAt')),evidenceCode:value(form,'evidenceCode')||null},'Catat realisasi “'+entry.title+'”?')
  }
  if(result.loading)return <DeskState kind="loading" title="Memuat register kampanye…"/>
  if(!result.page)return <DeskState kind="error" title={result.error||'Register tidak dapat dimuat.'} action="Muat ulang" onAction={result.refresh}/>
  const {id,eventId,name,entries,next}=result.page
  if(id!==campaignId||(mandate.eventId!==null&&eventId!==mandate.eventId))
    return <DeskState kind="error" title="Register respons tidak cocok dengan pilihan"/>
  return <>
    <p role="status" className="desk-page-description">{name} · {filter.from} hingga sebelum {filter.toExclusive} WIB · Halaman {cursors.length+1}</p>
    {!disabled&&<CampaignReconciliationPanel workspaceId={mandate.workspaceId} mandateId={mandate.id}
      campaignId={campaignId} from={filter.from} toExclusive={filter.toExclusive} kind={filter.kind}/>}
    <CampaignRuntimePoraContext workspaceId={mandate.workspaceId} mandateId={mandate.id}
      campaignId={campaignId} eventId={eventId} enabled={!disabled}/>
    <details>
      <summary>Tambah rencana</summary>
      <form aria-label="Tambah rencana" onSubmit={plan}>
        <div className="agenda-fields">
          <label>Judul rencana<input name="title" maxLength={160} required disabled={disabled}/></label>
          <label>Jenis rencana<select name="kind" disabled={disabled}>
            {Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>Waktu mulai (WIB)<input name="startsAt" type="datetime-local" required disabled={disabled}/></label>
          <label>Waktu selesai (WIB)<input name="endsAt" type="datetime-local" required disabled={disabled}/></label>
        </div>
        <button type="submit" className="native-secondary" disabled={disabled}>Tinjau rencana</button>
      </form>
    </details>
    {entries.length===0?<DeskState kind="empty" title="Tidak ada entri yang cocok pada halaman ini"/>:
      <ul className="desk-worklist">
        {entries.map(entry=><li key={entry.id}>
          <h3>{entry.title}</h3><p>{kinds[entry.kind]} · {statuses[entry.status]}</p>
          <p className="desk-page-description">Rencana {formatWib(entry.startsAt)} – {formatWib(entry.endsAt)}</p>
          {entry.actual&&<p className="desk-page-description">Realisasi {formatWib(entry.actual.occurredAt)}
            {entry.actual.evidenceCode?' · '+evidences[entry.actual.evidenceCode]:''}</p>}
          {!disabled&&<>
            <CampaignRuntimeSourceLinks workspaceId={mandate.workspaceId} mandateId={mandate.id} campaignId={campaignId}
              entryId={entry.id} canAttach={mandate.role==='owner'}/>
            <CampaignReconciliationPanel workspaceId={mandate.workspaceId} mandateId={mandate.id} campaignId={campaignId}
              from={filter.from} toExclusive={filter.toExclusive} kind={filter.kind} entryId={entry.id}/>
          </>}
          {!disabled&&supportsLocationBinding&&<CampaignRuntimeCatalogBinding workspaceId={mandate.workspaceId}
            mandateId={mandate.id} campaignId={campaignId} entryId={entry.id} enabled/>}
          {!disabled&&supportsPlanSupersession&&<CampaignRuntimeSupersession workspaceId={mandate.workspaceId} mandateId={mandate.id}
            campaignId={campaignId} entry={entry} canEdit={entry.status==='planned'} onSaved={result.refresh}/>}
          {entry.status==='planned'&&<details>
            <summary>Kelola rencana</summary>
            <form aria-label={'Realisasi '+entry.title} onSubmit={event=>complete(event,entry)}>
              <div className="agenda-fields">
                <label>Waktu realisasi (WIB)<input name="occurredAt" type="datetime-local" required disabled={disabled}/></label>
                <label>Bukti nonpersonal<select name="evidenceCode" disabled={disabled}><option value="">Tidak dicantumkan</option>
                  {Object.entries(evidences).map(([code,label])=><option key={code} value={code}>{label}</option>)}
                </select></label>
              </div>
              <button className="native-secondary" type="submit" disabled={disabled}>Tinjau realisasi</button>
            </form>
            <button className="native-secondary" type="button" disabled={disabled}
              onClick={()=>stageCommand(campaignId,{action:'cancel',entryId:entry.id,requestId:crypto.randomUUID(),expectedVersion:entry.version},
                'Batalkan rencana “'+entry.title+'”?')}>Tinjau pembatalan</button>
          </details>}
        </li>)}
      </ul>}
    {cursor&&<button type="button" className="native-secondary" disabled={disabled} onClick={()=>setCursors(current=>current.slice(0,-1))}>Halaman sebelumnya</button>}
    {next&&<button type="button" className="native-secondary" disabled={disabled} onClick={()=>setCursors(current=>[...current,next])}>Halaman berikutnya</button>}
  </>
}
