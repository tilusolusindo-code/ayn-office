import {agendaAnalyticsPath,agendaAnalyticsResponse} from '@ayn/contracts'
import type {AgendaAnalyticsQuery,AgendaAnalyticsResponse} from '@ayn/contracts'
import {useState} from 'react'
import {dateInput} from './agenda-period'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'

type Cadence=AgendaAnalyticsQuery['cadence']
const cadences={month:'Bulanan',quarter:'Kuartalan',year:'Tahunan'} satisfies Record<Cadence,string>
const periodsPerYear={month:12,quarter:4,year:1} satisfies Record<Cadence,number>
const months=new Intl.DateTimeFormat('id-ID',{month:'long',timeZone:'Asia/Jakarta'})
const shortMonths=new Intl.DateTimeFormat('id-ID',{month:'short',timeZone:'Asia/Jakarta'})
const numbers=new Intl.NumberFormat('id-ID')
const years=Array.from({length:100},(_,index)=>2099-index)

export function ExecutiveAgendaAnalytics({workspaceId}:{workspaceId:string}) {
  const [year,setYear]=useState(()=>Math.min(2099,Math.max(2000,Number(dateInput(new Date()).slice(0,4)))))
  const [cadence,setCadence]=useState<Cadence>('month')
  return <DeskSection title="Analitik agenda kantor">
    <p className="desk-page-description">Agenda kantor aktif menurut tanggal mulai. Data saat dimuat.</p>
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

function useAgendaAnalytics(workspaceId:string,year:number,cadence:Cadence) {
  const query=new URLSearchParams({year:String(year),cadence})
  return useOfficePage(agendaAnalyticsPath(workspaceId)+'?'+query,agendaAnalyticsResponse)
}

function matchesPeriod(page:AgendaAnalyticsResponse|undefined,year:number,cadence:Cadence):page is AgendaAnalyticsResponse {
  const expected=periodsPerYear[cadence]
  const boundary=(index:number)=>new Date(Date.UTC(year,index*12/expected,1)).toISOString().slice(0,10)
  return page!==undefined&&page.year===year&&page.cadence===cadence&&page.periods.length===expected&&
    page.periods.every((period,index)=>period.from===boundary(index)&&period.toExclusive===boundary(index+1))
}

function AgendaAnalyticsResult({workspaceId,year,cadence}:AgendaAnalyticsQuery&{workspaceId:string}) {
  const {page,loading,error,status,refresh}=useAgendaAnalytics(workspaceId,year,cadence)
  if (loading) return <DeskState kind="loading" title="Memuat analitik agenda…"/>
  if (status===401) return <DeskState kind="error" title="Sesi berakhir" detail={error}/>
  if (status===403) return <DeskState kind="error" title="Akses analitik ditolak" detail={error}/>
  if (status===404) return <DeskState kind="error" title="Analitik belum tersedia untuk mandat ini"
    detail="Gunakan ringkasan Agenda resmi di atas dengan cakupan halaman yang tertera."/>
  if (!matchesPeriod(page,year,cadence)) {
    return <DeskState kind="error" title="Analitik agenda gagal dimuat"
      detail={error||'Respons tidak sesuai periode yang dipilih.'} action="Coba lagi" onAction={refresh}/>
  }
  const total=page.periods.reduce((sum,period)=>sum+period.count,0)
  if (total===0) {
    return <DeskState kind="empty" title={'Tidak ada agenda kantor aktif pada '+year+' (WIB).'}/>
  }
  return <>
    <p role="status" className="desk-page-description">{cadences[cadence]} · {year} WIB{cadence!=='year'?' · '+numbers.format(total)+' agenda':''}</p>
    {cadence==='year'
      ? <AnnualKpis workspaceId={workspaceId} year={year} total={total} refresh={refresh}/>
      : <AgendaChart periods={page.periods} monthly={cadence==='month'}/>}
  </>
}

type Periods=AgendaAnalyticsResponse['periods']
const monthDate=(from:string)=>new Date(from+'T00:00:00Z')

function AgendaChart({periods,monthly}:{periods:Periods;monthly:boolean}) {
  const peak=Math.max(...periods.map(period=>period.count))
  return <figure className="executive-analytics-chart">
    <figcaption className="sr-only">{monthly?'Agenda per bulan':'Agenda per kuartal'}. Angka menunjukkan jumlah agenda.</figcaption>
    <dl className="executive-analytics-bars" data-monthly={monthly}>
      {periods.map((period,index)=>{
        const label=monthly?months.format(monthDate(period.from)):'Kuartal '+(index+1)
        const shortLabel=monthly?shortMonths.format(monthDate(period.from)):'K'+(index+1)
        const height=period.count/peak*100
        return <div key={period.from}>
          <dt><span className="sr-only">{label}</span><span aria-hidden="true">{shortLabel}</span></dt>
          <dd>
            <span>{numbers.format(period.count)}</span>
            <svg aria-hidden="true" viewBox="0 0 24 100" preserveAspectRatio="none">
              <rect width="24" height={height} y={100-height}/>
            </svg>
          </dd>
        </div>
      })}
    </dl>
  </figure>
}

function AnnualKpis({workspaceId,year,total,refresh}:{workspaceId:string;year:number;total:number;refresh:()=>void}) {
  const {page,loading,status}=useAgendaAnalytics(workspaceId,year,'month')
  const counts=matchesPeriod(page,year,'month')?page.periods:[]
  // Separate reads can observe updates between requests. Keep the annual total authoritative.
  const reconciles=!loading&&counts.length>0&&counts.reduce((sum,period)=>sum+period.count,0)===total
  const peak=reconciles?Math.max(...counts.map(period=>period.count)):0
  const peakMonths=counts.filter(period=>period.count===peak).map(period=>months.format(monthDate(period.from)))
  return <>
    <dl className="desk-cash-ledger executive-analytics-kpis">
      <div><dt>Total agenda setahun</dt><dd>{numbers.format(total)}</dd></div>
      {reconciles&&<>
        <div><dt>Bulan beragenda</dt><dd>{counts.filter(period=>period.count>0).length} dari 12</dd></div>
        <div><dt>Tertinggi per bulan</dt><dd>{numbers.format(peak)}{' '}<small>{peakMonths.join(', ')}</small></dd></div>
      </>}
    </dl>
    {loading&&<p role="status" className="desk-page-description">Memuat rincian bulanan…</p>}
    {!loading&&!reconciles&&<>
      <p role="status" className="desk-page-description">
        {status===401?'Sesi berakhir sebelum rincian bulanan dimuat.'
          :counts.length>0?'Rincian bulanan berbeda dari total tahunan.'
            :'Rincian bulanan belum tersedia.'}
      </p>
      {status!==401&&<button type="button" className="native-secondary" onClick={refresh}>Muat ulang analitik</button>}
    </>}
  </>
}
