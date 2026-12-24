import {OfficeIcon} from './office-icon'
import { ArchiveAttachments } from './archive-attachments'
import { documentCreate, documentDetail, documentHistory, documentList, documentUpdate } from '@ayn/contracts'
import type { DocumentDetail, DocumentList } from '@ayn/contracts'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useOfficePage } from './office-page'
import {exactSourceMetadata,sourceHistoryPath} from './document-provenance'
import {findSavedDocumentText} from './document-text-search'
import {compareDocumentVersions,exactVersion} from './document-version-diff'
import type {DocumentSource} from './document-provenance'
import { DeskState } from './desk-system'
import { NativeSheet } from './native-ui'
import { useWorkspaceWide } from './workspace-sheet'

const categories = {
  general:'Umum', assignment_letter:'Surat tugas', committee_decree:'SK kepanitiaan', proposal:'Proposal',
  minutes:'Notulensi', receipt:'Kuitansi', budget:'RAB', event_report:'LPJ', certificate:'Sertifikat',
}
type Kind = DocumentList['entries'][number]['kind']
type Selection = {id:string;version?:number;focusVersion?:boolean}

const glyphs = {
  folder:'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  file:'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6',
  mail:'M3 5h18v14H3zM3 6l9 7 9-7',
  incoming:'M7 6v11h11M7 17l10-10',
  outgoing:'M7 7h10v10M17 7 7 17',
  task:'M8 4h8v4H8zM8 6H5v15h14V6h-3M8 14l2 2 5-5',
  refresh:'M20 10a8 8 0 1 0-1 7m1-13v6h-6',
  plus:'M12 5v14M5 12h14',
  chevron:'m9 6 6 6-6 6',
  search:'m15 15 4 4M16 11a5 5 0 1 1-10 0 5 5 0 0 1 10 0z',
  lock:'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3',
} as const
export function FileGlyph({type}:{type:keyof typeof glyphs}) {
  return <svg className="files-glyph" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={glyphs[type]}/></svg>
}

export function archiveSearchKey(value:string) {
  return value.normalize('NFKC').trim().toLocaleLowerCase('id')
}

export function ArchiveSearch({value,onChange,label}:{value:string;onChange:(value:string)=>void;label:string}) {
  return <div className="files-list-search" role="search" aria-label={label}>
    <label className="files-search-field"><FileGlyph type="search"/><span className="sr-only">{label}</span>
      <input type="search" value={value} onChange={event=>onChange(event.target.value)} placeholder={label} maxLength={160}/>
    </label>
    <small className="files-search-scope">Hanya halaman ini</small>
  </div>
}

