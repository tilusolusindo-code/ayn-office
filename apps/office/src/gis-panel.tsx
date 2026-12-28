import './desk-operations.css'
import GisGeometryViewer from './gis-geometry-viewer'
import GisRegistryBrowser from './gis-registry-browser'
import { agendaPage,agendaPath,poraEventsPage,poraPath,poraRegions } from '@ayn/contracts'
import { useId,useState } from 'react'
import {catalogGisPath,catalogGisResponse} from '../../../packages/contracts/src/catalog-gis'
import type {FormEvent} from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { dateInput,shiftDay } from './agenda-period'
import { gisActiveRange,gisAgendaPoints,gisCoverage,gisDateRange } from './gis-layer-data'
import { useOfficePage } from './office-page'
import {currentGisCatalogSummary} from './gis-catalog-summary'
import PoraMap from './pora-map'
import GisBoundaryReplay from './gis-boundary-replay'
import GisScreenedAggregates from './gis-screened-aggregates'
import GisReplayHistory from './gis-replay-history'
import GisElectoralWorkspace from './gis-electoral-workspace'
import {versionedGisPath} from '../../../packages/contracts/src/versioned-gis-fixture'
import './gis-polish.css'

type Source='pora'|'agenda'
type Dates={first:string;last:string}
type Region=keyof typeof poraRegions

export default function GisPanel({ mandates }: { mandates: AccessMandate[] }) {
  const options = mandates.filter(m => ['owner', 'assistant', 'event_lead', 'division_lead', 'member'].includes(m.role))
  const [selection, setSelection] = useState('')
  const selected = options.find(m => m.id === selection) ?? options[0]
  // Never expand a scoped mandate by using a separate wider mandate in the same workspace.
  const agendaAllowed=Boolean(selected&&!selected.eventId&&!selected.divisionId&&['owner','assistant'].includes(selected.role))
  return <div className="gis-workspace gis-desk">
    {options.length > 1 && <label className="gis-scope">Mandat peta
      <select value={selected?.id ?? ''} onChange={event => setSelection(event.target.value)}>
        {options.map(m => <option key={m.id} value={m.id}>{mandateLabel(m)}</option>)}
      </select>
    </label>}
    {selected ? <GisEvents key={selected.id} mandate={selected.id} workspace={selected.workspaceId} agendaAllowed={agendaAllowed}/> :
      <p className="gis-state">Tidak ada mandat yang dapat membuka peta wilayah.</p>}
    <GisElectoralWorkspace />
    {selected&&selected.role==='owner'&&!selected.eventId&&!selected.divisionId
      ? <GisRegistryBrowser key={`registry:${selected.id}`} workspace={selected.workspaceId} mandate={selected.id}/>
      : selected&&<GisGeometryViewer key={`geometry:${selected.id}`} workspace={selected.workspaceId} mandate={selected.id}/ >}
  </div>
}

type LayerPage =
  | { source:'pora'; data:ReturnType<typeof poraEventsPage.parse> }
  | { source:'agenda'; data:ReturnType<typeof agendaPage.parse> }
const poraLayer={parse(value:unknown):LayerPage {return {source:'pora',data:poraEventsPage.parse(value)}}}
const agendaLayer={parse(value:unknown):LayerPage {return {source:'agenda',data:agendaPage.parse(value)}}}

