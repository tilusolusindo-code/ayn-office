import { useEffect,useRef,useState } from 'react'
import type { MouseEvent } from 'react'
import { roleNames } from './access-labels'
import type { AccessSession } from './access-labels'
import { AccessNotifications } from './access-notifications'
import { PushDemoPanel } from './push-demo-panel'
import { InvitationPanel } from './invitation-panel'
import { TeamPanel } from './team-panel'
import { ApprovalPanel } from './approval-panel'
import { PoraPanel } from './pora-panel'
import { FinancePanel } from './finance-panel'
import { ReimbursementPanel } from './reimbursement-panel'
import { SecretariatPanel } from './secretariat-panel'
import { CmsPanel } from './cms-panel'
import { AgendaPanel } from './agenda-panel'

const groups=[
  {label:'Harian',detail:'Agenda, pekerjaan, dan kabar terbaru',items:[
    ['agenda-title','Agenda','Jadwal dan briefing'],
    ['access-notifications-title','Notifikasi','Pemberitahuan ruang kerja'],
    ['team-office-title','Tugas tim','Penugasan dan progres'],
    ['approval-title','Persetujuan','Permintaan untuk ditinjau'],
  ]},
  {label:'Operasional',detail:'Kegiatan dan administrasi kantor',items:[
    ['pora-title','PORA','Program dan kegiatan'],
    ['finance-title','Keuangan','Kas dan anggaran'],
    ['reimbursement-title','Penggantian biaya','Pengajuan dan status'],
    ['secretariat-title','Sekretariat','Surat dan dokumen'],
  ]},
  {label:'Pengelolaan',detail:'Konten, akses, dan preferensi',items:[
    ['cms-title','CMS','Konten website'],
    ['invitation-title','Undangan','Akses anggota tim'],
    ['push-demo-title','Pengaturan notifikasi','Preferensi dan simulasi'],
  ]},
] as const
const targets=groups.flatMap(group=>[...group.items])
const fromHash=()=>targets.find(([id])=>window.location.hash==='#'+id)?.[0]??null

export default function WorkspaceModules({session,focusOnMount}:{session:AccessSession;focusOnMount:boolean}) {
  const content=useRef<HTMLDivElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const navStarted=useRef(false)
  const [selected,setSelected]=useState(fromHash)
  const [links,setLinks]=useState<string[]>([])
  const active=selected && links.includes(selected) ? selected : null
  const mandate=session.mandates[0]

  useEffect(()=>{
    const root=content.current
    if (!root) return
    function update() {
      const found=targets.filter(([id])=>root?.querySelector('#'+id)).map(([id])=>id)
      setLinks(old=>old.length===found.length&&old.every((id,index)=>id===found[index])?old:found)
    }
    function syncHash() {
      if (window.location.hash==='#main-content'||window.location.hash.startsWith('#push=')) return
      navStarted.current=true
      setSelected(fromHash())
    }
    update()
    const observer=new MutationObserver(update)
    observer.observe(root,{childList:true,subtree:true})
    window.addEventListener('hashchange',syncHash)
    window.addEventListener('popstate',syncHash)
    return ()=>{
      observer.disconnect()
      window.removeEventListener('hashchange',syncHash)
      window.removeEventListener('popstate',syncHash)
    }
  },[])

  useEffect(()=>{
    if (!focusOnMount&&!navStarted.current&&!active) return
    const dest=active?content.current?.querySelector<HTMLElement>('#'+active):heading.current
    if (!dest) return
    dest.tabIndex=-1
    dest.focus({preventScroll:true})
    window.scrollTo({top:0,behavior:'instant'})
  },[active,focusOnMount])

  function navigate(event:MouseEvent<HTMLAnchorElement>,id:typeof selected) {
    if (event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return
    event.preventDefault()
    const fragment=id?'#'+id:''
    if (window.location.hash!==fragment) window.history.pushState(null,'',window.location.pathname+window.location.search+fragment)
    navStarted.current=true
    setSelected(id)
  }

  return (
    <section className="workspace-modules" aria-label="Ruang kerja">
      {!active ? (
        <nav className="workspace-hub" aria-labelledby="workspace-title">
          <header className="hub-hero">
            <span className="hub-kicker">AYN OFFICE · PRIVAT</span>
            <h2 ref={heading} tabIndex={-1} id="workspace-title">Ruang kerja</h2>
            {mandate&&<p>{mandate.workspaceName} <span aria-hidden="true">·</span> {roleNames[mandate.role]}</p>}
          </header>
          {groups.map(group=>{
            const items=group.items.filter(([id])=>links.includes(id))
            return items.length>0&&(
              <div className="hub-group" key={group.label}>
                <h3>{group.label}</h3>
                <p>{group.detail}</p>
                <ul className="hub-grid">
                  {items.map(([id,label,caption])=><li key={id}>
                    <a href={'#'+id} aria-label={label} onClick={event=>navigate(event,id)}>
                      <span><strong>{label}</strong><small>{caption}</small></span>
                      <span aria-hidden="true" className="hub-chevron">›</span>
                    </a>
                  </li>)}
                </ul>
              </div>
            )
          })}
        </nav>
      ):(
        <nav className="workspace-return" aria-label="Navigasi modul">
          <a href={window.location.pathname+window.location.search} onClick={event=>navigate(event,null)}>
            <span aria-hidden="true">‹</span> Kembali ke ruang kerja
          </a>
        </nav>
      )}
      <div ref={content} className="workspace-content">
        <div hidden={active!=='access-notifications-title'}><AccessNotifications /></div>
        <div hidden={active!=='agenda-title'}><AgendaPanel session={session} /></div>
        <div hidden={active!=='team-office-title'}><TeamPanel mandates={session.mandates} /></div>
        <div hidden={active!=='approval-title'}><ApprovalPanel mandates={session.mandates} /></div>
        <div hidden={active!=='pora-title'}><PoraPanel mandates={session.mandates} /></div>
        <div hidden={active!=='finance-title'}><FinancePanel mandates={session.mandates} /></div>
        <div hidden={active!=='reimbursement-title'}><ReimbursementPanel mandates={session.mandates} /></div>
        <div hidden={active!=='secretariat-title'}><SecretariatPanel mandates={session.mandates} /></div>
        <div hidden={active!=='cms-title'}><CmsPanel mandates={session.mandates} /></div>
        <div hidden={active!=='invitation-title'}><InvitationPanel mandates={session.mandates} /></div>
        <div hidden={active!=='push-demo-title'}><PushDemoPanel /></div>
      </div>
    </section>
  )
}