export function DocumentsPanel({ endpoint }: { endpoint:string }) {
  const wide=useWorkspaceWide()
  const [kind,setKind] = useState<Kind>('document')
  const [after,setAfter] = useState<string>()
  const [selection,setSelection] = useState<Selection>()
  const [newOpen,setNewOpen] = useState(false)
  const [search,setSearch] = useState('')
  const [category,setCategory] = useState('')
  const [status,setStatus] = useState('')
  const params = new URLSearchParams({kind})
  if (after) params.set('after',after)
  const {page,error,loading,refresh} = useOfficePage(endpoint + '?' + params,documentList)

  function navigate(next?:string) {
    setSelection(undefined)
    setAfter(next)
    refresh()
  }

  const query=archiveSearchKey(search)
  const filtered=Boolean(query||category||status)
  const entries=page?.entries.filter(entry=>
    (!category||entry.category===category)&&(!status||entry.status===status)
      &&(!query||[entry.title,categories[entry.category]].some(value=>archiveSearchKey(value).includes(query))))??[]

  function resetFilters() { setSearch('');setCategory('');setStatus('') }

  function setArchiveKind(next:Kind) {
    if (kind===next) return
    setKind(next);resetFilters();setNewOpen(false);navigate()
  }
  const label=kind==='document'?'Cari dokumen':'Cari template'

  const detail=selection&&<DocumentViewer key={selection.id+':'+(selection.version??'latest')} documentId={selection.id} kind={kind} collectionEndpoint={endpoint}
    version={selection.version} focusVersion={selection.focusVersion} onSelect={(version)=>setSelection({id:selection.id,version,focusVersion:true})}
    onClose={()=>setSelection(undefined)} onSaved={refresh} />
  return <section className="files-browse" aria-label="Pusat dokumen">
    <div className="files-toolbar">
      <h3>Arsip kantor</h3>
      <button className="files-icon-button" type="button" aria-label="Perbarui daftar" onClick={()=>navigate()}><OfficeIcon name="refresh"/></button>
      {page && !loading && <button type="button" className="agenda-primary files-primary" aria-expanded={newOpen} onClick={()=>{setSelection(undefined);setNewOpen(true)}}>
        <FileGlyph type="plus"/>{kind==='document'?'Buat dokumen':'Buat template'}
      </button>}
    </div>
    <div className="files-folder-strip" role="group" aria-label="Jenis arsip">
      <button type="button" aria-pressed={kind==='document'} onClick={()=>setArchiveKind('document')}><FileGlyph type="folder"/>Dokumen</button>
      <button type="button" aria-pressed={kind==='template'} onClick={()=>setArchiveKind('template')}><FileGlyph type="folder"/>Template</button>
    </div>
    <div className="desk-document-layout" data-reading={Boolean(selection)}>
      <div className="files-list-pane">
        {error && <DeskState kind="error" title="Daftar arsip belum dapat dimuat" detail={error} action="Muat ulang" onAction={refresh} />}
        {loading && <DeskState kind="loading" title="Memuat daftar arsip"/>}
        {page && !loading && <>
          <ArchiveSearch label={label} value={search} onChange={setSearch}/>
          {page.entries.length>0&&<div className="desk-toolbar" role="group" aria-label="Filter arsip pada halaman ini">
            <label>Kategori arsip<select value={category} onChange={event=>{setSelection(undefined);setCategory(event.target.value)}}>
              <option value="">Semua kategori</option>
              {Object.entries(categories).map(([key,name])=><option key={key} value={key}>{name}</option>)}
            </select></label>
            {kind==='document'&&<label>Status arsip<select value={status} onChange={event=>{setSelection(undefined);setStatus(event.target.value)}}>
              <option value="">Semua status</option><option value="draft">Draf</option><option value="final">Final</option>
            </select></label>}
            {(category||status)&&<button className="files-text-button" type="button" onClick={resetFilters}>Reset filter arsip</button>}
          </div>}
          {filtered&&entries.length>0&&<p className="files-search-scope" role="status">{entries.length} hasil di halaman ini.</p>}
          {filtered&&entries.length===0&&<DeskState kind="empty" title="Tidak ada hasil di halaman ini"
            detail={after||page.next?'Cek halaman lain atau sesuaikan pencarian dan filter.':'Sesuaikan pencarian dan filter.'}
            action={category||status?'Hapus pencarian dan filter':'Hapus pencarian'} onAction={resetFilters}/>}
          {!filtered&&!page.entries.length && <DeskState kind="empty" title={kind==='document'?'Belum ada dokumen.':'Belum ada template.'} detail={kind==='document'?'Buat dokumen baru atau gunakan template.':'Simpan template untuk dokumen yang akan digunakan ulang.'} />}
          {entries.length>0&&<ul className="files-rows" aria-label={kind==='document'?'Daftar dokumen':'Daftar template'}>
            {entries.map((entry)=><li key={entry.id}><button type="button" className="files-row"
              aria-label={'Buka '+entry.title} aria-pressed={selection?.id===entry.id} onClick={()=>setSelection({id:entry.id})}>
              <span className="files-thumbnail" data-kind={entry.confidentiality}><FileGlyph type={entry.confidentiality==='confidential'?'lock':'file'}/></span>
              <span className="files-row-copy"><strong>{entry.title}</strong><small>{categories[entry.category]} · Versi {entry.version}</small></span>
              <span className="files-row-end"><small data-emphasis={entry.status==='final'}>{entry.status==='final'?'Final':'Draf'}</small></span>
              <FileGlyph type="chevron"/>
            </button></li>)}
          </ul>}
          <div className="desk-toolbar">
            {after && <button className="files-text-button" type="button" onClick={()=>navigate()}>Halaman awal</button>}
            {page.next && <button className="files-text-button" type="button" onClick={()=>navigate(page.next!)}>Halaman berikutnya</button>}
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
  return <div className="agenda-span files-template-picker">
    {loading && <DeskState kind="loading" title="Memuat template"/>}
    {error && <DeskState kind="error" title="Template belum dapat dimuat" detail={error} action="Coba lagi" onAction={refresh}/>}
    {page && !loading && <>
      {!page.entries.length&&<DeskState kind="empty" title="Tidak ada template yang tersedia."/>}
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

function DocumentViewer({ documentId,kind,collectionEndpoint,version,focusVersion,onSelect,onClose,onSaved }: {
  documentId:string;kind:Kind;collectionEndpoint:string;version?:number;focusVersion?:boolean;onSelect:(version?:number)=>void;onClose:()=>void;onSaved:()=>void
}) {
  const endpoint=collectionEndpoint+'/'+documentId
  const {page:received,loading,error,refresh} = useOfficePage(endpoint+(version?'?version='+version:''),documentDetail)
  const page=received&&exactVersion(received,{id:documentId,kind},version??received.version)
  const detailError=error||(!loading&&received&&!page?'Respons tidak cocok dengan arsip atau versi yang dipilih.':'')
  const [busy,setBusy] = useState(false)
  const [confirm,setConfirm] = useState(false)
  const [failure,setFailure] = useState('')
  const [notice,setNotice] = useState('')
  const [history,setHistory] = useState(false)
  const heading=useRef<HTMLHeadingElement>(null)
  const moveFocus=useRef(focusVersion)
  const pdfRequest=useRef<AbortController|null>(null)
  useEffect(()=>()=>{
    pdfRequest.current?.abort()
    pdfRequest.current=null
  },[])
  useEffect(()=>{
    if(loading||!page||!moveFocus.current)return
    heading.current?.focus()
    moveFocus.current=false
  },[loading,page])
  async function change(event:FormEvent<HTMLFormElement>,finalize:boolean) {
    event.preventDefault()
    if (!page) return
    const fields = new FormData(event.currentTarget)
    const input = finalize ? {version:page.version} : documentUpdate.safeParse({version:page.version,...Object.fromEntries(fields)})
    if ('success' in input && !input.success) { setFailure('Periksa judul dan isi dokumen.');return }
    setFailure('')
    setNotice('')
    setBusy(true)
    try {
      const response = await fetch(endpoint+(finalize?'/finalize':''),{method:finalize?'POST':'PATCH',
        headers:{'Content-Type':'application/json'},body:JSON.stringify('success' in input?input.data:input)})
      if (response.ok) {
        setConfirm(false);setHistory(false)
        setNotice(finalize?'Dokumen difinalisasi dan dikunci. Unduh PDF tersedia di bawah.':'Versi baru tersimpan sebagai draf. Untuk mengunci dokumen, gulir ke bawah lalu pilih Finalisasi dokumen.')
        refresh();onSaved()
      }
      else setFailure('Perubahan belum tersimpan. Periksa versi dan akses terkini.')
    } catch {setFailure('Penyimpanan belum terkonfirmasi. Perbarui dokumen.')}
    finally {setBusy(false)}
  }

  async function downloadPdf(document:DocumentDetail) {
    if(pdfRequest.current)return
    const controller=new AbortController()
    pdfRequest.current=controller
    setFailure('')
    setBusy(true)
    try {
      const response = await fetch(endpoint+'/pdf',{method:'POST',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({version:document.version})})
      if(controller.signal.aborted)return
      if (!response.ok || response.headers.get('Content-Type')!=='application/pdf') {
        setFailure(response.status===422?'Font PDF belum mendukung beberapa karakter dalam dokumen.':'Unduhan PDF gagal. Periksa akses dokumen.')
        return
      }
      const bytes=await response.blob()
      if(controller.signal.aborted)return
      const url = URL.createObjectURL(bytes)
      const link = window.document.createElement('a')
      link.href = url
      link.download = 'dokumen-v'+document.version+'.pdf'
      link.click()
      window.setTimeout(()=>URL.revokeObjectURL(url),1000)
    } catch {
      if(!controller.signal.aborted)setFailure('Unduhan PDF gagal. Coba lagi.')
    } finally {
      if(pdfRequest.current===controller){
        pdfRequest.current=null
        setBusy(false)
      }
    }
  }

  return <section className="desk-document-reading files-reader" aria-label="Detail dokumen">
    <div className="desk-toolbar files-reader-actions">
      <button className="files-text-button" type="button" onClick={onClose}>Tutup detail</button>
      <button className="files-icon-button" type="button" aria-label="Perbarui dokumen" onClick={()=>{setConfirm(false);refresh()}} disabled={busy}><OfficeIcon name="refresh"/></button>
      <button className="files-text-button" type="button" aria-expanded={history} onClick={()=>setHistory(!history)}>Riwayat versi</button>
      {version!==undefined && <button type="button" onClick={()=>onSelect()}>Buka versi terkini</button>}
    </div>
    {history&&page&&!loading&&<History key={page.id+':'+page.version} endpoint={endpoint} document={page} onSelect={onSelect}/>}
    {loading && <DeskState kind="loading" title="Memuat dokumen"/>}
    {detailError && <DeskState kind="error" title="Detail dokumen belum dapat dimuat" detail={detailError} action="Coba lagi" onAction={()=>{setConfirm(false);refresh()}} />}
    {failure && <p role="alert">{failure}</p>}
    {notice && <p className="desk-document-notice" role="status">{notice}</p>}
    {page && !loading && <>
      <header className="desk-document-metadata">
        <p className="desk-label">{categories[page.category]} · {page.confidentiality==='confidential'?'Rahasia':'Internal'}</p>
        <h4 ref={heading} tabIndex={focusVersion?-1:undefined}>{page.title}</h4>
        <p>Versi {page.version} · {page.status==='final'?'Final':page.kind==='document'?'Draf':'Template'}</p>
        {page.kind==='document'&&page.source&&<TemplateProvenance key={page.source.id+':'+page.source.version} source={page.source} endpoint={collectionEndpoint}/>}
      </header>
      <DocumentTextFind key={page.id+':'+page.version} text={page.content} version={page.version}/>
      {page.canEdit && version===undefined ? <form className="native-register-form" key={page.version} onSubmit={(event)=>void change(event,false)}>
        <fieldset className="agenda-fields" disabled={busy}>
          <label className="agenda-span">Judul versi<input name="title" defaultValue={page.title} maxLength={160} required /></label>
          <label className="agenda-span">Isi versi<textarea name="content" defaultValue={page.content} maxLength={5000} rows={6} required /></label>
        </fieldset>
        <button className="agenda-primary" type="submit" disabled={busy}>Simpan versi baru</button>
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

function DocumentTextFind({text,version}:{text:string;version:number}) {
  const [open,setOpen]=useState(false)
  const [query,setQuery]=useState('')
  const result=open?findSavedDocumentText(text,query):undefined
  return <section aria-label="Pencarian isi dokumen">
    <button className="files-text-button" type="button" aria-expanded={open} onClick={()=>{setOpen(!open);setQuery('')}}>
      <FileGlyph type="search"/> {open?'Tutup pencarian isi':'Cari di isi dokumen'}
    </button>
    {open&&<div>
      <label>Cari teks tersimpan<input type="search" autoComplete="off" value={query} onChange={event=>setQuery(event.target.value)} maxLength={100}/></label>
      <p className="files-search-scope">Isi tersimpan versi {version} saja; tidak termasuk perubahan yang belum disimpan atau lampiran.</p>
      {query.trim()&&result&&<>
        <p className="files-search-scope" role="status">{result.total===0?'Teks tidak ditemukan.':
          result.total+' cocok'+(result.entries.length<result.total?' · menampilkan '+result.entries.length:'')+'.'}</p>
        {result.entries.length>0&&<ol aria-label="Hasil pencarian isi">
          {result.entries.map((item,index)=><li key={index}><small>Baris {item.line}</small>
            <p className="desk-document-text">{item.left}<mark>{item.match}</mark>{item.right}</p></li>)}
        </ol>}
      </>}
    </div>}
  </section>
}

function TemplateProvenance({source,endpoint}:{source:DocumentSource;endpoint:string}) {
  const [open,setOpen]=useState(false)
  const path=sourceHistoryPath(endpoint,source)
  return <div>
    <p>Dibuat dari template versi {source.version}.</p>
    {path&&<button className="files-text-button" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
      {open?'Tutup sumber template':'Periksa sumber template'}
    </button>}
    {open&&path&&<TemplateVersionMetadata path={path} version={source.version}/>}
  </div>
}

function TemplateVersionMetadata({path,version}:{path:string;version:number}) {
  const {page,loading,error,refresh}=useOfficePage(path,documentHistory)
  if (loading) return <DeskState kind="loading" title="Memeriksa sumber template"/>
  const record=error?undefined:exactSourceMetadata(page,version)
  if (!record) return <DeskState kind="error" title="Versi sumber tidak tersedia atau tidak dapat diakses"
    action="Coba lagi" onAction={refresh}/>
  return <div className="desk-document-text">
    <strong>{record.title}</strong>
    <p>Versi {record.version} · <time dateTime={record.createdAt}>{new Date(record.createdAt).toLocaleDateString('id-ID')}</time></p>
  </div>
}

function History({endpoint,document,onSelect}:{endpoint:string;document:DocumentDetail;onSelect:(version?:number)=>void}) {
  const [cursors,setCursors] = useState<(number|undefined)[]>([undefined])
  const [compare,setCompare]=useState<number>()
  const before=cursors.at(-1)
  const {page,error,loading,refresh} = useOfficePage(endpoint+'/history'+(before?'?before='+before:''),documentHistory)

  function move(next?:number) {
    setCompare(undefined)
    setCursors(items=>next===undefined?items.slice(0,-1):[...items,next])
    refresh()
  }
  return <div>
    {error && <DeskState kind="error" title="Riwayat belum dapat dimuat" detail={error} action="Coba lagi" onAction={refresh}/>}
    {loading && <DeskState kind="loading" title="Memuat riwayat"/>}
    {page && !loading && <>
      {!page.entries.length&&<DeskState kind="empty" title="Belum ada riwayat versi."/>}
      <ul className="files-history">{page.entries.map((entry)=><li key={entry.version}>
        <button className="files-text-button" type="button" onClick={()=>onSelect(entry.version)}>
          Versi {entry.version} · {entry.title}{entry.status==='final'?' · Final':''}
        </button>
        {document.version!==entry.version&&<button className="files-text-button" type="button"
          aria-expanded={compare===entry.version} onClick={()=>setCompare(compare===entry.version?undefined:entry.version)}>
          {compare===entry.version?'Tutup perbandingan':'Bandingkan versi '+entry.version}
        </button>}
      </li>)}</ul>
      {(before!==undefined||page.next!==null)&&<nav className="desk-toolbar" aria-label="Halaman riwayat versi">
        {before!==undefined&&<button type="button" onClick={()=>move()}>Versi lebih baru</button>}
        {page.next!==null&&<button type="button" onClick={()=>{if(page.next!==null)move(page.next)}}>Versi lebih lama</button>}
      </nav>}
    </>}
    {compare!==undefined&&<VersionComparison key={compare} endpoint={endpoint} identity={document} first={document.version} second={compare}/>}
  </div>
}

function VersionComparison({endpoint,identity,first,second}:{
  endpoint:string;identity:Pick<DocumentDetail,'id'|'kind'>;first:number;second:number
}) {
  const older=Math.min(first,second),newer=Math.max(first,second)
  const a=useOfficePage(endpoint+'?version='+older,documentDetail)
  const b=useOfficePage(endpoint+'?version='+newer,documentDetail)
  if(a.loading||b.loading) return <DeskState kind="loading" title="Memeriksa kedua versi"/>
  const old=a.error?undefined:exactVersion(a.page,identity,older)
  const next=b.error?undefined:exactVersion(b.page,identity,newer)
  if(!old||!next) return <DeskState kind="error" title="Kedua versi tidak dapat dibandingkan"
    detail="Versi tidak tersedia atau tidak dapat diakses." action="Coba lagi" onAction={()=>{a.refresh();b.refresh()}}/>
  const result=compareDocumentVersions(old.content,next.content)
  if(!result) return <DeskState kind="empty" title="Isi versi melebihi batas perbandingan"/>
  const {rows,added,removed,approximate}=result
  return <section aria-label="Perbandingan versi dokumen">
    <h5>Versi {older} ke versi {newer}</h5>
    <p className="files-search-scope">Hanya isi tersimpan. Perubahan yang belum disimpan dan lampiran tidak ikut.</p>
    {old.title!==next.title&&<p>Judul berubah: <del>{old.title}</del> → <ins>{next.title}</ins></p>}
    {!added&&!removed&&<p>Isi kedua versi sama.</p>}
    {Boolean(added||removed)&&<p role="status">{approximate?`Blok lama: ${removed} baris · blok baru: ${added} baris.`:`${added} baris ditambahkan, ${removed} baris dihapus.`}</p>}
    {approximate&&<p className="files-search-scope">Perubahan panjang ditampilkan sebagai satu blok, bukan pencocokan baris terperinci.</p>}
    {rows.length<added+removed&&<p className="files-search-scope">Menampilkan {rows.length} dari {added+removed} baris pada hasil.</p>}
    {rows.length>0&&<ol aria-label="Perubahan isi versi">{rows.map(row=><li key={row.kind+row.line} className="desk-document-text">
      <small>{approximate?(row.kind==='added'?'Blok baru':'Blok lama'):(row.kind==='added'?'Ditambahkan':'Dihapus')} · baris {row.line}</small>
      <p>{row.kind==='added'?<ins>{row.text||'(baris kosong)'}</ins>:<del>{row.text||'(baris kosong)'}</del>}</p>
    </li>)}</ol>}
  </section>
}
