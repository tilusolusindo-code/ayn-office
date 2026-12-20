import {useState} from 'react'
import {versionedGisFixtureIndex,versionedGisPath,versionedGisReplayResponse} from '../../../packages/contracts/src/versioned-gis-fixture'
import {compareFixtureReplay} from '../../../packages/contracts/src/fixture-replay-comparison'
import type {ActivityMetric,ReplayAxis,ReplayReceipt} from '../../../packages/contracts/src/fixture-replay-comparison'
import {DeskState} from './desk-system'
import {useOfficePage} from './office-page'
import {formatWib} from './wib-display'

type Ref={requestId:string;period:{from:string;toExclusive:string};processedAt:string}
type Choice={side:'before'|'after';areaId:string}
const empty:Choice={side:'before',areaId:''}
const signed=new Intl.NumberFormat('id-ID',{signDisplay:'exceptZero'})
const reasons={source:'Definisi, versi sumber, atau waktu batas fakta berbeda.',boundary:'Versi, rilis, atau checksum batas berbeda.',
  period:'Periode harus sama untuk wilayah, atau berbeda dengan pembagian kalender WIB yang sama untuk satu wilayah.',
  area:'Gunakan wilayah yang sama untuk periode, atau dua wilayah berbeda untuk perbandingan wilayah.'}

export function ExecutiveReplayComparison({workspaceId,mandateId}:{workspaceId:string;mandateId:string}) {
  const [open,setOpen]=useState(false)
  return <>
    <button type="button" className="native-secondary" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>
      {open?'Tutup perbandingan rekaman':'Bandingkan rekaman GIS tersimpan'}
    </button>
    {open&&<ReplayPicker key={JSON.stringify([workspaceId,mandateId])} base={versionedGisPath(mandateId,workspaceId)}/>}
  </>
}

function ReplayPicker({base}:{base:string}) {
  const result=useOfficePage(base,versionedGisFixtureIndex)
  const [left,setLeft]=useState('')
  const [right,setRight]=useState('')
  if(result.loading)return <DeskState kind="loading" title="Memuat rekaman GIS…"/>
  if(!result.page)return <DeskState kind="error" title="Rekaman GIS belum tersedia" detail={result.error} action="Coba lagi" onAction={result.refresh}/>
  if(!result.page.replays.length)return <DeskState kind="empty" title="Belum ada rekaman GIS tersimpan pada mandat ini"/>
  const options=result.page.replays.map(r=><option key={r.requestId} value={r.requestId}>
    {r.period.from} hingga sebelum {r.period.toExclusive} · {formatWib(r.processedAt)} · {r.requestId.slice(0,8)}
  </option>)
  const a=result.page.replays.find(r=>r.requestId===left),b=result.page.replays.find(r=>r.requestId===right)
  return <section aria-label="Perbandingan rekaman GIS tersimpan">
    <p className="desk-page-description">Data sintetis. Hanya aktivitas berlokasi yang tercatat sampai batas fakta, bukan kelengkapan seluruh kegiatan, dampak, dukungan politik atau statistik elektoral.</p>
    <div className="agenda-fields">
      <label>Rekaman acuan<select value={left} onChange={e=>setLeft(e.target.value)}><option value="">Pilih rekaman</option>{options}</select></label>
      <label>Rekaman pembanding<select value={right} onChange={e=>setRight(e.target.value)}><option value="">Pilih rekaman</option>{options}</select></label>
    </div>
    {result.page.moreReplays&&<p>Daftar hanya memuat 16 rekaman terbaru.</p>}
    {a&&b&&<ReadReplay key={JSON.stringify([a.requestId,b.requestId])} base={base} record={a} render={x=>
      a.requestId===b.requestId?<ReplayResult left={x} right={x}/>:<ReadReplay base={base} record={b} render={y=><ReplayResult left={x} right={y}/>}/>
    }/>}
  </section>
}