function GisEvents({ mandate,workspace,agendaAllowed }: { mandate:string;workspace:string;agendaAllowed:boolean }) {
  const [source,setSource]=useState<Source>('pora')
  const [comparison,setComparison]=useState(false)
  const [replay,setReplay]=useState(false)
  const [aggregates,setAggregates]=useState(false)
  const [history,setHistory]=useState(false)
  const localFixtures=agendaAllowed&&/^fixture-[a-z0-9-]{1,60}$/.test(workspace)&&
    /^fixture-[a-z0-9-]{1,60}$/.test(mandate)&&['localhost','127.0.0.1','[::1]'].includes(location.hostname)
  const [dates,setDates]=useState<Dates>()
  const today=dateInput(new Date())
  return <>
    {agendaAllowed&&<div className="gis-paging"><button type="button" aria-expanded={comparison} onClick={()=>setComparison(value=>!value)}>{comparison?'Tutup perbandingan sumber':'Bandingkan PORA dan Agenda kantor'}</button></div>}
    {comparison&&agendaAllowed
      ? <GisComparison mandate={mandate} workspace={workspace} today={today}/>
      : <GisSingleSource mandate={mandate} workspace={workspace} agendaAllowed={agendaAllowed} source={source} setSource={setSource} dates={dates} setDates={setDates} today={today}/>}
    {agendaAllowed&&<div className="gis-paging"><button type="button" aria-expanded={replay} onClick={()=>setReplay(value=>!value)}>{replay?'Tutup simulasi versi batas':'Bandingkan versi batas sintetis'}</button></div>}
    {agendaAllowed&&replay&&<GisBoundaryReplay fixtureWorkspace={workspace.startsWith('fixture-')}/>}
    {localFixtures&&<div className="gis-paging"><button type="button" aria-expanded={aggregates}
      onClick={()=>setAggregates(value=>!value)}>{aggregates?'Tutup lapisan agregat sintetis':'Buka lapisan agregat sintetis'}</button></div>}
    {localFixtures&&aggregates&&<GisScreenedAggregates base={versionedGisPath(mandate,workspace)}/>}
    {localFixtures&&<div className="gis-paging"><button type="button" aria-expanded={history}
      onClick={()=>setHistory(value=>!value)}>{history?'Tutup histori penghitungan sintetis':'Buka histori penghitungan sintetis'}</button></div>}
    {localFixtures&&history&&<GisReplayHistory base={versionedGisPath(mandate,workspace)}/>}
  </>
}

function GisSingleSource({mandate,workspace,agendaAllowed,source,setSource,dates,setDates,today}:{
  mandate:string;workspace:string;agendaAllowed:boolean;source:Source;setSource:(source:Source)=>void;
  dates?:Dates;setDates:(dates?:Dates)=>void;today:string
}) {
  const [after,setAfter]=useState<string>()
  const [agendaAfter,setAgendaAfter]=useState<NonNullable<ReturnType<typeof agendaPage.parse>['next']>>()
  const chosen=dates??{first:today,last:today}
  const range=gisDateRange(chosen.first,chosen.last)
  const calendar=source==='agenda'&&agendaAllowed&&range
  const endpoint=calendar?agendaPath(workspace)+'?'+new URLSearchParams({...calendar,...(agendaAfter?{afterStart:agendaAfter.start,afterId:agendaAfter.id}:{})}):
    poraPath(mandate)+'/events'+(after?'?after='+encodeURIComponent(after):'')
  const {page,loading,error,refresh}=useOfficePage(endpoint,calendar?agendaLayer:poraLayer)
  const pora=page?.source==='pora'&&!loading?page.data:undefined
  const schedule=page?.source==='agenda'&&!loading?page.data:undefined
  const visible=gisActiveRange(pora?.entries??[],dates?.first??'',dates?.last)
  const points=calendar?gisAgendaPoints(schedule?.entries??[]):visible
  const mapped=points.filter(row=>row.locationId).length
  const controls=<>
    {agendaAllowed&&<label>Sumber kegiatan<select value={source} onChange={e=>{setSource(e.target.value==='agenda'?'agenda':'pora');setDates();setAfter(undefined);setAgendaAfter(undefined)}}>
      <option value="pora">PORA</option><option value="agenda">Agenda kantor</option>
    </select></label>}
    <GisDateFilter key={source} dates={chosen} onApply={value=>{setDates(value);setAfter(undefined);setAgendaAfter(undefined)}}
      resetDates={{first:today,last:today}}
      onReset={dates?()=>{setDates();setAfter(undefined);setAgendaAfter(undefined)}:undefined}
      resetLabel={source==='agenda'?'Pakai hari ini':'Semua tanggal'}/>
  </>
  const message=calendar?`${mapped} agenda kantor aktif berlokasi di halaman ini.${schedule?.next?' Masih ada halaman lain; jumlah ini bukan total.':''}`
    :`${mapped} dari ${visible.length} kegiatan PORA pada halaman ini memiliki lokasi katalog.`
  return <>
    <PoraMap events={points} native agenda={Boolean(calendar)} linkedOnly={Boolean(calendar||dates)} layerControls={controls}
      layerStatus={<GisStatus loading={loading} error={error} refresh={refresh} text={(calendar||dates?describeDates(chosen)+' · ':'')+message}/>}/>
    {!calendar&&!loading&&!error&&(pora?.next||after)&&<div className="gis-paging">
      {after&&<button type="button" onClick={()=>setAfter(undefined)}>Kembali ke awal</button>}
      {pora?.next&&<button type="button" onClick={()=>setAfter(pora.next??undefined)}>Kegiatan berikutnya</button>}
    </div>}
    {calendar&&!loading&&!error&&(schedule?.next||agendaAfter)&&<div className="gis-paging">
      {agendaAfter&&<button type="button" onClick={()=>setAgendaAfter(undefined)}>Kembali ke awal agenda</button>}
      {schedule?.next&&<button type="button" onClick={()=>setAgendaAfter(schedule.next??undefined)}>Agenda berikutnya</button>}
    </div>}
  </>
}

