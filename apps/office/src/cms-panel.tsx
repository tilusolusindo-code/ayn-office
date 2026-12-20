import {DeskPageHeader,DeskState} from './desk-system'
import './desk-admin.css'
import './premium-operations.css'
import { OfficeIcon } from './office-icon'
import { NativeSheet } from './native-ui'
import { cmsCreate, cmsDecision, cmsEdit, cmsPage, cmsPath, commerceDemoPath, publicSnapshot } from '@ayn/contracts'
import type { CmsPage } from '@ayn/contracts'
import { useRef, useState } from 'react'
import { mandateLabel } from './access-labels'
import type { AccessMandate } from './access-labels'
import { CommerceDemo } from './commerce-demo'
import { useOfficePage } from './office-page'

type Draft= CmsPage['entries'][number]
const labels={draft:'Draf',in_review:'Menunggu persetujuan',changes_requested:'Perlu revisi',approved:'Disetujui, belum terbit'}

export function CmsPanel({mandates,active}:{mandates:AccessMandate[];active:boolean}) {
  const [selected,setSelected]=useState('')
  const available=mandates.filter(({role,eventId,divisionId})=>(role==='owner'||role==='assistant')&&!eventId&&!divisionId)
  const mandate=available.find(({id})=>id===selected)??available[0]
  if (!mandate) return null
  return <section className="agenda-panel office-module desk-page desk-admin native-ops" aria-labelledby="cms-title">
    <DeskPageHeader id="cms-title" title="CMS Website" kicker="Meja redaksi" icon="screen"/>
    {active && <>
      {available.length>1 && <label className="native-ops-scope">Mandat CMS<select value={mandate.id} onChange={e=>setSelected(e.target.value)}>
        {available.map(item=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
      </select></label>}
      <Drafts key={mandate.id} endpoint={cmsPath(mandate.id)} commerceEndpoint={commerceDemoPath(mandate.id)} />
    </>}
  </section>
}

function Drafts({endpoint,commerceEndpoint}:{endpoint:string;commerceEndpoint:string}) {
  const [tab,setTab]=useState<'drafts'|'demo'>('drafts')
  const [reading,setReading]=useState<string>()
  const [after,setAfter]=useState<string>()
  const {page,loading,error,refresh}=useOfficePage(endpoint+(after?'?'+new URLSearchParams({after}):''),cmsPage)
  const pending=useRef(false)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [creating,setCreating]=useState(false)
  const [draftId,setDraftId]=useState(()=>crypto.randomUUID())
  const [editing,setEditing]=useState<string>()
  const [returning,setReturning]=useState<string>()
  const resetActions=()=>{setEditing(undefined);setReturning(undefined)}
  const move=(next?:string)=>{resetActions();setAfter(next);refresh()}

  async function save(path:string,method:string,body:object) {
    if (pending.current) return false
    pending.current=true
    setBusy(true)
    setMessage('')
    try {
      const result=await fetch(path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
      if (!result.ok) {
        setMessage(result.status===409?'Perubahan bentrok. Periksa versi terbaru atau gunakan slug lain.':'Perubahan tidak tersimpan. Periksa isi dan akses mandat.')
        if (result.status===409) move(after)
        return false
      }
      setMessage('Perubahan tersimpan.')
      return true
    } catch {
      setMessage('Hasil penyimpanan belum pasti. Periksa daftar sebelum mencoba lagi.')
      return false
    } finally {
      pending.current=false
      setBusy(false)
    }
  }

  function fields(title='',content='') {
    return <>
      <label>Judul<input name="title" required maxLength={120} defaultValue={title} /></label>
      <label>Isi konten<textarea name="content" required maxLength={4000} defaultValue={content} /></label>
    </>
  }
  async function approve(item:Draft) {
    if (await save(endpoint+'/'+item.id+'/decision','POST',{version:item.version,decision:'approve'})) {setReading(undefined);move(after)}
  }

  async function exportDemo(item:Draft) {
    if (pending.current) return
    pending.current=true
    setBusy(true)
    setMessage('')
    let link:string|undefined
    try {
      const response=await fetch(endpoint+'/'+item.id+'/export-demo',{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({version:item.version})})
      if (!response.ok) throw new Error('Export unavailable')
      const result=publicSnapshot.parse(await response.json())
      link=URL.createObjectURL(new Blob([JSON.stringify(result,null,2)],{type:'application/json'}))
      const anchor=document.createElement('a')
      anchor.href=link
      anchor.download='ayn-snapshot-'+result.slug+'.json'
      anchor.click()
      setMessage('Snapshot demo diunduh. Belum ada publikasi.')
    } catch {
      setMessage('Snapshot demo tidak dapat diunduh. Periksa status konten dan izin.')
    } finally {
      if (link) {
        const url=link
        window.setTimeout(()=>URL.revokeObjectURL(url),1000)
      }
      pending.current=false
      setBusy(false)
    }
  }

  return <>
    {page?.demoEnabled && <div className="native-ops-tabs" role="group" aria-label="Bagian CMS">
      <button type="button" aria-pressed={tab==='drafts'} onClick={()=>setTab('drafts')}><OfficeIcon name="screen"/> Naskah</button>
      <button type="button" aria-pressed={tab==='demo'} onClick={()=>setTab('demo')}><OfficeIcon name="wallet"/> Perdagangan demo</button>
    </div>}
    {tab==='demo'&&page?.demoEnabled&&<CommerceDemo endpoint={commerceEndpoint} />}
    <div className="native-ops-body" hidden={tab!=='drafts'}>
    {!creating&&!editing&&!returning&&!reading&&message&&<p role="status">{message}</p>}
    {loading&&<DeskState kind="loading" title="Memuat draf…"/>}
    {error&&<DeskState kind="error" title="Daftar naskah belum tersedia" detail={error} action="Coba lagi" onAction={refresh}/>}
    <div className="native-ops-toolbar"><h3>Daftar naskah</h3>
    {page?.canCreate && <button type="button" className="agenda-primary" disabled={busy||loading} onClick={()=>{setMessage('');setCreating(true)}}>Buat draf CMS</button>}
    </div>
    {page?.canCreate && <NativeSheet open={creating} title="Draf baru" onClose={()=>{if(!busy){setCreating(false);setMessage('')}}}>
    <form className="agenda-editor native-ops-form" onSubmit={async e=>{
      e.preventDefault()
      const form=e.currentTarget
      const input=cmsCreate.safeParse({id:draftId,...Object.fromEntries(new FormData(form))})
      if (!input.success) {setMessage('Periksa slug, judul, dan isi draf.');return}
      if (await save(endpoint,'POST',input.data)) {form.reset();setDraftId(crypto.randomUUID());setCreating(false);move()}
    }}>
      {message && <p role="status">{message}</p>}
      <label>Slug<input name="slug" required minLength={2} maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" placeholder="contoh-berita" /></label>
      {fields()}
      <button className="agenda-primary" disabled={busy||loading} type="submit">Simpan draf CMS</button>
    </form>
    </NativeSheet>}
    {!loading&&page?.entries.length===0&&<DeskState kind="empty" title="Belum ada draf."/>}
    {!loading&&!!page?.entries.length&&<div className="native-ops-list">{page.entries.map(item=><article key={item.id} className="desk-admin-row">
      <button type="button" className="native-ops-row" onClick={()=>setReading(item.id)} aria-label={'Baca '+item.title}>
        <span className="native-ops-icon"><OfficeIcon name="screen"/></span>
        <span className="native-ops-row-copy"><strong>{item.title}</strong><small>{item.slug} · Versi {item.version}</small></span>
        <span className="native-ops-status" data-accent={item.status==='in_review'}>{labels[item.status]}</span><OfficeIcon name="arrow"/>
      </button>
      <NativeSheet open={reading===item.id} title={item.title} eyebrow={labels[item.status]} onClose={()=>setReading(undefined)}>
        <div className="native-ops-detail">
          <p className="desk-admin-meta">{item.slug} · Versi {item.version}</p>
          <p className="native-ops-prose">{item.content}</p>
          {item.reason && <p>Catatan revisi: {item.reason}</p>}
          {item.canDecide && <small>Keputusan tidak menerbitkan naskah.</small>}
          {message&&<p role="status">{message}</p>}
          <div className="native-ops-toolbar">
            {page?.canExport && item.status==='approved' && <button type="button" disabled={busy} onClick={()=>void exportDemo(item)}>Unduh snapshot demo</button>}
            {item.canEdit && <button type="button" disabled={busy} onClick={()=>{setReading(undefined);setEditing(item.id);setReturning(undefined)}}>Ubah draf</button>}
            {item.canSubmit && editing!==item.id && <button type="button" className="agenda-primary" disabled={busy} onClick={async()=>{
              if (await save(endpoint+'/'+item.id+'/submit','POST',{version:item.version})) {setReading(undefined);move(after)}
            }}>Ajukan peninjauan</button>}
            {item.canDecide && <>
              <button type="button" className="agenda-primary" disabled={busy} onClick={()=>void approve(item)}>Setujui tanpa menerbitkan</button>
              <button type="button" disabled={busy} onClick={()=>{setReading(undefined);setReturning(item.id);setEditing(undefined)}}>Minta revisi</button>
            </>}
          </div>
        </div>
      </NativeSheet>
      {item.canEdit && editing===item.id && <NativeSheet open title="Ubah draf" eyebrow="CMS Website" description={item.title} onClose={()=>{if(!busy)resetActions()}}><form className="agenda-editor native-ops-form" onSubmit={async e=>{
        e.preventDefault()
        const input=cmsEdit.safeParse({version:item.version,...Object.fromEntries(new FormData(e.currentTarget))})
        if (!input.success) {setMessage('Periksa judul dan isi draf.');return}
        if (await save(endpoint+'/'+item.id,'PATCH',input.data)) move(after)
      }}>
        {message&&<p role="status">{message}</p>}
        {fields(item.title,item.content)}
        <button disabled={busy}>Simpan revisi</button>
        <button type="button" onClick={resetActions}>Batal</button>
      </form></NativeSheet>}
      {item.canDecide && returning===item.id && <NativeSheet open title="Minta revisi" eyebrow="CMS Website" description={item.title} onClose={()=>{if(!busy)resetActions()}}><form className="agenda-editor native-ops-form" onSubmit={async e=>{
        e.preventDefault()
        const input=cmsDecision.safeParse({version:item.version,decision:'request_changes',reason:new FormData(e.currentTarget).get('reason')})
        if (!input.success) {setMessage('Isi alasan revisi.');return}
        if (await save(endpoint+'/'+item.id+'/decision','POST',input.data)) move(after)
      }}>
        {message&&<p role="status">{message}</p>}
        <label>Alasan revisi<textarea name="reason" required maxLength={500} /></label>
        <button disabled={busy}>Kembalikan untuk revisi</button>
        <button type="button" onClick={resetActions}>Batal</button>
      </form></NativeSheet>}
    </article>)}</div>}
    {after && <button type="button" disabled={busy||loading} onClick={()=>move()}>Halaman pertama CMS</button>}
    {page?.next && <button type="button" disabled={busy||loading} onClick={()=>move(page.next??undefined)}>Halaman selanjutnya CMS</button>}
    </div>
  </>
}
