import {annualPoraCoveragePath,annualPoraCoverageResponse} from '@ayn/contracts'
import {useState} from 'react'
import {dateInput} from './agenda-period'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'

const currency=new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})
const coverageText={
  period_open:'Periode masih berjalan.',
  no_eligible_events:'Tidak ada kegiatan selesai pada periode ini.',
  all_lpj_final:'Semua kegiatan dalam cakupan memiliki LPJ final.',
  lpj_incomplete:'Sebagian kegiatan belum memiliki LPJ final terverifikasi.',
} as const
const statusText={
  event_not_ended_at_cutoff:'Kegiatan belum berakhir',draft:'Draf LPJ',missing:'Belum ada LPJ',
  not_final_at_cutoff:'LPJ belum final saat diperiksa',invalid_finalization:'Waktu finalisasi perlu diperiksa',final:'LPJ final',
} as const
const fields={approvedBudget:'RAB disetujui',acceptedIncome:'Pemasukan diterima',acceptedExpense:'Pengeluaran diterima',reconciledExpense:'Pengeluaran direkonsiliasi'} as const

export function AnnualPoraCoverage({workspaceId,mandateId}:{workspaceId:string;mandateId:string}) {
  const [open,setOpen]=useState(false)
  return <DeskSection title="Cakupan LPJ tahunan PORA" kicker="PORA · WIB"
    action={<button type="button" className="native-secondary" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>{open?'Tutup cakupan LPJ':'Lihat cakupan LPJ'}</button>}>
    <p className="desk-page-description">Menurut tahun mulai kegiatan selesai. Bukan saldo kas tahunan atau rekonstruksi histori.</p>
    {open&&<Coverage workspaceId={workspaceId} mandateId={mandateId}/>}
  </DeskSection>
}

function Coverage({workspaceId,mandateId}:{workspaceId:string;mandateId:string}) {
  const current=Math.max(2000,Math.min(2098,Number(dateInput(new Date()).slice(0,4))))
  const [year,setYear]=useState(current)
  const [draft,setDraft]=useState(String(current))
  const result=useOfficePage(annualPoraCoveragePath(workspaceId,mandateId,year),annualPoraCoverageResponse)
  const page=result.loading?undefined:result.page
  return <>
    <form className="agenda-actions" onSubmit={event=>{
      event.preventDefault()
      const candidate=Number(draft)
      if(Number.isInteger(candidate)&&candidate>=2000&&candidate<=current) {
        if(candidate===year)result.refresh()
        else setYear(candidate)
      }
    }}>
      <label>Tahun LPJ PORA<input name="year" type="number" min="2000" max={current} step="1" required value={draft} onChange={event=>setDraft(event.target.value)}/></label>
      <button type="submit" className="native-secondary">Tampilkan cakupan</button>
    </form>
    {result.loading?<DeskState kind="loading" title="Memuat cakupan LPJ…"/>:
      !page?<DeskState kind="error" title="Cakupan LPJ belum tersedia" detail={result.error} action="Coba lagi" onAction={result.refresh}/>:
      <>
        <p role="status" className="desk-page-description">{coverageText[page.coverage]}</p>
        <dl className="desk-cash-ledger">
          <div><dt>Kegiatan selesai</dt><dd>{page.counts.completedEvents}</dd></div>
          <div><dt>LPJ final</dt><dd>{page.counts.finalLpj}</dd></div>
          <div><dt>Belum terverifikasi</dt><dd>{page.counts.unverifiedLpj}</dd></div>
        </dl>
        {page.events.length>0&&<ul className="desk-worklist executive-actions">{page.events.map(event=>{
          const finance=event.finance
          return <li key={event.eventId}><details>
            <summary>{event.eventName} · {statusText[event.lpj]}</summary>
            <p className="desk-page-description">Program: {event.programId}{event.reportVersion!==null?' · LPJ versi '+event.reportVersion:''}</p>
            {finance&&(finance.state==='matches_current_book'||finance.state==='differs_from_current_book')?
              <><p className="desk-page-description">{finance.state==='matches_current_book'?'LPJ final cocok dengan buku kini.':'LPJ final berbeda dari buku kini.'}</p>
                <dl className="desk-cash-ledger">{Object.entries(fields).map(([id,label])=>{
                  const field=id as keyof typeof fields
                  return <div key={id}><dt>{label}</dt><dd>{currency.format(BigInt(finance.frozen[field]))} · LPJ</dd>
                    <dd>{currency.format(BigInt(finance.observed[field]))} · Buku kini</dd></div>
                })}</dl></>:finance?<p className="desk-page-description">Bukti keuangan LPJ belum terverifikasi.</p>:null}
          </details></li>
        })}</ul>}
        {page.annualCash&&<p className="desk-page-description">Kas tahunan tidak ditampilkan sampai bukti transfer terverifikasi.</p>}
      </>}
  </>
}
