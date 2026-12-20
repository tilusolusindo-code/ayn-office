import {annualCashPath,annualCashResponse} from '@ayn/contracts'
import type {AnnualCashResponse} from '@ayn/contracts'
import {useEffect,useState} from 'react'
import {DeskSection,DeskState} from './desk-system'
import {formatAnnualCashIdr} from './annual-cash-display'

type Scope={workspaceId:string;mandateId:string}
type Snapshot={key:string;state:'disabled'|'error'}|{key:string;state:'ready';report:AnnualCashResponse}
const limit=12_000
const localYear=new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Asia/Jakarta'})

export function AnnualCashPanel({workspaceId,mandateId}:Scope) {
  return <CashScope key={JSON.stringify([workspaceId,mandateId])} workspaceId={workspaceId} mandateId={mandateId}/>
}

function CashScope({workspaceId,mandateId}:Scope) {
  const [year,setYear]=useState(()=>Math.max(2000,Math.min(2098,Number(localYear.format(new Date())))))
  const [draft,setDraft]=useState(()=>String(year))
  const [revision,setRevision]=useState(0)
  const [result,setResult]=useState<Snapshot>()
  const endpoint=annualCashPath(mandateId,workspaceId,year)
  const key=JSON.stringify([endpoint,revision])
  useEffect(()=>{
    const controller=new AbortController()
    const timer=window.setTimeout(()=>controller.abort(),limit)
    let active=true
    void (async ()=>{
      try {
        const response=await fetch(endpoint,{cache:'no-store',credentials:'same-origin',signal:controller.signal})
        if(!active)return
        if(response.status===404){setResult({key,state:'disabled'});return}
        if(!response.ok)throw new Error('Unavailable')
        const report=annualCashResponse.parse(await response.json())
        if(report.year!==year)throw new Error('Period mismatch')
        if(active)setResult({key,state:'ready',report})
      } catch {
        if(active)setResult({key,state:'error'})
      } finally {
        window.clearTimeout(timer)
      }
    })()
    return ()=>{active=false;controller.abort();window.clearTimeout(timer)}
  },[endpoint,key,year])

  // No disabled-state flash, and a scope change never displays the previous workspace.
  if(!result||result.state==='disabled')return null
  const current=result.key===key?result:undefined
  const draftYear=Number(draft)
  const valid=/^20[0-9]{2}$/.test(draft)&&draftYear>=2000&&draftYear<=2098
  return <DeskSection title="Kas tahunan" kicker="Organisasi dan event · WIB">
    <form className="desk-toolbar" onSubmit={event=>{
      event.preventDefault()
      if(valid)setYear(draftYear)
    }}>
      <label>Tahun kas <input type="number" min={2000} max={2098} step={1} value={draft} onChange={event=>setDraft(event.target.value)} /></label>
      <button type="submit" className="native-secondary" disabled={!valid||draftYear===year}>Tampilkan</button>
    </form>
    {!current?<DeskState kind="loading" title="Memuat kas tahunan"/>:
      current.state==='error'?<DeskState kind="error" title="Kas tahunan belum bisa dimuat" action="Coba lagi" onAction={()=>setRevision(x=>x+1)}/>:
      current.state==='ready'?<CashFigures report={current.report}/>:null}
  </DeskSection>
}

function Amounts({income,expense,net,transfers}:{income:string;expense:string;net:string;transfers?:string}) {
  return <dl className="desk-cash-ledger">
    <div><dt>Pemasukan</dt><dd>{formatAnnualCashIdr(income)}</dd></div>
    <div><dt>Pengeluaran</dt><dd>{formatAnnualCashIdr(expense)}</dd></div>
    <div><dt>Mutasi bersih</dt><dd>{formatAnnualCashIdr(net)}</dd></div>
    {transfers!==undefined&&<div><dt>Transfer internal yang dikeluarkan</dt><dd>{formatAnnualCashIdr(transfers)}</dd></div>}
  </dl>
}

function CashFigures({report}:{report:AnnualCashResponse}) {
  if(report.coverage.state==='no_postings')return <DeskState kind="empty" title="Belum ada posting kas pada tahun ini"
    detail="Tidak ada entri organisasi atau event yang memenuhi kriteria. Arus eksternal tidak dihitung."/>
  const {gross,external,coverage}=report
  return <>
    <p className="desk-page-description">Posting disetujui dan direkonsiliasi pada tahun {report.year} (WIB). Penggantian biaya memakai tanggal bayar. Bukan saldo atau snapshot historis.</p>
    <h3>Posting buku kas · termasuk kemungkinan transfer internal</h3>
    <Amounts income={gross.income} expense={gross.expense} net={gross.netMovement}/>
    <h3>Arus kas eksternal · tanpa transfer internal terverifikasi</h3>
    {external?<Amounts income={external.income} expense={external.expense} net={external.netMovement}
      transfers={external.removedPairedTransferVolume}/>:
      <p className="desk-page-description" role="status">
        Belum dapat dihitung, bukan Rp 0. Klasifikasi belum lengkap ({coverage.missingClassification} belum terklasifikasi;
        {' '}{coverage.invalidTransferLegs} sisi transfer belum terverifikasi).
      </p>}
  </>
}
