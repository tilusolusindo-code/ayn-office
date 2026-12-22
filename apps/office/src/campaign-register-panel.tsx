import {campaignEffectiveMandate,campaignEffectiveMandatePath,campaignRegisterPage,campaignRegisterPath,campaignRegisterQuery} from '../../../packages/contracts/src/campaign-register'
import type {CampaignRegisterPage,CampaignRegisterQuery} from '../../../packages/contracts/src/campaign-register'
import {useState} from 'react'
import type {FormEvent} from 'react'
import {mandateLabel} from './access-labels'
import type {AccessMandate} from './access-labels'
import {agendaPeriod,dateInput} from './agenda-period'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'
import {campaignMandates,V3ReadError} from './v3-fixture-ui'
import {formatWib} from './wib-display'

const kinds={activity:'Kegiatan',visit:'Kunjungan'}
const statuses={planned:'Direncanakan',completed:'Selesai',cancelled:'Dibatalkan'}

export default function CampaignRegisterPanel({mandates}:{mandates:readonly AccessMandate[]}) {
  const options=campaignMandates(mandates)
  const [selection,setSelection]=useState('')
  const selected=options.find(m=>m.id===selection)??options[0]
  if(!selected) return null
  return <>
    {options.length>1&&<label>Mandat register <select value={selected.id} onChange={event=>setSelection(event.target.value)}>
      {options.map(mandate=><option value={mandate.id} key={mandate.id}>{mandateLabel(mandate)}</option>)}
    </select></label>}
    <CampaignScope key={selected.id} selected={selected}/>
  </>
}

function CampaignScope({selected}:{selected:AccessMandate}) {
  const [scope,setScope]=useState<{id:string;query:CampaignRegisterQuery;attempt:number}>()
  const [error,setError]=useState('')
  const initial=agendaPeriod(dateInput(new Date()),'month')
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form=new FormData(event.currentTarget)
    const id=campaignRegisterPage.shape.campaignId.safeParse(String(form.get('campaign')??'').trim())
    const query=campaignRegisterQuery.safeParse({
      from:form.get('from'),toExclusive:form.get('toExclusive'),
      kind:form.get('kind')||undefined,status:form.get('status')||undefined,
    })
    if(!id.success||!query.success) {
      setError(!id.success?'Masukkan ID kampanye sintetis yang valid.':'Pilih rentang WIB 1–92 hari dengan tanggal akhir eksklusif.')
      setScope(undefined)
      return
    }
    setError('')
    setScope(previous=>({id:id.data,query:query.data,attempt:(previous?.attempt??0)+1}))
  }
  return <DeskSection title="Register kegiatan dan kunjungan" kicker="Data sintetis · Baca saja">
    <form onSubmit={submit}>
      <div className="agenda-fields">
        <label>ID kampanye sintetis<input name="campaign" required maxLength={68}/></label>
        <label>Mulai (WIB)<input type="date" name="from" defaultValue={initial.first} required/></label>
        <label>Sebelum tanggal (WIB)<input type="date" name="toExclusive" defaultValue={initial.next} required/></label>
        <label>Jenis<select name="kind"><option value="">Semua jenis</option>
          {Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Status<select name="status"><option value="">Semua status</option>
          {Object.entries(statuses).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>
      <button className="native-secondary" type="submit">Muat register</button>
    </form>
    {error&&<DeskState kind="error" title={error}/>}
    {scope&&<CampaignAccess key={scope.attempt} selected={selected} campaign={scope.id} query={scope.query}/>}
  </DeskSection>
}

function CampaignAccess({selected,campaign,query}:{selected:AccessMandate;campaign:string;query:CampaignRegisterQuery}) {
  const access=useOfficePage(campaignEffectiveMandatePath(selected.id,campaign),campaignEffectiveMandate)
  if(access.loading) return <DeskState kind="loading" title="Memeriksa mandat register…"/>
  if(!access.page) return <V3ReadError status={access.status} error={access.error} retry={access.refresh}/>
  const match=access.page.mandateId===selected.id&&access.page.workspaceId===selected.workspaceId&&
    access.page.campaignId===campaign&&access.page.role===selected.role&&access.page.eventId===selected.eventId&&access.page.divisionId===selected.divisionId
  if(!match) return <DeskState kind="error" title="Mandat respons tidak cocok dengan pilihan"/>
  return <>
    <p className="desk-page-description">{mandateLabel(selected)} · Akses baca hingga {formatWib(access.page.expiresAt)}</p>
    <CampaignEntries mandateId={selected.id} campaign={campaign} query={query}/>
  </>
}

function CampaignEntries({mandateId,campaign,query}:{mandateId:string;campaign:string;query:CampaignRegisterQuery}) {
  const [cursors,setCursors]=useState<NonNullable<CampaignRegisterPage['next']>[]>([])
  const cursor=cursors.at(-1)
  const params=new URLSearchParams({from:query.from,toExclusive:query.toExclusive})
  if(query.kind) params.set('kind',query.kind)
  if(query.status) params.set('status',query.status)
  if(cursor) {params.set('afterAt',cursor.afterAt);params.set('afterId',cursor.afterId)}
  const result=useOfficePage(campaignRegisterPath(mandateId,campaign)+'?'+params,campaignRegisterPage)
  if(result.loading) return <DeskState kind="loading" title="Memuat register kampanye…"/>
  if(!result.page) return <V3ReadError status={result.status} error={result.error} retry={result.refresh}/>
  if(result.page.campaignId!==campaign) return <DeskState kind="error" title="Register respons tidak cocok dengan pilihan"/>
  const {entries,next}=result.page
  return <>
    <p role="status" className="desk-page-description">{campaign} · Rencana {query.from} hingga sebelum {query.toExclusive} WIB · Halaman {cursors.length+1}{query.kind?' · '+kinds[query.kind]:''}{query.status?' · '+statuses[query.status]:''}</p>
    {entries.length===0?<DeskState kind="empty" title="Tidak ada entri yang cocok pada halaman ini"/>:
      <ul className="desk-worklist">
        {entries.map(entry=><li key={entry.id}>
          <h3>{entry.title}</h3>
          <p>{kinds[entry.kind]} · {statuses[entry.status]}</p>
          <p className="desk-page-description">Rencana {formatWib(entry.planned.startsAt)} – {formatWib(entry.planned.endsAt)}</p>
          {entry.actual&&<p className="desk-page-description">Realisasi {formatWib(entry.actual.occurredAt)}{entry.actual.nonPersonalEvidenceRef?' · Bukti '+entry.actual.nonPersonalEvidenceRef:''}</p>}
        </li>)}
      </ul>}
    {cursor&&<button type="button" className="native-secondary" onClick={()=>setCursors(current=>current.slice(0,-1))}>Halaman sebelumnya</button>}
    {next&&<button type="button" className="native-secondary" onClick={()=>setCursors(current=>[...current,next])}>Halaman berikutnya</button>}
  </>
}
