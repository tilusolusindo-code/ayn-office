import { letterAssign, letterAssignees, letterCreate, lettersPage, secretariatPath } from '@ayn/contracts'
import type { LettersPage } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { DocumentsPanel } from './documents-panel'
import { useOfficePage } from './office-page'
import { NativeSheet, NativeState } from './native-ui'
import './office-register.css'

type Letter = LettersPage['entries'][number]
const labels = {registered:'Tercatat',assigned:'Didisposisikan',archived:'Diarsipkan'}

export function SecretariatPanel({ mandates, active }: { mandates: AccessMandate[]; active?:boolean }) {
  const [expanded,setExpanded] = useState<boolean>()
  const open=expanded??active??false
  const [selected,setSelected] = useState('')
  const [documents,setDocuments] = useState(false)
  const available = mandates.filter(({role})=>role==='owner'||role==='assistant')
  const mandate = available.find(({id})=>id===selected) ?? available[0]
  if (!mandate) return null
  return <section className="agenda-panel office-module office-register desk-page desk-register-page" aria-labelledby="secretariat-title">
    <header className="desk-page-header">
      <div><p className="desk-page-kicker">Operasional / Persuratan</p><h2 id="secretariat-title">Sekretariat</h2><p className="register-intro">Kelola disposisi, surat, dan dokumen dalam satu meja kerja.</p></div>
      <button type="button" aria-expanded={open} onClick={()=>setExpanded(!open)}>{open?'Tutup register surat':'Buka register surat'}</button>
    </header>
    {open && active!==false && <div className="desk-register-body">
      <div className="desk-toolbar desk-register-scope">
      {available.length>1 && <label>Mandat sekretariat<select value={mandate.id} onChange={(event)=>setSelected(event.target.value)}>
        {available.map((item)=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
      </select></label>}
      <div className="desk-register-switch" aria-label="Bagian sekretariat">
        <button type="button" aria-pressed={!documents} onClick={()=>setDocuments(false)}>{documents?'Tampilkan register surat':'Register surat'}</button>
        <button type="button" aria-pressed={documents} onClick={()=>setDocuments(true)}>{documents?'Pusat dokumen':'Buka pusat dokumen'}</button>
      </div></div>
      {documents ? <DocumentsPanel key={mandate.id} endpoint={secretariatPath(mandate.id)+'/documents'} />
        : <Register key={mandate.id} endpoint={secretariatPath(mandate.id)} />}
    </div>}
  </section>
}

function Register({ endpoint }: { endpoint:string }) {
  const [after,setAfter] = useState<string>()
  const [draft,setDraft] = useState(()=>crypto.randomUUID())
  const [busy,setBusy] = useState(false)
  const [failure,setFailure] = useState('')
  const [message,setMessage] = useState('')
  const [compose,setCompose] = useState(false)
  const [detailId,setDetailId] = useState('')
  const [change,setChange] = useState<{letter:Letter;action:'assign'|'archive'}>()
  const path = endpoint + '/letters'
  const {page,error,loading,refresh} = useOfficePage(path + (after?'?' + new URLSearchParams({after}):''),lettersPage)
  function move(cursor?:string) { setAfter(cursor);setChange(undefined);refresh() }
  async function save(target:string,body:object) {
    if (busy) return false
    setBusy(true)
    setFailure('')
    setMessage('')
    try {
      const response = await fetch(target,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      if (response.ok) return true
      setFailure('Surat belum diperbarui. Periksa nomor, akses, dan status terkini.')
      if (response.status===409 && change) { setChange(undefined);refresh() }
    } catch { setFailure('Hasil penyimpanan belum dapat dikonfirmasi. Periksa register.') }
    finally { setBusy(false) }
    return false
  }

  async function register(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const input = letterCreate.safeParse({id:draft,...Object.fromEntries(new FormData(form))})
    if (!input.success) { setFailure('Periksa nomor, tanggal dan rincian surat.');return }
    if (await save(path,input.data)) {
      form.reset()
      setDraft(crypto.randomUUID())
      setCompose(false)
      setMessage('Surat tercatat di register.')
      move()
    }
  }

  async function archive(event:FormEvent<HTMLFormElement>,letter:Letter) {
    event.preventDefault()
    if (await save(path + '/' + letter.id + '/archive',{version:letter.version})) {setMessage('Surat diarsipkan.');move(after)}
  }

  const ordered = (page?.entries??[]).toSorted((left,right)=>right.letterDate.localeCompare(left.letterDate))
  const incoming = ordered.filter(letter=>letter.direction==='incoming').length
  const assigned = ordered.filter(letter=>letter.status==='assigned').length
  const letter=page?.entries.find(item=>item.id===detailId)
  const closeDetail=()=>{setDetailId('');setChange(undefined);setFailure('')}
  return <div className="desk-correspondence">
    <div className="desk-register-heading">
      <div><p className="desk-label">Register surat</p><h3>Ringkasan persuratan</h3></div>
      <button type="button" disabled={busy||loading} onClick={()=>move()}>Perbarui register</button>
    </div>
    {message && !letter && <p role="status">{message}</p>}
    {failure && !compose && !letter && <p role="alert" className="register-state">{failure}</p>}
    {error && <NativeState kind="error" title="Register belum dapat dimuat" description={error} action="Coba lagi" onAction={()=>move()} />}
    {loading && <NativeState kind="loading" title="Memuat register surat" description="Surat masuk, surat keluar, dan disposisi sedang disiapkan." />}
    {page && !loading && <>
      <dl className="register-totals desk-correspondence-summary" aria-label="Rekap surat pada halaman ini">
        <div className="register-stat register-primary" data-tone="assigned"><dt>Disposisi aktif</dt><dd>{assigned}</dd></div>
        <div className="register-stat"><dt>Surat masuk</dt><dd>{incoming}</dd></div>
        <div className="register-stat"><dt>Surat keluar</dt><dd>{ordered.length-incoming}</dd></div>
      </dl>
      <p className="register-meta">Rekap berdasarkan surat yang terlihat pada halaman ini.</p>
      <section className="register-section desk-record-panel" aria-labelledby="letter-recent-title">
        <div className="desk-register-heading">
          <div><h3 id="letter-recent-title">Aktivitas register</h3><p className="register-meta">Diurutkan menurut tanggal surat, dengan status disposisi atau arsip saat ini.</p></div>
          <button type="button" className="agenda-primary register-action-primary" onClick={()=>{setFailure('');setMessage('');setCompose(true)}}>+ Catat surat</button>
        </div>
        {ordered.length===0 && <NativeState kind="empty" title="Belum ada surat pada register ini" description="Catat surat masuk atau keluar untuk memulai." />}
        <ul className="register-native-list desk-worklist" aria-label="Daftar surat">
          {ordered.map(item=><li key={item.id}><button type="button" className="register-native-row" onClick={()=>{setDetailId(item.id);setChange(undefined);setFailure('');setMessage('')}}>
            <span className="register-row-icon" data-flow={item.direction==='incoming'?'income':'outgoing'} aria-hidden="true">{item.direction==='incoming'?'↙':'↗'}</span>
            <span className="register-row-title"><strong>{item.subject}</strong><small>{item.counterparty} · {item.direction==='incoming'?'Surat masuk':'Surat keluar'}</small></span>
            <span className="register-row-end"><small><time dateTime={item.letterDate}>{item.letterDate}</time></small>
              <small className="workspace-status" data-status={item.status==='assigned'?'pending':undefined}>{labels[item.status]}</small></span>
          </button></li>)}
        </ul>
        {page.next && <button type="button" disabled={busy} onClick={()=>move(page.next!)}>Surat berikutnya</button>}
      </section>
    </>}
    <NativeSheet open={compose} onClose={()=>{setCompose(false);setFailure('')}} title="Catat surat" eyebrow="Sekretariat" description="Lengkapi identitas surat masuk atau keluar.">
      <form className="native-register-form" onSubmit={register}>
        <fieldset className="agenda-fields" disabled={busy}>
          <label>Arah surat<select name="direction"><option value="incoming">Surat masuk</option><option value="outgoing">Surat keluar</option></select></label>
          <label>Nomor surat<input name="reference" required maxLength={100} /></label>
          <label>Tanggal surat<input name="letterDate" type="date" required /></label>
          <label>Instansi pengirim atau tujuan<input name="counterparty" required maxLength={160} /></label>
          <label className="agenda-span">Perihal surat<input name="subject" required maxLength={160} /></label>
          <label className="agenda-span">Ringkasan surat<textarea name="summary" maxLength={2000} rows={2} /></label>
        </fieldset>
        <button type="submit" className="agenda-primary" disabled={busy}>Simpan surat</button>
      </form>
      {failure && <p role="alert">{failure}</p>}
    </NativeSheet>
    {letter && <NativeSheet open onClose={closeDetail} title={letter.subject} eyebrow={letter.direction==='incoming'?'Surat masuk':'Surat keluar'}>
      <dl className="register-detail-fields">
        <div><dt>Nomor surat</dt><dd>{letter.reference}</dd></div>
        <div><dt>Tanggal surat</dt><dd><time dateTime={letter.letterDate}>{letter.letterDate}</time></dd></div>
        <div><dt>{letter.direction==='incoming'?'Instansi pengirim':'Instansi tujuan'}</dt><dd>{letter.counterparty}</dd></div>
        <div><dt>Status</dt><dd><span className="workspace-status" data-status={letter.status==='assigned'?'pending':undefined}>{labels[letter.status]}</span></dd></div>
      </dl>
      {message && <p role="status">{message}</p>}
      {failure && <p role="alert">{failure}</p>}
        {letter.summary && <p className="agenda-notes">{letter.summary}</p>}
        {letter.assigneeEmail && <p>Disposisi untuk {letter.assigneeEmail} · {letter.instruction}</p>}
        <div className="agenda-actions">
          {letter.canAssign && <button type="button" disabled={busy} onClick={()=>setChange({letter,action:'assign'})}>Disposisikan surat</button>}
          {letter.canArchive && <button type="button" disabled={busy} onClick={()=>setChange({letter,action:'archive'})}>Arsipkan surat</button>}
        </div>
        {change?.letter.id===letter.id && (change.action==='assign'
          ? <AssignmentForm endpoint={endpoint} version={letter.version} busy={busy} onCancel={()=>setChange(undefined)}
            onSave={async (body)=>{if(await save(path+'/'+letter.id+'/assign',body)) {setMessage('Disposisi dikirim.');move(after)}}} />
          : <form className="agenda-editor" onSubmit={(event)=>void archive(event,letter)}>
            <p>Arsip tetap dapat dibaca di register.</p>
            <div className="agenda-actions">
              <button type="submit" disabled={busy}>Ya, arsipkan surat</button>
              <button type="button" disabled={busy} onClick={()=>setChange(undefined)}>Batal</button>
            </div>
          </form>)}

    </NativeSheet>}

  </div>
}

function AssignmentForm({endpoint,version,busy,onSave,onCancel}: {
  endpoint:string;version:number;busy:boolean;onSave:(body:ReturnType<typeof letterAssign.parse>)=>Promise<void>;onCancel:()=>void
}) {
  const [after,setAfter] = useState<string>()
  const {page,loading,error,refresh} = useOfficePage(endpoint + '/assignees' + (after?'?' + new URLSearchParams({after}):''),letterAssignees)
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = letterAssign.safeParse({version,...Object.fromEntries(new FormData(event.currentTarget))})
    if (input.success) void onSave(input.data)
  }
  return <form className="agenda-editor" onSubmit={submit}>
    {loading && <p role="status">Memuat pilihan PA…</p>}
    {error && <div className="register-state"><p role="alert">{error}</p><button type="button" onClick={refresh}>Muat ulang pilihan PA</button></div>}
    {page && !loading && page.entries.length===0 && <p className="register-state">Tidak ada PA yang tersedia pada mandat ini.</p>}
    <fieldset className="agenda-fields" disabled={busy||loading}>
      <label>PA penerima<select name="assigneeId" required defaultValue=""><option value="" disabled>Pilih PA</option>
        {page?.entries.map((item)=><option key={item.id} value={item.id}>{item.email}</option>)}
      </select></label>
      <label>Instruksi disposisi<input name="instruction" required maxLength={1000} /></label>
    </fieldset>
    <div className="agenda-actions">
      {page?.next && <button type="button" disabled={busy||loading} onClick={()=>{setAfter(page.next!);refresh()}}>PA berikutnya</button>}
      <button type="submit" className="agenda-primary" disabled={busy||loading||!page?.entries.length}>Simpan disposisi</button>
      <button type="button" disabled={busy} onClick={onCancel}>Batal</button>
    </div>
  </form>
}