/** Mounted only after scope guard and an explicit comparison action. */
function GisComparison({mandate,workspace,today}:{mandate:string;workspace:string;today:string}) {
  const [dates,setDates]=useState<Dates>({first:today,last:today})
  const [region,setRegion]=useState<Region|''>('')
  const [poraAfter,setPoraAfter]=useState<string>()
  const [agendaAfter,setAgendaAfter]=useState<NonNullable<ReturnType<typeof agendaPage.parse>['next']>>()
  const range=gisDateRange(dates.first,dates.last)!
  const pora=useOfficePage(poraPath(mandate)+'/events'+(poraAfter?'?after='+encodeURIComponent(poraAfter):''),poraEventsPage)
  const agenda=useOfficePage(agendaPath(workspace)+'?'+new URLSearchParams({
    ...range,...(agendaAfter?{afterStart:agendaAfter.start,afterId:agendaAfter.id}:{})
  }),agendaPage)
  const ready=Boolean(!pora.loading&&!agenda.loading&&!pora.error&&!agenda.error&&pora.page&&agenda.page)
  const activities=ready?gisActiveRange(pora.page!.entries,dates.first,dates.last):[]
  const slots=ready?gisAgendaPoints(agenda.page!.entries):[]
  const catalogPeriod={from:dates.first,toExclusive:shiftDay(dates.last,1)}
  const catalog=useOfficePage(catalogGisPath(workspace,mandate)+'?'+new URLSearchParams(catalogPeriod),catalogGisResponse)
  // Even a parseable response cannot widen the selected workspace or WIB dates.
  const currentCatalog=currentGisCatalogSummary(catalog.loading||catalog.error?undefined:catalog.page,workspace,catalogPeriod)
  const coverage=currentCatalog??gisCoverage(activities,slots)
  const events=[
    ...activities.map(event=>({...event,id:'pora:'+event.id,sourceLabel:'PORA'})),
    ...slots.map(event=>({...event,id:'agenda:'+event.id,sourceLabel:'Agenda kantor'})),
  ]
  const dateControl=<GisDateFilter dates={dates}
    onApply={value=>{setDates(value);setPoraAfter(undefined);setAgendaAfter(undefined)}}/>
  const loading=pora.loading||agenda.loading
  const error=pora.error||agenda.error
  return <section aria-label="Perbandingan cakupan kegiatan">
    <p className="gis-map-status">{currentCatalog
      ? 'Ringkasan katalog menghitung PORA dan Agenda kantor yang mulai pada rentang WIB. Lokasi di luar katalog tidak dihitung. Penanda peta tetap dari halaman yang dimuat; ini bukan batas resmi atau rasio cakupan.'
      : 'Katalog sintetis lokal; bukan batas wilayah resmi. Perbandingan per halaman, bukan total atau rasio cakupan workspace.'}</p>
    <PoraMap events={events} native agenda linkedOnly layerControls={dateControl} onRegionChange={setRegion}
      layerStatus={<GisStatus loading={loading} error={error} refresh={()=>{if(pora.error)pora.refresh();if(agenda.error)agenda.refresh()}}
        text={describeDates(dates)+' · Halaman PORA dan Agenda kantor yang dimuat.'}/>}/>
    {(currentCatalog||ready)&&<table className="gis-coverage">
      <caption>{currentCatalog?'Ringkasan katalog per wilayah sintetis':'Cakupan per wilayah sintetis'} · {describeDates(dates)}</caption>
      <thead><tr><th scope="col">Wilayah</th><th scope="col">PORA</th><th scope="col">Agenda</th><th scope="col">{currentCatalog?'Titik katalog':'Titik unik'}</th></tr></thead>
      <tbody>{(region?[region]:['north','south'] as const).map(region=><tr key={region}>
        <th scope="row">{poraRegions[region].name.replace(' (sintetis)','')}</th>
        <td>{coverage[region].pora}</td><td>{coverage[region].agenda}</td><td>{coverage[region].points}</td>
      </tr>)}</tbody>
    </table>}
    {ready&&<div className="gis-paging">
      {poraAfter&&<button type="button" onClick={()=>setPoraAfter(undefined)}>PORA halaman awal</button>}
      {pora.page?.next&&<button type="button" onClick={()=>setPoraAfter(pora.page?.next??undefined)}>PORA halaman berikutnya</button>}
      {agendaAfter&&<button type="button" onClick={()=>setAgendaAfter(undefined)}>Agenda halaman awal</button>}
      {agenda.page?.next&&<button type="button" onClick={()=>setAgendaAfter(agenda.page?.next??undefined)}>Agenda halaman berikutnya</button>}
    </div>}
  </section>
}

