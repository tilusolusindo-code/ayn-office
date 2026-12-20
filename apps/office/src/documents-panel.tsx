import { ArchiveAttachments } from './archive-attachments'
import { documentCreate, documentDetail, documentHistory, documentList, documentUpdate } from '@ayn/contracts'
import type { DocumentDetail, DocumentList } from '@ayn/contracts'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { useOfficePage } from './office-page'
import { DeskMark,DeskState } from './desk-system'
import { NativeSheet } from './native-ui'
import { useWorkspaceWide } from './workspace-sheet'

const categories = {
  general:'Umum', assignment_letter:'Surat tugas', committee_decree:'SK kepanitiaan', proposal:'Proposal',
  minutes:'Notulensi', receipt:'Kuitansi', budget:'RAB', event_report:'LPJ', certificate:'Sertifikat',
}
type Kind = DocumentList['entries'][number]['kind']
type Selection = {id:string;version?:number}

export function DocumentsPanel({ endpoint }: { endpoint:string }) {
  const wide=useWorkspaceWide()
  const [kind,setKind] = useState<Kind>('document')
  const [after,setAfter] = useState<string>()
  const [selection,setSelection] = useState<Selection>()
  const [newOpen,setNewOpen] = useState(false)
  const params = new URLSearchParams({kind})
  if (after) params.set('after',after)
  const {page,error,loading,refresh} = useOfficePage(endpoint + '?' + params,documentList)

  function navigate(next?:string) {
    setSelection(undefined)
    setAfter(next)
    refresh()
  }

  const detail=selection&&<DocumentViewer key={selection.id+':'+(selection.version??'latest')} endpoint={endpoint+'/'+selection.id}
    version={selection.version} onSelect={(version)=>setSelection({id:selection.id,version})}
    onClose={()=>setSelection(undefined)} onSaved={refresh} />
  return <section className="desk-document-center" aria-label="Pusat dokumen">
    <div className="desk-register-heading">
      <div><p className="desk-label">Arsip kantor</p><h3>Pusat dokumen</h3><p className="register-meta">Buka versi dokumen, kelola template, atau finalisasi sesuai mandat.</p></div>
      <div className="desk-toolbar"><button type="button" onClick={()=>navigate()}>Perbarui daftar</button>
      {page && !loading && <button type="button" className="agenda-primary" aria-expanded={newOpen} onClick={()=>{setSelection(undefined);setNewOpen(true)}}>
        {kind==='document'?'Buat dokumen':'Buat template'}
      </button>}</div>
    </div>
    <div className="desk-document-layout" data-reading={Boolean(selection)}>
      <div className="desk-record-panel">
        <div className="desk-register-switch" aria-label="Jenis arsip">
          <button type="button" aria-pressed={kind==='document'} onClick={()=>{setKind('document');setNewOpen(false);navigate()}}>Dokumen</button>
          <button type="button" aria-pressed={kind==='template'} onClick={()=>{setKind('template');setNewOpen(false);navigate()}}>Template</button>
        </div>
        {error && <DeskState kind="error" title="Daftar arsip belum dapat dimuat" detail={error} action="Muat ulang" onAction={refresh} />}
        {loading && <DeskState kind="loading" title="Memuat daftar arsip"/>}
        {page && !loading && <>
          {!page.entries.length && <DeskState kind="empty" title={kind==='document'?'Belum ada dokumen.':'Belum ada template.'} detail={kind==='document'?'Buat dokumen baru atau gunakan template.':'Simpan template untuk dokumen yang akan digunakan ulang.'} />}
          <ul className="register-native-list desk-worklist" aria-label={kind==='document'?'Daftar dokumen':'Daftar template'}>
            {page.entries.map((entry)=><li key={entry.id}><button type="button" className="register-native-row desk-document-row"
              aria-label={'Buka '+entry.title} aria-pressed={selection?.id===entry.id}
              onClick={()=>setSelection({id:entry.id})}>
              <DeskMark name="folder" tone={entry.confidentiality==='confidential'?'accent':'neutral'} />
              <span className="register-row-title"><strong>{entry.title}</strong><small>{categories[entry.category]} · {entry.confidentiality==='confidential'?'Rahasia':'Internal'} · Versi {entry.version}</small></span>
              <span className="desk-tag" data-tone={entry.status==='final'?'accent':undefined}>{entry.status==='final'?'Final':'Draf'}</span>
            </button></li>)}
          </ul>
          <div className="desk-toolbar">
            {after && <button type="button" onClick={()=>navigate()}>Halaman awal</button>}
            {page.next && <button type="button" onClick={()=>navigate(page.next!)}>Halaman berikutnya</button>}
          </div>
        </>}
      </div>
      {selection && (wide?detail:<NativeSheet open title="Detail dokumen" eyebrow="Pusat dokumen" onClose={()=>setSelection(undefined)}>{detail}</NativeSheet>)}
    </div>
    {page && <NativeSheet open={newOpen} title={kind==='document'?'Buat dokumen':'Buat template'} eyebrow="Pusat dokumen" onClose={()=>setNewOpen(false)}>
      <CreateDocument endpoint={endpoint} kind={kind} canRestrict={page.canRestrict}
        onCreated={(id)=>{setNewOpen(false);setAfter(undefined);setSelection({id});refresh()}} />
    </NativeSheet>}
  </section>
}

