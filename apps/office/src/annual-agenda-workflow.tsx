import {NativeSnapshotReadinessPanel} from './native-snapshot-readiness-panel'
import {AnnualPoraCoverage} from './annual-pora-coverage'
import {
  annualAgendaArtifactCommand,annualAgendaArtifactPath,annualAgendaRuntimeListPath,
  annualAgendaRuntimeListResponse,annualAgendaYear,
} from '@ayn/contracts'
import {useEffect,useId,useRef,useState} from 'react'
import {AnnualAgendaEvidencePanel} from './annual-agenda-evidence-panel'
import {AnnualAgendaDownloadActions} from './annual-agenda-download-actions'
import {AnnualAgendaComparison} from './annual-agenda-comparison'
import {dateInput} from './agenda-period'
import {DeskSection,DeskState} from './desk-system'
import {formatWib} from './wib-display'
import {useOfficePage} from './office-page'
import {WorkspaceDetail} from './workspace-sheet'

type Entry=ReturnType<typeof annualAgendaRuntimeListResponse.parse>['entries'][number]
type Command=ReturnType<typeof annualAgendaArtifactCommand.parse>
type Confirmation={entry:Entry;command:Extract<Command,{action:'review'|'finalize'}>}
type Notice={kind:'status'|'alert';message:string}
const title='Arsip tahunan Agenda'
const integer=new Intl.NumberFormat('id-ID')
const monthName=new Intl.DateTimeFormat('id-ID',{month:'long',timeZone:'Asia/Jakarta'})
const months=Array.from({length:12},(_,month)=>monthName.format(new Date(Date.UTC(2024,month,1))))
const workflowState={
  draft:'Draf',review_requested:'Menunggu tinjauan',returned:'Dikembalikan',approved:'Disetujui',final:'Arsip final',
} satisfies Record<Entry['state'],string>
const success={
  capture:'Tangkapan Agenda disimpan sebagai draf.',request_review:'Draf diajukan untuk ditinjau.',
  review:'Keputusan tinjauan dicatat.',finalize:'Tangkapan Agenda disimpan sebagai arsip final.',
} satisfies Record<Command['action'],string>

function confirmationTitle(command:Confirmation['command']) {
  return command.action==='finalize'?'Tetapkan arsip final':command.decision==='approve'?'Setujui tangkapan':'Kembalikan tangkapan'
}

export function AnnualAgendaWorkflow({workspaceId,mandateId}:{workspaceId:string;mandateId:string}) {
  return <AnnualAgendaScope key={JSON.stringify([workspaceId,mandateId])} workspaceId={workspaceId} mandateId={mandateId}/>
}

