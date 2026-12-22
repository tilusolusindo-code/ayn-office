import {annualPoraBookPath,annualPoraBookResponse} from '../../../packages/contracts/src/annual-pora-book-comparison'
import type {AnnualOfficeObservedCount,AnnualPoraActivityCount,AnnualPoraCoverageCursor} from '@ayn/contracts'
import {useState} from 'react'
import {dateInput} from './agenda-period'
import {DeskSection,DeskState} from './desk-system'
import {useOfficePage} from './office-page'

const currency=new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0})
const monthName=new Intl.DateTimeFormat('id-ID',{month:'short',timeZone:'Asia/Jakarta'})
const months=Array.from({length:12},(_,i)=>monthName.format(new Date(Date.UTC(2026,i,1))))
const quarters=['Kuartal 1','Kuartal 2','Kuartal 3','Kuartal 4']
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
    {open&&<Coverage key={JSON.stringify([workspaceId,mandateId])} workspaceId={workspaceId} mandateId={mandateId}/>}
  </DeskSection>
}

function Coverage({workspaceId,mandateId}:{workspaceId:string;mandateId:string}) {
  const current=Math.max(2000,Math.min(2098,Number(dateInput(new Date()).slice(0,4))))
  const [year,setYear]=useState(current)
  const [draft,setDraft]=useState(String(current))
  const [history,setHistory]=useState<(AnnualPoraCoverageCursor|undefined)[]>([undefined])
  const [observe,setObserve]=useState(false)
  const [compareBook,setCompareBook]=useState(false)
  const index=history.length-1
  const result=useOfficePage(annualPoraBookPath(workspaceId,mandateId,year,history[index],observe?'observed':true,compareBook),annualPoraBookResponse)
  const page=result.loading?undefined:result.page
  return <>
    <form className="agenda-actions" onSubmit={event=>{
      event.preventDefault()
      const candidate=Number(draft)
      if(Number.isInteger(candidate)&&candidate>=2000&&candidate<=current) {
        if(candidate===year&&index===0)result.refresh()
        else {setYear(candidate);setHistory([undefined])}
      }
    }}>
      <label>Tahun LPJ PORA<input name="year" type="number" min="2000" max={current} step="1" required value={draft} onChange={event=>setDraft(event.target.value)}/></label>
      <button type="submit" className="native-secondary">Tampilkan cakupan</button>
    </form>
    <button type="button" className="native-secondary" aria-expanded={observe}
      onClick={()=>setObserve(value=>!value)}>{observe?'Sembunyikan dasar angka':'Lihat dasar angka dan perubahan'}</button>
    {index>0&&<button type="button" className="native-secondary" onClick={()=>setHistory([undefined])}>Ke awal daftar</button>}
    {result.loading?<DeskState kind="loading" title="Memuat cakupan LPJ…"/>:
      !page?<DeskState kind="error" title="Cakupan LPJ belum tersedia" detail={result.error} action="Coba lagi" onAction={result.refresh}/>:
      <>
        <h3>Cakupan LPJ PORA {page.year} (WIB)</h3>
        <p role="status" className="desk-page-description">{coverageText[page.coverage]}</p>
        <dl className="desk-cash-ledger">
          <div><dt>Kegiatan selesai</dt><dd>{page.counts.completedEvents}</dd></div>
          <div><dt>LPJ final</dt><dd>{page.counts.finalLpj}</dd></div>
          <div><dt>Belum terverifikasi</dt><dd>{page.counts.unverifiedLpj}</dd></div>
        </dl>
        {page.periodCounts&&<>
          <PeriodTable rows={page.periodCounts.quarterly} observation={page.observation?.quarterly} labels={quarters} label="Per kuartal (WIB)"/>
          <PeriodTable rows={page.periodCounts.monthly} observation={page.observation?.monthly} labels={months} label="Per bulan (WIB)"/>
        </>}
        {page.observation&&<details open>
          <summary>Dasar angka dan perubahan · {page.year} (WIB)</summary>
          <p className="desk-page-description">Diperiksa <time dateTime={page.observation.checkedAt}>{
            new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jakarta'})
              .format(new Date(page.observation.checkedAt))}</time> WIB · {page.observation.period==='open'?'periode masih berjalan':'periode sudah ditutup'}.</p>
          <p className="desk-page-description">Agenda kantor aktif dan kegiatan PORA selesai dihitung menurut waktu mulai WIB. Keduanya terpisah; angka berasal dari data kini, bukan keadaan historis saat tahun ditutup.</p>
          <p className="desk-page-description">Agenda kantor: {page.observation.annual.officeAgenda} · ditambahkan setelah tutup tahun: {page.observation.annual.agendaAddedAfterYearClose} · disunting setelah tutup tahun: {page.observation.annual.agendaEditedAfterYearClose} · waktu pencatatan belum dapat dipastikan: {page.observation.annual.agendaTimingUnknown}. LPJ terverifikasi yang final setelah tutup tahun: {page.observation.annual.lpjFinalizedAfterYearClose}.</p>
          <p className="desk-page-description">Perubahan hanya memengaruhi tampilan kini. Arsip final yang tersegel tidak dihitung ulang.</p>
        </details>}
        {page.financeEvidence&&<div>
          <button type="button" className="native-secondary" aria-expanded={compareBook} onClick={()=>setCompareBook(v=>!v)}>
            {compareBook?'Sembunyikan perbandingan buku':'Bandingkan LPJ dengan buku kini'}
          </button>
          {page.bookComparison&&<p className="desk-page-description">
            {page.bookComparison.compared} LPJ dibandingkan di seluruh tahun · {page.bookComparison.matching} cocok · {page.bookComparison.differing} berbeda · {page.bookComparison.withoutExactSnapshot} belum bisa dibandingkan.
            Angka ini bukan total kas atau verifikasi bukti transfer.
          </p>}
          <p className="desk-page-description">Bukti keuangan LPJ se-tahun: {page.financeEvidence.exactSnapshots} cocok dengan versi final · {page.financeEvidence.missingSnapshots} belum tersedia · {page.financeEvidence.mismatchedSnapshots} tidak cocok.</p>
          {page.financeEvidence.frozenApprovedBudgetIdr===null?
            <p className="desk-page-description">Total RAB belum tersedia sampai tahun selesai dan semua bukti LPJ final cocok.</p>:
            <p className="desk-page-description">Total RAB disetujui saat finalisasi tiap LPJ: <strong>{currency.format(BigInt(page.financeEvidence.frozenApprovedBudgetIdr))}</strong>. Bukan dana terpakai atau saldo kas.</p>}
        </div>}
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
        {(index>0||page.next)&&<nav className="agenda-actions" aria-label="Halaman kegiatan LPJ">
          <p role="status" className="desk-page-description">Halaman {index+1} · {page.events.length} kegiatan ditampilkan. Ringkasan di atas mencakup seluruh tahun, bukan halaman ini.</p>
          {index>0&&<button type="button" className="native-secondary" onClick={()=>setHistory(items=>items.slice(0,-1))}>Sebelumnya</button>}
          {page.next&&<button type="button" className="native-secondary" onClick={()=>{
            const next=page.next
            if(next)setHistory(items=>[...items,next])
          }}>Berikutnya</button>}
        </nav>}
        {page.annualCash&&<p className="desk-page-description">Kas tahunan tidak ditampilkan sampai bukti transfer terverifikasi.</p>}
      </>}
  </>
}

function PeriodTable({rows,labels,label,observation}:{rows:readonly AnnualPoraActivityCount[];labels:readonly string[];label:string;
  observation?:readonly AnnualOfficeObservedCount[]|undefined}) {
  return <details>
    <summary>{label}</summary>
    <ul className="desk-worklist">
      {rows.map((row,i)=>{
        const seen=observation?.[i]
        return <li key={labels[i]}><p>{labels[i]} · {row.completedEvents} kegiatan selesai · {row.finalLpj} LPJ final · {row.unverifiedLpj} belum final</p>
          {seen&&<p className="desk-page-description">Agenda kantor: {seen.officeAgenda} · tambahan setelah tutup tahun: {seen.agendaAddedAfterYearClose} · suntingan: {seen.agendaEditedAfterYearClose} · waktu tidak pasti: {seen.agendaTimingUnknown} · LPJ final setelah tutup tahun: {seen.lpjFinalizedAfterYearClose}.</p>}
        </li>
      })}
    </ul>
  </details>
}
