import {poraEventsPage,poraPath} from '@ayn/contracts'
import {useState} from 'react'
import {mandateLabel} from './access-labels'
import type {AccessMandate} from './access-labels'
import {useOfficePage} from './office-page'
import PoraMap from './pora-map'

export default function GisPanel({mandates}:{mandates:AccessMandate[]}) {
  const options=mandates.filter(m=>['owner','assistant','event_lead','division_lead','member'].includes(m.role))
  const [selected,setSelected]=useState(options[0]?.id??'')
  return <>
    {options.length>1&&<label className="gis-scope">Mandat peta<select value={selected} onChange={event=>setSelected(event.target.value)}>
      {options.map(m=><option key={m.id} value={m.id}>{mandateLabel(m)}</option>)}
    </select></label>}
    {selected&&<GisEvents key={selected} mandate={selected}/>}
  </>
}

function GisEvents({mandate}:{mandate:string}) {
  const [after,setAfter]=useState<string>()
  const {page,loading,error,refresh}=useOfficePage(poraPath(mandate)+'/events'+(after?'?after='+encodeURIComponent(after):''),poraEventsPage)
  if (loading) return <p className="agenda-caption" role="status">Memuat lokasi kegiatan…</p>
  if (error||!page) return <p role="alert">Lokasi belum dapat dimuat. <button type="button" onClick={refresh}>Coba lagi</button></p>
  return <>
    <PoraMap events={page.entries}/>
    {page.next&&<button type="button" onClick={()=>{setAfter(page.next??undefined);refresh()}}>Kegiatan berikutnya</button>}
    {after&&<button type="button" onClick={()=>{setAfter(undefined);refresh()}}>Kembali ke awal</button>}
  </>
}