type Source = NonNullable<DocumentDetail['source']> & {confidentiality:DocumentDetail['confidentiality']}

function CreateDocument({ endpoint,kind,canRestrict,onCreated }: {
  endpoint:string;kind:Kind;canRestrict:boolean;onCreated:(id:string)=>void
}) {
  const [id] = useState(()=>crypto.randomUUID())
  const [fromTemplate,setFromTemplate] = useState(false)
  const [source,setSource] = useState<Source>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const data = {id,kind,category:form.get('category'),
      confidentiality:source?.confidentiality==='confidential'?'confidential':form.get('confidentiality')??'office'}
    const input = documentCreate.safeParse(fromTemplate
      ? {...data,source:source && {id:source.id,version:source.version}}
      : {...data,title:form.get('title'),content:form.get('content')})
    if (!input.success) { setError('Periksa jenis dan isi dokumen atau pilih template.');return }
    setBusy(true)
    setError('')
    try {
      const response = await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input.data)})
      if (response.ok) onCreated(id)
      else setError('Dokumen belum tersimpan. Periksa akses dan pilihan template.')
    } catch { setError('Penyimpanan belum terkonfirmasi. Coba lagi.') }
    finally { setBusy(false) }
  }

  return <form className="native-register-form" onSubmit={submit}>
    <fieldset className="agenda-fields" disabled={busy}>
      {kind==='document' && <label><input type="checkbox" checked={fromTemplate} onChange={(event)=>{setSource(undefined);setFromTemplate(event.target.checked)}} /> Gunakan template</label>}
      <label>Kategori dokumen<select name="category">{Object.entries(categories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      {canRestrict && (source?.confidentiality==='confidential'?<p>Dokumen dari template rahasia akan tersimpan sebagai rahasia.</p>
        :<label>Akses dokumen<select name="confidentiality"><option value="office">Internal pimpinan dan PA</option><option value="confidential">Rahasia, khusus pimpinan</option></select></label>)}
      {fromTemplate?<TemplatePicker endpoint={endpoint} source={source} onSelect={setSource} />:<>
        <label className="agenda-span">Judul dokumen<input name="title" maxLength={160} required /></label>
        <label className="agenda-span">Isi dokumen<textarea name="content" maxLength={5000} required rows={6} /></label>
      </>}
    </fieldset>
    <button type="submit" className="agenda-primary" disabled={busy||(fromTemplate&&!source)}>Simpan {kind==='document'?'dokumen':'template'}</button>
    {error && <p role="alert">{error}</p>}
  </form>
}

function TemplatePicker({ endpoint,source,onSelect }: {endpoint:string;source?:Source;onSelect:(source:Source)=>void}) {
  const [after,setAfter] = useState<string>()
  const {page,error,loading,refresh} = useOfficePage(endpoint+'?kind=template'+(after?'&after='+after:''),documentList)
  function move(next?:string) {setAfter(next);refresh()}
  return <div className="agenda-span">
    {loading && <p role="status">Memuat template…</p>}
    {error && <p role="alert">{error}</p>}
    {page && !loading && <>
      <label>Template sumber<select value={page.entries.some((item)=>item.id===source?.id)?source?.id:''} onChange={(event)=>{
        const template = page.entries.find(({id})=>id===event.target.value)
        if (template) onSelect(template)
      }}><option value="" disabled>Pilih template</option>{page.entries.map((entry)=><option key={entry.id} value={entry.id}>{entry.title} · Versi {entry.version}</option>)}</select></label>
      {source && <p>Versi sumber yang dipilih {source.version}</p>}
      {after && <button type="button" onClick={()=>move()}>Template halaman awal</button>}
      {page.next && <button type="button" onClick={()=>move(page.next!)}>Template berikutnya</button>}
    </>}
  </div>
}

function DocumentViewer({ endpoint,version,onSelect,onClose,onSaved }: {
  endpoint:string;version?:number;onSelect:(version?:number)=>void;onClose:()=>void;onSaved:()=>void
}) {
  const {page,loading,error,refresh} = useOfficePage(endpoint+(version?'?version='+version:''),documentDetail)
  const [busy,setBusy] = useState(false)
  const [confirm,setConfirm] = useState(false)
  const [failure,setFailure] = useState('')
  const [history,setHistory] = useState(false)
  async function change(event:FormEvent<HTMLFormElement>,finalize:boolean) {
    event.preventDefault()
    if (!page) return
    const fields = new FormData(event.currentTarget)
    const input = finalize ? {version:page.version} : documentUpdate.safeParse({version:page.version,...Object.fromEntries(fields)})
    if ('success' in input && !input.success) { setFailure('Periksa judul dan isi dokumen.');return }
    setFailure('')
    setBusy(true)
    try {
      const response = await fetch(endpoint+(finalize?'/finalize':''),{method:finalize?'POST':'PATCH',
        headers:{'Content-Type':'application/json'},body:JSON.stringify('success' in input?input.data:input)})
      if (response.ok) {setConfirm(false);setHistory(false);refresh();onSaved()}
      else setFailure('Perubahan belum tersimpan. Periksa versi dan akses terkini.')
    } catch {setFailure('Penyimpanan belum terkonfirmasi. Perbarui dokumen.')}
    finally {setBusy(false)}
  }

  async function downloadPdf(document:DocumentDetail) {
    setFailure('')
    setBusy(true)
    try {
      const response = await fetch(endpoint+'/pdf',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({version:document.version})})
      if (!response.ok || response.headers.get('Content-Type')!=='application/pdf') {
        setFailure(response.status===422?'Font PDF belum mendukung beberapa karakter dalam dokumen.':'Unduhan PDF gagal. Periksa akses dokumen.')
        return
      }
      const url = URL.createObjectURL(await response.blob())
      const link = window.document.createElement('a')
      link.href = url
      link.download = 'dokumen-v'+document.version+'.pdf'
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch {setFailure('Unduhan PDF gagal. Coba lagi.')}
    finally {setBusy(false)}
  }

  return <section className="desk-document-reading" aria-label="Detail dokumen">
    <div className="desk-toolbar">
      <button type="button" onClick={onClose}>Tutup detail</button>
      <button type="button" onClick={()=>{setConfirm(false);refresh()}} disabled={busy}>Perbarui dokumen</button>
      <button type="button" aria-expanded={history} onClick={()=>setHistory(!history)}>Riwayat versi</button>
      {version!==undefined && <button type="button" onClick={()=>onSelect()}>Buka versi terkini</button>}
    </div>
    {history && <History endpoint={endpoint+'/history'} onSelect={onSelect} />}
    {loading && <DeskState kind="loading" title="Memuat dokumen"/>}
    {error && <DeskState kind="error" title="Detail dokumen belum dapat dimuat" detail={error} action="Coba lagi" onAction={refresh} />}
    {failure && <p role="alert">{failure}</p>}
    {page && !loading && <>
      <header className="desk-document-metadata">
        <p className="desk-label">{categories[page.category]} · {page.confidentiality==='confidential'?'Rahasia':'Internal'}</p>
        <h4>{page.title}</h4>
        <p>Versi {page.version} · {page.status==='final'?'Final':page.kind==='document'?'Draf':'Template'}</p>
        {page.source && <p>Dibuat dari template versi {page.source.version}.</p>}
      </header>
      {page.canEdit && version===undefined ? <form className="native-register-form" key={page.version} onSubmit={(event)=>void change(event,false)}>
        <fieldset className="agenda-fields" disabled={busy}>
          <label className="agenda-span">Judul versi<input name="title" defaultValue={page.title} maxLength={160} required /></label>
          <label className="agenda-span">Isi versi<textarea name="content" defaultValue={page.content} maxLength={5000} rows={6} required /></label>
        </fieldset>
        <button type="submit" disabled={busy}>Simpan versi baru</button>
      </form> : <p className="desk-document-text">{page.content}</p>}
      {page.kind==='document' && <ArchiveAttachments endpoint={endpoint} version={page.version} />}
      {page.status==='final' && <button type="button" disabled={busy} onClick={()=>void downloadPdf(page)}>Unduh PDF</button>}
      {page.canFinalize && version===undefined && (confirm?<form onSubmit={(event)=>void change(event,true)}>
        <p>Versi yang terakhir tersimpan akan dikunci sebagai dokumen final.</p>
        <button type="submit" disabled={busy}>Ya, finalisasi dokumen</button>
        <button type="button" disabled={busy} onClick={()=>setConfirm(false)}>Batal</button>
      </form>:<button type="button" disabled={busy} onClick={()=>setConfirm(true)}>Finalisasi dokumen</button>)}
    </>}
  </section>
}

function History({ endpoint,onSelect }: {endpoint:string;onSelect:(version?:number)=>void}) {
  const [before,setBefore] = useState<number>()
  const {page,error,loading,refresh} = useOfficePage(endpoint+(before?'?before='+before:''),documentHistory)
  return <div>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Memuat riwayat…</p>}
    {page && !loading && <>
      <ul>{page.entries.map((entry)=><li key={entry.version}><button type="button" onClick={()=>onSelect(entry.version)}>
        Versi {entry.version} · {entry.title}{entry.status==='final'?' · Final':''}
      </button></li>)}</ul>
      {page.next && <button type="button" onClick={()=>{setBefore(page.next!);refresh()}}>Versi lebih lama</button>}
    </>}
  </div>
}