function AnnualAgendaScope({workspaceId,mandateId}:{workspaceId:string;mandateId:string}) {
  const currentYear=Math.min(2098,Number(dateInput(new Date()).slice(0,4)))
  const [year,setYear]=useState(()=>String(Math.max(2000,currentYear-1)))
  const query='?'+new URLSearchParams({mandateId})
  const [filter,setFilter]=useState<{year:string;state:string}>({year:'',state:''})
  const [cursors,setCursors]=useState<(string|undefined)[]>([undefined])
  const [seenFinals,setSeenFinals]=useState<Entry[]>([])
  const cursor=cursors.at(-1)
  const listQuery=new URLSearchParams({mandateId,paged:'1'})
  if(filter.year)listQuery.set('year',filter.year)
  if(filter.state)listQuery.set('state',filter.state)
  if(cursor)listQuery.set('after',cursor)
  const result=useOfficePage(annualAgendaRuntimeListPath(workspaceId)+'?'+listQuery,annualAgendaRuntimeListResponse)
  const [capture,setCapture]=useState<{id:string;year:number}>()
  const [notice,setNotice]=useState<Notice>()
  const [confirmation,setConfirmation]=useState<Confirmation>()
  const [pending,setPending]=useState(false)
  const request=useRef<AbortController|null>(null)
  const captureHint=useId()

  useEffect(()=>()=>{request.current?.abort();request.current=null},[])

  async function write(id:string,command:Command) {
    if(request.current||result.loading)return
    const controller=new AbortController()
    request.current=controller
    setPending(true)
    setNotice(undefined)
    const timer=window.setTimeout(()=>controller.abort(),12_000)
    try {
      const response=await fetch(annualAgendaArtifactPath(workspaceId,id)+query,{
        method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(annualAgendaArtifactCommand.parse(command)),signal:controller.signal,
      })
      if(request.current!==controller)return
      setConfirmation(undefined)
      if(response.status===204) {
        if(command.action==='capture')setCapture(undefined)
        setNotice({kind:'status',message:success[command.action]})
      } else if(response.status===409) {
        if(command.action==='capture')setCapture(undefined)
        setNotice({kind:'alert',message:'Keadaan arsip berubah atau tindakan tidak lagi tersedia. Periksa daftar terbaru.'})
      } else if(response.status===401) {
        setNotice({kind:'alert',message:'Sesi berakhir. Masuk kembali sebelum melanjutkan.'})
      } else if(response.status===403||response.status===404) {
        setNotice({kind:'alert',message:'Tindakan tidak tersedia untuk mandat atau arsip ini.'})
      } else {
        setNotice({kind:'alert',message:'Hasil belum dapat dikonfirmasi. Periksa daftar sebelum mencoba lagi.'})
      }
      result.refresh()
    } catch {
      if(request.current!==controller)return
      setConfirmation(undefined)
      setNotice({kind:'alert',message:'Hasil belum dapat dikonfirmasi. Periksa daftar sebelum mencoba lagi.'})
      result.refresh()
    } finally {
      window.clearTimeout(timer)
      if(request.current===controller){request.current=null;setPending(false)}
    }
  }

  if(result.status===404)return null
  const page=result.page
  const comparisonEntries=[...new Map([
    ...seenFinals,...(page?.entries.filter(entry=>entry.state==='final')??[]),
  ].map(entry=>[entry.id,entry])).values()]
  return <><DeskSection title={title} kicker="Agenda kantor · WIB">
    <p className="desk-page-description" id={captureHint}>Angka berasal dari Agenda kantor terjadwal, menurut tanggal mulai WIB, pada saat tangkapan. Tangkapan tidak berubah setelah disimpan; bukan bukti kelengkapan histori, Agenda pribadi, atau laporan seluruh modul.</p>
    {notice&&<p className="desk-page-description" role={notice.kind}>{notice.message}</p>}
    {result.loading?<DeskState kind="loading" title="Memuat arsip tahunan Agenda…"/>
      :result.error||!page?<DeskState kind="error" title="Arsip tahunan Agenda belum dapat dimuat" detail={result.error||undefined}
        action="Coba lagi" onAction={result.refresh}/>
      :<>
        <form aria-describedby={captureHint} className="agenda-actions" onSubmit={event=>{
          event.preventDefault()
          const value=annualAgendaYear.safeParse(Number(year))
          if(!value.success||value.data>currentYear||request.current)return
          const intent=capture??{id:crypto.randomUUID(),year:value.data}
          setCapture(intent)
          void write(intent.id,{action:'capture',year:intent.year})
        }}>
          <label>Tahun Agenda<input name="year" type="number" inputMode="numeric" required min="2000" max={currentYear}
            step="1" value={year} readOnly={!!capture} onChange={event=>setYear(event.target.value)}/></label>
          <button className="native-secondary" type="submit" disabled={pending}>
            {capture&&!pending?'Ulangi penyimpanan':'Simpan tangkapan'}
          </button>
        </form>
        <form className="agenda-actions" aria-label="Filter arsip Agenda" onSubmit={event=>{
          event.preventDefault()
          const fields=new FormData(event.currentTarget)
          setSeenFinals(comparisonEntries)
          setFilter({year:String(fields.get('year')??''),state:String(fields.get('state')??'')})
          setCursors([undefined])
        }}>
          <label>Tahun arsip<input name="year" type="number" inputMode="numeric" min="2000" max={currentYear}
            step="1" defaultValue={filter.year} /></label>
          <label>Status arsip<select name="state" defaultValue={filter.state}>
            <option value="">Semua status</option>
            {Object.entries(workflowState).map(([state,label])=><option key={state} value={state}>{label}</option>)}
          </select></label>
          <button className="native-secondary" type="submit" disabled={pending}>Terapkan filter</button>
        </form>
        {page.entries.length===0?<DeskState kind="empty" title="Belum ada tangkapan Agenda"/>
          :<ol className="desk-worklist executive-actions">
            {page.entries.map(entry=>{
              const actions=entry.allowedActions
              const total=entry.monthly.reduce((sum,n)=>sum+BigInt(n),0n)
              return <li key={entry.id}>
                <article className="desk-page-description" aria-label={'Tangkapan '+entry.year+' '+formatWib(entry.capturedAt)}>
                  <h3>Agenda {entry.year} · {workflowState[entry.state]}</h3>
                  <p>Direkam <time dateTime={entry.capturedAt}>{formatWib(entry.capturedAt)}</time>
                    {entry.finalizedAt&&<> · Difinalkan <time dateTime={entry.finalizedAt}>{formatWib(entry.finalizedAt)}</time></>}
                  </p>
                  <p><strong>{integer.format(total)}</strong> agenda tercatat dalam tangkapan ini.</p>
                  {!entry.closedAtCapture&&<p>Tahun masih berjalan saat direkam. Tangkapan ini tidak bisa dijadikan arsip final.</p>}
                  {entry.state==='returned'&&<p>Tangkapan tidak dapat diubah. Buat tangkapan baru bila perlu diajukan kembali.</p>}
                  <details>
                    <summary>Rincian bulanan</summary>
                    <dl className="desk-cash-ledger" aria-label="Jumlah Agenda per bulan">
                      {entry.monthly.map((count,index)=><div key={months[index]}><dt>{months[index]}</dt><dd>{integer.format(count)}</dd></div>)}
                    </dl>
                  </details>
                  {entry.state==='final'&&entry.closedAtCapture&&entry.finalizedAt&&<>
                    <AnnualAgendaDownloadActions workspaceId={workspaceId} mandateId={mandateId} artifactId={entry.id} year={entry.year}/>
                    <AnnualAgendaEvidencePanel workspaceId={workspaceId} mandateId={mandateId} artifactId={entry.id} year={entry.year}/>
                  </>}
                  {actions.length>0&&<div className="agenda-actions">
                    {actions.includes('request_review')&&<button className="native-secondary" type="button" disabled={pending}
                      onClick={()=>void write(entry.id,{action:'request_review'})}>Ajukan tinjauan</button>}
                    {page.role==='owner'&&actions.includes('review')&&<><button className="native-secondary" type="button" disabled={pending}
                      onClick={()=>setConfirmation({entry,command:{action:'review',decision:'approve'}})}>Setujui tangkapan</button>
                      <button className="native-secondary" type="button" disabled={pending}
                        onClick={()=>setConfirmation({entry,command:{action:'review',decision:'return'}})}>Kembalikan tangkapan</button></>}
                    {page.role==='owner'&&entry.closedAtCapture&&actions.includes('finalize')&&<button className="native-secondary" type="button" disabled={pending}
                      onClick={()=>setConfirmation({entry,command:{action:'finalize'}})}>Tetapkan arsip final</button>}
                  </div>}
                </article>
              </li>
            })}
          </ol>}
        {(cursors.length>1||page.hasMore)&&<nav className="agenda-actions" aria-label="Halaman arsip Agenda">
          <p className="desk-page-description" role="status">Halaman {cursors.length}</p>
          {cursors.length>1&&<button type="button" className="native-secondary" disabled={pending} onClick={()=>{
            setSeenFinals(comparisonEntries)
            setCursors(items=>items.slice(0,-1))
          }}>Sebelumnya</button>}
          {page.next&&<button type="button" className="native-secondary" disabled={pending} onClick={()=>{
            const next=page.next
            if(!next)return
            setSeenFinals(comparisonEntries)
            setCursors(items=>[...items,next])
          }}>Berikutnya</button>}
          {page.hasMore&&!page.next&&<p className="desk-page-description">Menampilkan tangkapan terbaru saja. Ada tangkapan lain di ruang kerja ini.</p>}
        </nav>}
        <AnnualAgendaComparison workspaceId={workspaceId} mandateId={mandateId} artifacts={comparisonEntries}/>
      </>}
    {confirmation&&<WorkspaceDetail title={confirmationTitle(confirmation.command)} onClose={()=>{if(!pending)setConfirmation(undefined)}}
      description={'Konfirmasi untuk Agenda '+confirmation.entry.year+' yang direkam '+formatWib(confirmation.entry.capturedAt)+'.'}>
      {confirmation.command.action==='finalize'&&<p>Arsip final mengunci tangkapan Agenda ini; Agenda sumber tidak diubah.</p>}
      <div className="agenda-actions">
        <button className="agenda-primary" type="button" disabled={pending} onClick={()=>void write(confirmation.entry.id,confirmation.command)}>
          {pending?'Memproses…':'Konfirmasi'}
        </button>
        <button className="native-secondary" type="button" disabled={pending} onClick={()=>setConfirmation(undefined)}>Batal</button>
      </div>
    </WorkspaceDetail>}
  </DeskSection>
    {page&&!result.loading&&!result.error&&<>
      <AnnualPoraCoverage workspaceId={workspaceId} mandateId={mandateId}/>
      <NativeSnapshotReadinessPanel workspaceId={workspaceId} mandateId={mandateId}/>
    </>}
  </>
}