function ReadReplay({base,record,render}:{base:string;record:Ref;render:(r:ReplayReceipt)=>React.ReactNode}) {
  const result=useOfficePage(base+'/replays/'+record.requestId,versionedGisReplayResponse)
  if(result.loading)return <DeskState kind="loading" title="Memuat bukti rekaman…"/>
  const r=result.page
  if(!r||r.requestId!==record.requestId||r.processedAt!==record.processedAt||
    r.payload.period.from!==record.period.from||r.payload.period.toExclusive!==record.period.toExclusive)
    return <DeskState kind="error" title="Bukti rekaman belum tersedia" detail={result.error} action="Coba lagi" onAction={result.refresh}/>
  return render(r)
}

function ReplayResult({left,right}:{left:ReplayReceipt;right:ReplayReceipt}) {
  const [axis,setAxis]=useState<ReplayAxis>('geography')
  const [metric,setMetric]=useState<ActivityMetric>('office_agenda')
  const [a,setA]=useState<Choice>(empty)
  const [b,setB]=useState<Choice>(empty)
  const result=a.areaId&&b.areaId?compareFixtureReplay(axis,metric,{receipt:left,projection:a.side,areaId:a.areaId},
    {receipt:right,projection:b.side,areaId:b.areaId}):undefined
  return <>
    <div className="agenda-fields">
      <label>Bandingkan rekaman menurut<select value={axis} onChange={e=>setAxis(e.target.value==='period'?'period':'geography')}>
        <option value="geography">Wilayah</option><option value="period">Periode</option>
      </select></label>
      <label>Aktivitas tercatat<select value={metric} onChange={e=>setMetric(e.target.value==='pora'?'pora':'office_agenda')}>
        <option value="office_agenda">Agenda kantor</option><option value="pora">PORA</option>
      </select></label>
      <ReplayBasis label="Acuan" receipt={left} choice={a} change={setA}/>
      <ReplayBasis label="Pembanding" receipt={right} choice={b} change={setB}/>
    </div>
    {result?.kind==='comparable'?<dl className="desk-cash-ledger" aria-label="Hasil perbandingan rekaman GIS">
      <div><dt>Acuan</dt><dd>{result.a.value}</dd></div>
      <div><dt>Pembanding</dt><dd>{result.b.value}</dd></div>
      <div><dt>Selisih (pembanding − acuan)</dt><dd>{signed.format(result.delta)}</dd></div>
    </dl>:result&&<DeskState kind="error" title={result.kind==='incomparable'?'Rekaman tidak sebanding':'Cakupan periode atau area belum tersedia'}
      detail={result.kind==='incomparable'?reasons[result.reason]:undefined}/>}
  </>
}

function ReplayBasis({label,receipt,choice,change}:{label:string;receipt:ReplayReceipt;choice:Choice;change:(c:Choice)=>void}) {
  const p=receipt.payload,{boundary,unmatched,total,mapped,byArea}=p[choice.side],proof=p.provenance[choice.side]
  return <fieldset>
    <legend>{label}</legend>
    <label>Dasar batas {label.toLowerCase()}<select value={choice.side} onChange={e=>change({side:e.target.value==='after'?'after':'before',areaId:''})}>
      <option value="before">{p.before.boundary.boundaryVersion}</option><option value="after">{p.after.boundary.boundaryVersion}</option>
    </select></label>
    <label>Area {label.toLowerCase()}<select value={choice.areaId} onChange={e=>change({...choice,areaId:e.target.value})}>
      <option value="">Pilih area</option>{byArea.map(x=><option key={x.areaId} value={x.areaId}>{x.areaId}</option>)}
    </select></label>
    <details>
      <summary>Dasar dan cakupan {label.toLowerCase()}</summary>
      <p>{p.definition} · {p.source.datasetId} / {p.source.datasetVersion} · batas fakta <time dateTime={p.factsCutoff}>{formatWib(p.factsCutoff)}</time>.</p>
      <p>{p.period.from} hingga sebelum {p.period.toExclusive} WIB · {boundary.datasetId} / {boundary.boundaryVersion} · rilis {proof.release.releaseId} · checksum <code>{proof.checksumSha256}</code>.</p>
      <p>Semua jenis aktivitas: {mapped} terpetakan dari {total} tercatat; {unmatched.missing} tanpa titik, {unmatched.outside} di luar, {unmatched.edge} di batas, {unmatched.overlap} tumpang tindih.</p>
    </details>
  </fieldset>
}
