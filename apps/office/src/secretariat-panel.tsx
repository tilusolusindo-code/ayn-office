import {OfficeIcon} from './office-icon'
import { letterAssign, letterAssignees, letterCreate, lettersPage, secretariatPath } from '@ayn/contracts'
import type { LettersPage } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { ArchiveSearch, archiveSearchKey, DocumentsPanel, FileGlyph } from './documents-panel'
import { useOfficePage } from './office-page'
import { NativeSheet, NativeState } from './native-ui'
import './office-register.css'
import './premium-files.css'

type Letter = LettersPage['entries'][number]
const shortDate=new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short',timeZone:'UTC'})
const labels = {registered:'Tercatat',assigned:'Didisposisikan',archived:'Diarsipkan'}

export function SecretariatPanel({ mandates, active }: { mandates: AccessMandate[]; active?:boolean }) {
  const [selected,setSelected] = useState('')
  const [documents,setDocuments] = useState(false)
  const available = mandates.filter(({role})=>role==='owner'||role==='assistant')
  const mandate = available.find(({id})=>id===selected) ?? available[0]
  if (!mandate) return null
  return <section className="agenda-panel office-module office-register files-page" aria-labelledby="secretariat-title">
    <header className="files-heading">
      <h2 id="secretariat-title">Sekretariat</h2>
      {active!==false&&available.length>1&&<label className="files-mandate">Mandat sekretariat<select value={mandate.id} onChange={(event)=>setSelected(event.target.value)}>
        {available.map((item)=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
      </select></label>}
    </header>
    {active!==false&&<>
      <div className="files-segments" role="group" aria-label="Bagian sekretariat">
        <button type="button" aria-pressed={!documents} onClick={()=>setDocuments(false)}><FileGlyph type="mail"/>Register surat</button>
        <button type="button" aria-pressed={documents} onClick={()=>setDocuments(true)}><FileGlyph type="folder"/>Pusat dokumen</button>
      </div>
      {documents ? <DocumentsPanel key={mandate.id} endpoint={secretariatPath(mandate.id)+'/documents'} />
        : <Register key={mandate.id} endpoint={secretariatPath(mandate.id)} />}
    </>}
  </section>
}

function Register({ endpoint }: { endpoint:string }) {
  const [after,setAfter] = useState<string>()
  const [filter,setFilter] = useState<'all'|'incoming'|'outgoing'|'assigned'>('all')
  const [search,setSearch]=useState('')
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
  const query=archiveSearchKey(search)
  const filtered=ordered.filter(item=>(filter==='all'||(filter==='assigned'?item.status==='assigned':item.direction===filter))
    &&(!query||[item.subject,item.reference,item.counterparty].some(value=>archiveSearchKey(value).includes(query))))
  return <div className="files-browse">
    <div className="files-toolbar">
      <h3>Ringkasan persuratan</h3>
      <button className="files-icon-button" type="button" aria-label="Perbarui register" disabled={busy||loading} onClick={()=>move()}><OfficeIcon name="refresh"/></button>
      {page&&!loading&&<button type="button" className="agenda-primary files-primary" onClick={()=>{setFailure('');setMessage('');setCompose(true)}}><FileGlyph type="plus"/>Catat surat</button>}
    </div>
    {message && !letter && <p role="status">{message}</p>}
    {failure && !compose && !letter && <p role="alert" className="register-state">{failure}</p>}
    {error && <NativeState kind="error" title="Register belum dapat dimuat" description={error} action="Coba lagi" onAction={()=>move()} />}
    {loading && <NativeState kind="loading" title="Memuat register surat" />}
    {page && !loading && <>
      <div className="files-folder-strip" role="group" aria-label="Filter surat pada halaman ini">
        {([{id:'all',label:'Semua',count:ordered.length,icon:'folder'},{id:'incoming',label:'Masuk',count:incoming,icon:'incoming'},
          {id:'outgoing',label:'Keluar',count:ordered.length-incoming,icon:'outgoing'},{id:'assigned',label:'Disposisi',count:assigned,icon:'task'}] as const).map(group=>
          <button type="button" key={group.id} aria-pressed={filter===group.id} onClick={()=>setFilter(group.id)}>
            <FileGlyph type={group.icon}/><span>{group.label}</span><small>{group.count}</small>
          </button>)}
      </div>
      <ArchiveSearch label="Cari perihal atau nomor surat" value={search} onChange={setSearch}/>
      {query&&filtered.length>0&&<p className="files-search-scope" role="status">{filtered.length} hasil di halaman ini.</p>}
      {query&&filtered.length===0&&<NativeState kind="empty" title="Tidak ada hasil di halaman ini" description="Ubah pencarian, folder, atau cek halaman lain." action="Hapus pencarian" onAction={()=>setSearch('')}/>}
      {!query&&filtered.length===0 && <NativeState kind="empty" title={ordered.length?'Tidak ada surat pada filter ini':'Belum ada surat pada register ini'}
        description={ordered.length?'Pilih folder lain untuk menampilkan surat.':'Catat surat masuk atau keluar untuk memulai.'} />}
      <ul className="files-rows" aria-label="Daftar surat">
        {filtered.map(item=><li key={item.id}><button type="button" className="files-row" onClick={()=>{setDetailId(item.id);setChange(undefined);setFailure('');setMessage('')}}>
          <span className="files-thumbnail" data-kind={item.direction}><FileGlyph type={item.direction}/></span>
          <span className="files-row-copy"><strong>{item.subject}</strong><small>{item.counterparty} · {item.reference}</small></span>
          <span className="files-row-end"><time dateTime={item.letterDate}>{shortDate.format(new Date(item.letterDate+'T12:00:00Z'))}</time>
            <small data-emphasis={item.status==='assigned'}>{labels[item.status]}</small></span>
          <FileGlyph type="chevron"/>
        </button></li>)}
      </ul>
      {page.next && <button className="files-text-button" type="button" disabled={busy} onClick={()=>move(page.next!)}>Surat berikutnya</button>}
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
    {error && <div className="register-state"><p role="alert">{error}</p><button type="button" onClick={refresh}><span className="office-refresh-label"><OfficeIcon name="refresh"/>Muat ulang pilihan PA</span></button></div>}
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
