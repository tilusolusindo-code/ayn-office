import { useEffect,useRef,useState } from 'react'
import type { MouseEvent } from 'react'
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
import { OfficeSummary } from './office-summary'
import './office-workspace.css'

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
const menu='workspace-menu'
const fromHash=()=>window.location.hash==='#'+menu?menu:targets.find(([id])=>window.location.hash==='#'+id)?.[0]??null
const primary=[
  [null,'Beranda','M3 10l9-7 9 7v11H3zM9 21v-7h6v7'],
  ['agenda-title','Agenda','M4 5h16v16H4zM7 3v4m10-4v4M4 10h16'],
  ['team-office-title','Tugas','M4 4h16v16H4zM8 12l3 3 5-6'],
  ['approval-title','Persetujuan','M5 3h14v18H5zM8 8h8M8 12h8M8 16h5'],
  [menu,'Menu','M4 6h16M4 12h16M4 18h16'],
] as const

export default function WorkspaceModules({session,focusOnMount}:{session:AccessSession;focusOnMount:boolean}) {
  const content=useRef<HTMLDivElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const navStarted=useRef(false)
  const [selected,setSelected]=useState(fromHash)
  const [links,setLinks]=useState<string[]>([])
  const active=selected && links.includes(selected) ? selected : null
  const menuOpen=selected===menu
  const mandate=session.mandates[0]
  const scoped=session.mandates.filter(item=>item.workspaceId===mandate?.workspaceId)
  const agendaWorkspace=scoped.find(item=>!item.eventId&&!item.divisionId&&(item.role==='owner'||item.role==='assistant'))?.workspaceId
  const finance=scoped.find(item=>item.role==='owner'||item.role==='treasurer')

  useEffect(()=>{
    const root=content.current
    if (!root) return
    function update() {
      const found=targets.filter(([id])=>root?.querySelector('#'+id)).map(([id])=>id)
      setLinks(old=>old.length===found.length&&old.every((id,index)=>id===found[index])?old:found)
    }
    function syncHash() {
      if (['#main-content','#workspace-account','#access-title'].includes(window.location.hash)||window.location.hash.startsWith('#push=')) return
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
  },[active,focusOnMount,menuOpen])

  function navigate(event:MouseEvent<HTMLAnchorElement>,id:string|null) {
    if (event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return
    event.preventDefault()
    const fragment=id?'#'+id:''
    if (window.location.hash!==fragment) window.history.pushState(null,'',window.location.pathname+window.location.search+fragment)
    navStarted.current=true
    setSelected(id===menu ? menu : targets.find(([key])=>key===id)?.[0]??null)
  }

  return (
    <section className="workspace-modules executive-layout" aria-label="Ruang kerja">
      <nav className="executive-sidebar" aria-label="Navigasi desktop">
        <a href={window.location.pathname} aria-current={!active&&!menuOpen?'page':undefined} onClick={event=>navigate(event,null)}>Beranda</a>
        {groups.map(group=>{
          const items=group.items.filter(([id])=>links.includes(id))
          return items.length>0&&<div className="sidebar-group" key={group.label}><h3>{group.label}</h3>
            {items.map(([id,label])=><a key={id} href={'#'+id} aria-current={active===id?'page':undefined} onClick={event=>navigate(event,id)}>{label}</a>)}
          </div>
        })}
        <a href="#workspace-account" onClick={()=>{const account=document.querySelector<HTMLDetailsElement>('#workspace-account');if(account)account.open=true}}>Akun &amp; pemasangan</a>
      </nav>
      <div className="executive-main">
      {!active&&!menuOpen&&<OfficeSummary mandate={mandate} agendaWorkspace={agendaWorkspace} finance={finance} go={navigate} heading={heading} />}
      {menuOpen&&<nav className="executive-menu" aria-labelledby="workspace-title">
        <h1 ref={heading} tabIndex={-1} id="workspace-title">Ruang kerja</h1>
        {groups.map(group=>{
          const items=group.items.filter(([id])=>links.includes(id))
          return items.length>0&&<section key={group.label}><h3>{group.label}</h3><ul>
            {items.map(([id,label,caption])=><li key={id}><a href={'#'+id} aria-label={label} onClick={event=>navigate(event,id)}><strong>{label}</strong><small>{caption}</small></a></li>)}
          </ul></section>
        })}
        <a href="#workspace-account" onClick={()=>{const account=document.querySelector<HTMLDetailsElement>('#workspace-account');if(account)account.open=true}}>Akun &amp; pemasangan</a>
      </nav>}
      {active&&<nav className="workspace-return" aria-label="Navigasi modul">
        <a href={window.location.pathname+window.location.search} onClick={event=>navigate(event,null)}>
          <span aria-hidden="true">‹</span> Kembali ke ruang kerja
        </a>
      </nav>}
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
      </div>
      <nav className="executive-bottom" aria-label="Navigasi utama mobile">
        {primary.filter(([id])=>!id||id===menu||links.includes(id)).map(([id,label,path])=><a key={label}
          href={id?'#'+id:window.location.pathname+window.location.search}
          aria-current={(id===menu?menuOpen||Boolean(active&&!primary.some(([key])=>key===active)):id===null?!active&&!menuOpen:active===id)?'page':undefined}
          onClick={event=>navigate(event,id)}>
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>
          <span>{label}</span>
        </a>)}
      </nav>
    </section>
  )
}