function describeDates({first,last}:Dates) {
  return (first===last?first:first+'–'+last)+' WIB'
}

function GisDateFilter({dates,onApply,onReset,resetLabel,resetDates=dates}:{
  dates:Dates;onApply:(dates:Dates)=>void;onReset?:()=>void;resetLabel?:string;resetDates?:Dates
}) {
  const [invalid,setInvalid]=useState(false)
  const [draft,setDraft]=useState(dates)
  const issue=useId()
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(!gisDateRange(draft.first,draft.last)) {
      setInvalid(true)
      return
    }
    setInvalid(false)
    onApply(draft)
  }
  return <form onSubmit={submit} className="gis-date-filter">
    <label>Tanggal mulai (WIB)<input type="date" value={draft.first} required onChange={event=>{setDraft({...draft,first:event.target.value});setInvalid(false)}} aria-invalid={invalid||undefined} aria-describedby={invalid?issue:undefined}/></label>
    <label>Tanggal akhir (WIB)<input type="date" value={draft.last} required onChange={event=>{setDraft({...draft,last:event.target.value});setInvalid(false)}} aria-invalid={invalid||undefined} aria-describedby={invalid?issue:undefined}/></label>
    {invalid&&<p id={issue} role="alert">Rentang harus berurutan dan paling lama 32 hari, termasuk tanggal akhir.</p>}
    <div className="gis-paging">
      <button type="submit">Terapkan rentang</button>
      {onReset&&<button type="button" onClick={()=>{setInvalid(false);setDraft(resetDates);onReset()}}>{resetLabel}</button>}
    </div>
  </form>
}

function GisStatus({loading,error,refresh,text}:{loading:boolean;error:string;refresh:()=>void;text:string}) {
  if(loading)return <p className="gis-map-status" role="status">Memuat lokasi kegiatan untuk mandat ini…</p>
  if(error)return <div className="gis-state" role="alert"><p>{error}</p><button type="button" onClick={refresh}>Coba lagi</button></div>
  return <p className="gis-map-status">{text}</p>
}
