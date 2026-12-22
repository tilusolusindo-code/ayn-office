import {annualAgendaManifestPath,annualAgendaManifestResponse} from '@ayn/contracts'
import type {AnnualAgendaManifest as Manifest} from '@ayn/contracts'
import {useEffect,useId,useRef,useState} from 'react'

type Scope={workspaceId:string;mandateId:string;artifactId:string;year:number}
type Result={status:'idle'|'loading'}|{status:'error';message:string}|{status:'ready';record:Manifest}
const wib=new Intl.DateTimeFormat('id-ID',{
  timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'short',hourCycle:'h23',
})
const instant=(value:string)=>wib.format(new Date(value))+' WIB'

/** Only runs on request; closing, leaving or switching scope discards the result. */
export function AnnualAgendaManifest(scope:Scope) {
  return <ScopedManifest key={JSON.stringify(scope)} {...scope}/>
}

function ScopedManifest({workspaceId,mandateId,artifactId,year}:Scope) {
  const [result,setResult]=useState<Result>({status:'idle'})
  const active=useRef<AbortController|null>(null)
  const detailsId=useId()
  function cancel() {
    active.current?.abort()
    active.current=null
  }
  useEffect(()=>()=>{active.current?.abort();active.current=null},[])
  async function open() {
    if(active.current)return
    const controller=new AbortController()
    active.current=controller
    const timer=window.setTimeout(()=>controller.abort(),12_000)
    setResult({status:'loading'})
    try {
      const response=await fetch(annualAgendaManifestPath(workspaceId,artifactId,mandateId),{
        cache:'no-store',credentials:'same-origin',signal:controller.signal,
      })
      if(!response.ok){
        const message=response.status===401?'Sesi berakhir. Masuk kembali untuk melihat bukti.'
          :response.status===403||response.status===404?'Bukti tidak tersedia untuk arsip atau mandat ini.'
          :'Bukti belum bisa dimuat. Coba lagi.'
        if(active.current===controller)setResult({status:'error',message})
        return
      }
      const record=annualAgendaManifestResponse.parse(await response.json())
      if(record.year!==year||record.artifactId!==artifactId)throw new Error('Archive mismatch')
      if(active.current===controller)setResult({status:'ready',record})
    } catch {
      if(active.current===controller)setResult({status:'error',message:'Bukti belum bisa dimuat. Coba lagi.'})
    } finally {
      window.clearTimeout(timer)
      if(active.current===controller)active.current=null
    }
  }
  const expanded=result.status!=='idle'
  return <>
    <button className="native-secondary" type="button" aria-expanded={expanded} aria-controls={detailsId}
      onClick={()=>{if(expanded){cancel();setResult({status:'idle'})}else void open()}}>
      {expanded?'Tutup bukti':'Lihat sumber dan pengesahan'}
    </button>
    <section id={detailsId} hidden={!expanded} aria-label={'Bukti arsip Agenda '+year}>
    {result.status==='loading'?<p className="desk-page-description" role="status">Memuat bukti arsip…</p>:
      result.status==='error'?<>
        <p className="desk-page-description" role="alert">{result.message}</p>
        <button className="native-secondary" type="button" onClick={()=>void open()}>Muat ulang bukti</button>
      </>:result.status==='ready'?<ManifestDetails record={result.record}/>:null}
    </section>
  </>
}

function ManifestDetails({record}: {record:Manifest}) {
  return <>
    <dl className="desk-cash-ledger">
      <div><dt>Sumber</dt><dd>Agenda kantor saat tangkapan</dd></div>
      <div><dt>Dicatat</dt><dd>{instant(record.capturedAt)}</dd></div>
      <div><dt>Diminta tinjau</dt><dd>{instant(record.reviewRequestedAt)}</dd></div>
      <div><dt>Disahkan Pimpinan</dt><dd>{instant(record.approvedAt)}</dd></div>
      <div><dt>Dikunci</dt><dd>{instant(record.finalizedAt)}</dd></div>
      <div><dt>Agenda terjadwal</dt><dd>{record.annual.toLocaleString('id-ID')} pada {record.year}</dd></div>
    </dl>
    <p className="desk-page-description">Pengusul dan pengesah berbeda. Arsip ini tidak dihitung ulang saat data datang terlambat.</p>
    <p className="desk-page-description">Versi tiap agenda tidak dicatat. Tidak mencakup lampiran, batas wilayah, atau KPI.</p>
  </>
}
