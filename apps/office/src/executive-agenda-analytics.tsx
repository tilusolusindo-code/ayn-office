import {agendaAnalyticsPath,agendaAnalyticsResponse} from '@ayn/contracts'
import type {AgendaAnalyticsQuery} from '@ayn/contracts'
import {useState} from 'react'
import {dateInput} from './agenda-period'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'

type Cadence=AgendaAnalyticsQuery['cadence']
const cadences={month:'Bulanan',quarter:'Kuartalan',year:'Tahunan'} satisfies Record<Cadence,string>
const periodsPerYear={month:12,quarter:4,year:1} satisfies Record<Cadence,number>
const months=new Intl.DateTimeFormat('id-ID',{month:'long',timeZone:'Asia/Jakarta'})
const numbers=new Intl.NumberFormat('id-ID')
const years=Array.from({length:100},(_,index)=>2099-index)

export function ExecutiveAgendaAnalytics({workspaceId}:{workspaceId:string}) {
  const [year,setYear]=useState(()=>Math.min(2099,Math.max(2000,Number(dateInput(new Date()).slice(0,4)))))
  const [cadence,setCadence]=useState<Cadence>('month')
  return <DeskSection title="Analitik agenda kantor" kicker="Periode · WIB">
    <p className="desk-page-description">Menghitung agenda kantor yang masih aktif dan dimulai pada periode terkait. Angka mengikuti data saat dimuat.</p>
    <div className="executive-analytics-filters">
      <label>Tahun analitik<select value={year} onChange={event=>setYear(Number(event.target.value))}>
        {years.map(option=><option key={option}>{option}</option>)}
      </select></label>
      <label>Periode analitik<select value={cadence} onChange={event=>{
        const value=event.target.value
        if (value==='month'||value==='quarter'||value==='year') setCadence(value)
      }}>
        {Object.entries(cadences).map(([value,label])=><option value={value} key={value}>{label}</option>)}
      </select></label>
    </div>
    <AgendaAnalyticsResult key={year+'-'+cadence} workspaceId={workspaceId} year={year} cadence={cadence}/>
  </DeskSection>
}

function AgendaAnalyticsResult({workspaceId,year,cadence}:AgendaAnalyticsQuery&{workspaceId:string}) {
  const query=new URLSearchParams({year:String(year),cadence})
  const {page,loading,error,status,refresh}=useOfficePage(agendaAnalyticsPath(workspaceId)+'?'+query,agendaAnalyticsResponse)
  if (loading) return <DeskState kind="loading" title="Memuat analitik agenda…"/>
  if (status===401) return <DeskState kind="error" title="Sesi berakhir" detail={error}/>
  if (status===403) return <DeskState kind="error" title="Akses analitik ditolak" detail={error}/>
  if (status===404) return <DeskState kind="error" title="Analitik belum tersedia untuk mandat ini"
    detail="Gunakan ringkasan Agenda resmi di atas dengan cakupan halaman yang tertera."/>
  const expected=periodsPerYear[cadence]
  function boundary(index:number) {
    return new Date(Date.UTC(year,index*12/expected,1)).toISOString().slice(0,10)
  }
  if (!page||page.year!==year||page.cadence!==cadence||page.periods.length!==expected||
      page.periods.some((period,index)=>period.from!==boundary(index)||period.toExclusive!==boundary(index+1))) {
    return <DeskState kind="error" title="Analitik agenda gagal dimuat"
      detail={error||'Respons tidak sesuai periode yang dipilih.'} action="Coba lagi" onAction={refresh}/>
  }
  if (page.periods.every(period=>period.count===0)) {
    return <DeskState kind="empty" title={'Tidak ada agenda kantor aktif pada '+year+' (WIB).'}/>
  }
  return <>
    <p role="status" className="desk-page-description">{cadences[cadence]} · {year} WIB · Seluruh agenda yang memenuhi kriteria</p>
    <dl className="executive-analytics-periods">
      {page.periods.map((period,index)=><div key={period.from}>
        <dt>{cadence==='month'?months.format(new Date(period.from+'T00:00:00Z')):cadence==='quarter'?'Kuartal '+(index+1):year}</dt>
        <dd>{numbers.format(period.count)}</dd>
      </div>)}
    </dl>
  </>
}
