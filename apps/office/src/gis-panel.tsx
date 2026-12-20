import './desk-operations.css'
import { agendaPage,agendaPath,poraEventsPage,poraPath } from '@ayn/contracts'
import { useState } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { dateInput } from './agenda-period'
import { gisActiveRange,gisAgendaPoints,gisDayRange } from './gis-layer-data'
import { useOfficePage } from './office-page'
import PoraMap from './pora-map'
import './gis-polish.css'

type Source='pora'|'agenda'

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
  </div>
}

type LayerPage =
  | { source:'pora'; data:ReturnType<typeof poraEventsPage.parse> }
  | { source:'agenda'; data:ReturnType<typeof agendaPage.parse> }
const poraLayer={parse(value:unknown):LayerPage {return {source:'pora',data:poraEventsPage.parse(value)}}}
const agendaLayer={parse(value:unknown):LayerPage {return {source:'agenda',data:agendaPage.parse(value)}}}

function GisEvents({ mandate,workspace,agendaAllowed }: { mandate:string;workspace:string;agendaAllowed:boolean }) {
  const [source,setSource]=useState<Source>('pora')
  const [date,setDate]=useState('')
  const [after,setAfter]=useState<string>()
  const [agendaAfter,setAgendaAfter]=useState<NonNullable<ReturnType<typeof agendaPage.parse>['next']>>()
  const today=dateInput(new Date())
  const chosen=source==='agenda'?date||today:date
  const range=gisDayRange(chosen)
  const calendar=source==='agenda'&&agendaAllowed&&range
  const endpoint=calendar?agendaPath(workspace)+'?'+new URLSearchParams({...calendar,...(agendaAfter?{afterStart:agendaAfter.start,afterId:agendaAfter.id}:{})}):
    poraPath(mandate)+'/events'+(after?'?after='+encodeURIComponent(after):'')
  const {page,loading,error,refresh}=useOfficePage(endpoint,calendar?agendaLayer:poraLayer)
  const pora=page?.source==='pora'&&!loading?page.data:undefined
  const schedule=page?.source==='agenda'&&!loading?page.data:undefined
  const visible=gisActiveRange(pora?.entries??[],date)
  const points=calendar?gisAgendaPoints(schedule?.entries??[]):visible
  const mapped=points.filter(row=>row.locationId).length
  const controls=<>
    {agendaAllowed&&<label>Sumber kegiatan<select value={source} onChange={e=>{setSource(e.target.value==='agenda'?'agenda':'pora');setDate('');setAfter(undefined);setAgendaAfter(undefined)}}>
      <option value="pora">PORA</option><option value="agenda">Agenda kantor</option>
    </select></label>}
    <label>Tanggal kegiatan (WIB)<input type="date" value={chosen} onChange={e=>{
      setDate(gisDayRange(e.target.value)?e.target.value:'');setAfter(undefined);setAgendaAfter(undefined)
    }}/></label>
    {date&&<button type="button" onClick={()=>{setDate('');setAfter(undefined);setAgendaAfter(undefined)}}>{source==='agenda'?'Pakai hari ini':'Semua tanggal'}</button>}
  </>
  const message=calendar?`${mapped} agenda kantor aktif berlokasi di halaman ini.${schedule?.next?' Masih ada halaman lain; jumlah ini bukan total.':''}`
    :`${mapped} dari ${visible.length} kegiatan PORA pada halaman ini memiliki lokasi katalog.`
  return <>
    <PoraMap events={points} native agenda={Boolean(calendar)} linkedOnly={Boolean(date)} layerControls={controls}
      layerStatus={<GisStatus loading={loading} error={error} refresh={refresh} text={message}/>}/>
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

function GisStatus({loading,error,refresh,text}:{loading:boolean;error:string;refresh:()=>void;text:string}) {
  if(loading)return <p className="gis-map-status" role="status">Memuat lokasi kegiatan untuk mandat ini…</p>
  if(error)return <div className="gis-state" role="alert"><p>{error}</p><button type="button" onClick={refresh}>Coba lagi</button></div>
  return <p className="gis-map-status">{text}</p>
}
