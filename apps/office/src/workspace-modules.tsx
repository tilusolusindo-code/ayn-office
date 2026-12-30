import {v33CapabilitiesPath,v33CapabilitiesResponse} from '@ayn/contracts'
import {useOfficePage} from './office-page'
import { lazy,Suspense,useEffect,useRef,useState } from 'react'
import type { MouseEvent,ReactNode } from 'react'
import {mandateLabel} from './access-labels'
import type { AccessMandate,AccessSession } from './access-labels'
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
import { OfficeIcon } from './office-icon'
import type { OfficeIconName } from './office-icon'
import { OfficeSummary } from './office-summary'
import './office-workspace.css'
import './office-modules.css'
import './executive-slice.css'
import './native-workspace.css'
import './desk-workspace.css'
import './premium-shell.css'
import './final-visual-polish.css'
import './ayn-executive-design.css'
import {DeskMark,DeskPageHeader,DeskState} from './desk-system'
import {executiveReportId,executiveReportMandates} from './executive-report-model'
import type {ExecutiveDestination,ExecutiveTarget} from './executive-queue'
import {campaignMandates} from './v3-fixture-ui'
const ExecutiveReport=lazy(()=>import('./executive-report'))
const GisPanel=lazy(()=>import('./gis-panel'))
const v3FixturesEnabled=import.meta.env.DEV&&import.meta.env.VITE_AYN_V3_FIXTURES==='true'
const CampaignRegisterPanel=v3FixturesEnabled?lazy(()=>import('./campaign-register-panel')):null
const campaignId='campaign-register-title'
const nativeCampaignId='campaign-operations-title'
const CampaignRuntimePanel=lazy(()=>import('./campaign-runtime-panel'))

const groups=[
  {label:'Harian',detail:'Agenda, pekerjaan, dan kabar terbaru',items:[
    ['agenda-title','Agenda','Jadwal dan briefing','calendar'],
    ['access-notifications-title','Notifikasi','Pemberitahuan ruang kerja','bell'],
    ['team-office-title','Tugas tim','Penugasan dan progres','task'],
    ['approval-title','Persetujuan','Permintaan untuk ditinjau','approval'],
  ]},
  {label:'Operasional',detail:'Kegiatan dan administrasi kantor',items:[
    [executiveReportId,'Laporan eksekutif','Ringkasan berizin dan sumber angka','folder'],
    ...(v3FixturesEnabled?[[campaignId,'Operasi kampanye sintetis','Register kegiatan dan kunjungan','folder']] as const:[]),
    [nativeCampaignId,'Operasi kampanye','Register rencana, kegiatan dan realisasi','folder'],
    ['pora-title','PORA','Program dan kegiatan','folder'],
    ['gis-title','Peta wilayah','Lokasi dan wilayah kegiatan','pin'],
    ['finance-title','Keuangan','Kas dan anggaran','wallet'],
    ['reimbursement-title','Penggantian biaya','Pengajuan dan status','wallet'],
    ['secretariat-title','Sekretariat','Surat dan dokumen','folder'],
  ]},
  {label:'Pengelolaan',detail:'Konten, akses, dan preferensi',items:[
    ['cms-title','CMS','Konten website','screen'],
    ['invitation-title','Undangan','Akses anggota tim','invite'],
    ['push-demo-title','Pengaturan notifikasi','Preferensi perangkat','bell'],
    ['workspace-account','Profil dan pengaturan','Tema, sesi, dan pemasangan','person'],
  ]},
] as const
const settingsId='workspace-account'
const targets=groups.flatMap(group=>[...group.items])
const menu='workspace-menu'
function fromHash() {
  const hash=window.location.hash.slice(1)
  if (hash===menu) return menu
  if (hash==='access-title') return settingsId
  return targets.find(([id])=>hash===id)?.[0]??null
}
const primary=[
  [null,'Beranda','home'],
  ['agenda-title','Agenda','calendar'],
  ['team-office-title','Tugas','task'],
  ['approval-title','Persetujuan','approval'],
  [menu,'Menu','menu'],
] as const satisfies ReadonlyArray<readonly [string|null,string,OfficeIconName]>

export default function WorkspaceModules({session,focusOnMount,settings}:{session:AccessSession;focusOnMount:boolean;settings:(links:readonly string[])=>ReactNode}) {
  const content=useRef<HTMLDivElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const navStarted=useRef(false)
  const [navOwner]=useState(()=>crypto.randomUUID())
  const resumeScroll=useRef<number|undefined>(undefined)

  const [selected,setSelected]=useState(fromHash)
  const [drillTarget,setDrillTarget]=useState<(ExecutiveTarget&{to:ExecutiveDestination})>()
  const [links,setLinks]=useState<string[]>([])
  const active=selected && links.includes(selected) ? selected : null
  const menuOpen=selected===menu
  const inModule=Boolean(active)
  const showBack=inModule&&!primary.some(([id])=>id===active)
  const activeLabel=targets.find(([id])=>id===active)?.[1]
  const mandate=session.mandates[0]
  const scoped=session.mandates.filter(item=>item.workspaceId===mandate?.workspaceId)
  const agendaWorkspace=scoped.find(item=>!item.eventId&&!item.divisionId&&(item.role==='owner'||item.role==='assistant'))?.workspaceId
  const availableGis=session.mandates.some(m=>['owner','assistant','event_lead','division_lead','member'].includes(m.role))
  const finance=scoped.find(item=>item.role==='owner'||item.role==='treasurer')

  useEffect(()=>{
    const root=content.current
    if (!root) return
    function update() {
      const found=targets.filter(([id])=>root?.querySelector('#'+id)).map(([id])=>id)
      setLinks(old=>old.length===found.length&&old.every((id,index)=>id===found[index])?old:found)
    }
    function syncHash(event:Event) {
      if (['#main-content'].includes(window.location.hash)||window.location.hash.startsWith('#push=')) return
      navStarted.current=true
      if(event.type==='popstate'){
        const entry=window.history.state?.aynOffice
        resumeScroll.current=entry?.owner===navOwner&&typeof entry.scroll==='number'?Math.max(0,entry.scroll):0
      }
      setDrillTarget(undefined)
      setSelected(fromHash())
    }
    update()
    const observer=new MutationObserver(update)
    observer.observe(root,{childList:true,subtree:true})
    const previousRestoration=window.history.scrollRestoration
    window.history.scrollRestoration='manual'
    window.addEventListener('hashchange',syncHash)
    window.addEventListener('popstate',syncHash)
    return ()=>{
      observer.disconnect()
      window.removeEventListener('hashchange',syncHash)
      window.removeEventListener('popstate',syncHash)
      window.history.scrollRestoration=previousRestoration
    }
  },[navOwner])

  useEffect(()=>{
    if (!focusOnMount&&!navStarted.current&&!active) return
    const dest=active?content.current?.querySelector<HTMLElement>(active===settingsId?'#access-title':'#'+active):heading.current
    if (!dest) return
    dest.tabIndex=-1
    dest.focus({preventScroll:true})
    const top=resumeScroll.current??0
    resumeScroll.current=undefined
    window.scrollTo({top,behavior:'instant'})
  },[active,focusOnMount,menuOpen])

  function navigate(event:MouseEvent<HTMLAnchorElement>,id:string|null) {
    if (event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return
    event.preventDefault()
    setDrillTarget(undefined)
    openRoute(id)
  }

  function openRoute(id:string|null) {
    const fragment=id?'#'+id:''
    if (window.location.hash!==fragment) {
      const state=window.history.state
      const previous=state?.aynOffice
      window.history.replaceState({...state,aynOffice:{owner:navOwner,back:previous?.owner===navOwner&&previous.back===true,scroll:window.scrollY}},'')
      window.history.pushState({aynOffice:{owner:navOwner,back:true,scroll:0}},'',window.location.pathname+window.location.search+fragment)
    }
    resumeScroll.current=undefined
    navStarted.current=true
    setSelected(id===menu ? menu : targets.find(([key])=>key===id)?.[0]??null)
  }

  function drill(where:ExecutiveDestination,target:ExecutiveTarget) {
    if(!session.mandates.some(item=>item.id===target.mandateId)) return
    setDrillTarget({...target,to:where})
    openRoute(where)
  }

  function goBack() {
    setDrillTarget(undefined)
    const entry=window.history.state?.aynOffice
    if(entry?.owner===navOwner&&entry.back===true) {
      window.history.back()
      return
    }
    // A deep link may be the first page in an installed PWA. Never send it outside AYN Office.
    const fallback=inModule?menu:null
    window.history.replaceState(null,'',window.location.pathname+window.location.search+(fallback?'#'+fallback:''))
    navStarted.current=true
    resumeScroll.current=undefined
    setSelected(fallback)
  }

  return (
    <section className="workspace-modules executive-layout native-workspace" data-workbench={active||menuOpen?true:undefined} data-top-level={!showBack?true:undefined} aria-label="Ruang kerja">
      <nav className="executive-sidebar" aria-label="Navigasi desktop">
        <div className="executive-sidebar-brand" aria-label="AYN Office"><span aria-hidden="true">A</span><strong>AYN Office</strong></div>
        <a href={window.location.pathname} aria-current={!active&&!menuOpen?'page':undefined} onClick={event=>navigate(event,null)}><OfficeIcon name="home"/>Beranda</a>
        {groups.map(group=>{
          const items=group.items.filter(([id])=>links.includes(id))
          return items.length>0&&<div className="sidebar-group" key={group.label}><h3>{group.label}</h3>
            {items.map(([id,label,,icon])=><a key={id} href={'#'+id} aria-current={active===id?'page':undefined} onClick={event=>navigate(event,id)}><OfficeIcon name={icon}/>{label}</a>)}
          </div>
        })}
      </nav>
      <div className="executive-main" id="workspace-main-content" tabIndex={-1}>
      {showBack&&<div className="polish-subnav" aria-label={activeLabel??'Ruang kerja'}>
        <button type="button" onClick={goBack}><OfficeIcon name="back"/>Kembali</button>
      </div>}
      {!active&&!menuOpen&&<OfficeSummary mandate={mandate} agendaWorkspace={agendaWorkspace} finance={finance} go={navigate} heading={heading} links={links} />}
      {menuOpen&&<nav className="executive-menu desk-menu desk-theme" aria-labelledby="workspace-title">
        <header className="desk-page-header"><div><p className="desk-page-kicker">AYN Office</p><h1 ref={heading} tabIndex={-1} id="workspace-title">Ruang kerja</h1></div></header>
        {groups.map(group=>{
          const items=group.items.filter(([id])=>links.includes(id))
          return items.length>0&&<section className="desk-menu-group" key={group.label}><h2 className="desk-label desk-menu-label">{group.label}</h2><ul className="desk-worklist">
            {items.map(([id,label,caption,icon])=><li key={id}><a href={'#'+id} aria-label={label} onClick={event=>navigate(event,id)}><DeskMark name={icon}/><span><strong>{label}</strong><small>{caption}</small></span><OfficeIcon name="arrow"/></a></li>)}
          </ul></section>
        })}
      </nav>}
      <div ref={content} className="workspace-content desk-theme">
        <div id={settingsId} hidden={active!==settingsId} className="office-settings desk-page">
          <DeskPageHeader id="access-title" title="Profil dan pengaturan" kicker="Preferensi" icon="settings"/>
          {active===settingsId&&settings(links)}
        </div>
        <div hidden={active!=='access-notifications-title'}><AccessNotifications active={active==='access-notifications-title'}/></div>
        <div hidden={active!=='agenda-title'}><AgendaPanel session={session} active={active==='agenda-title'} /></div>
        <div hidden={active!=='team-office-title'}><TeamPanel key={drillTarget?.to==='team-office-title'?drillTarget.itemId:undefined} initialTarget={drillTarget?.to==='team-office-title'?drillTarget:undefined} mandates={session.mandates} active={active==='team-office-title'} /></div>
        <div hidden={active!=='approval-title'}><ApprovalPanel key={drillTarget?.to==='approval-title'?drillTarget.itemId:undefined} initialTarget={drillTarget?.to==='approval-title'?drillTarget:undefined} mandates={session.mandates} active={active==='approval-title'} openTask={target=>drill('team-office-title',target)} /></div>
        <div hidden={active!=='pora-title'}><PoraPanel mandates={session.mandates} active={active==='pora-title'}/></div>
        {executiveReportMandates(session.mandates).length>0&&<section hidden={active!==executiveReportId} className="agenda-panel office-module desk-page" aria-labelledby={executiveReportId}>
          <DeskPageHeader id={executiveReportId} title="Laporan eksekutif" kicker="Sumber data kantor" icon="folder"/>
          {active===executiveReportId&&<Suspense fallback={<DeskState kind="loading" title="Memuat laporan…"/>}>
            <ExecutiveReport mandates={session.mandates} go={navigate} drill={drill}/>
          </Suspense>}
        </section>}
        {CampaignRegisterPanel&&campaignMandates(session.mandates).length>0&&<section hidden={active!==campaignId} className="agenda-panel office-module desk-page" aria-labelledby={campaignId}>
          <DeskPageHeader id={campaignId} title="Operasi kampanye sintetis" kicker="Latihan lokal" icon="folder"/>
          {active===campaignId&&<Suspense fallback={<DeskState kind="loading" title="Memuat register…"/>}>
            <CampaignRegisterPanel mandates={session.mandates}/>
          </Suspense>}
        </section>}
        <CampaignNativeSlot mandates={scoped} active={active===nativeCampaignId}/>
        {availableGis&&<div hidden={active!=='gis-title'} className="agenda-panel office-module premium-map-route">
          <DeskPageHeader id="gis-title" title="Peta wilayah" kicker="Operasional" icon="pin"/>
          {active==='gis-title'&&<Suspense fallback={<DeskState kind="loading" title="Memuat peta…"/>}><GisPanel mandates={session.mandates}/></Suspense>}
        </div>}
        <div hidden={active!=='finance-title'}><FinancePanel mandates={session.mandates} active={active==='finance-title'} /></div>
        <div hidden={active!=='reimbursement-title'}><ReimbursementPanel mandates={session.mandates} active={active==='reimbursement-title'}/></div>
        <div hidden={active!=='secretariat-title'}><SecretariatPanel mandates={session.mandates} active={active==='secretariat-title'} /></div>
        <div hidden={active!=='cms-title'}><CmsPanel mandates={session.mandates} active={active==='cms-title'}/></div>
        <div hidden={active!=='invitation-title'}><InvitationPanel mandates={session.mandates} active={active==='invitation-title'}/></div>
        <div hidden={active!=='push-demo-title'}><PushDemoPanel /></div>
      </div>
      </div>
      <nav className="executive-bottom" aria-label="Navigasi utama mobile">
        {primary.filter(([id])=>!id||id===menu||links.includes(id)).map(([id,label,icon])=><a key={label}
          href={id?'#'+id:window.location.pathname+window.location.search}
          aria-current={(id===menu?menuOpen||Boolean(active&&!primary.some(([key])=>key===active)):id===null?!active&&!menuOpen:active===id)?'page':undefined}
          onClick={event=>navigate(event,id)}>
          <OfficeIcon name={icon}/>
          <span>{label}</span>
        </a>)}
      </nav>
    </section>
  )
}

function CampaignNativeSlot({mandates,active}:{mandates:readonly AccessMandate[];active:boolean}) {
  const eligible=mandates.filter(m=>!m.divisionId&&(!m.eventId&&(m.role==='owner'||m.role==='assistant')
    ||Boolean(m.eventId)&&m.role==='event_lead'))
  const preferred=eligible.find(m=>m.role==='owner')??eligible.find(m=>m.role==='assistant')??eligible[0]
  return preferred?<ScopedCampaignNativeSlot key={preferred.workspaceId} eligible={eligible} preferred={preferred} active={active}/>:null
}
function ScopedCampaignNativeSlot({eligible,preferred,active}:{
  eligible:readonly AccessMandate[];preferred:AccessMandate;active:boolean;
}) {
  const [selected,setSelected]=useState('')
  const mandate=eligible.find(m=>m.id===selected)??preferred
  const capability=useOfficePage(v33CapabilitiesPath(mandate.workspaceId)+'?'+new URLSearchParams({mandateId:mandate.id}),v33CapabilitiesResponse)
  if(capability.status===404||(!capability.loading&&!capability.page?.campaign))return null
  // The section label is not advertised for an unknown capability until permission is confirmed.
  if(!capability.page?.campaign&&!active)return null
  return <section hidden={!active} className="agenda-panel office-module desk-page" aria-labelledby={nativeCampaignId}>
    <DeskPageHeader id={nativeCampaignId} title="Operasi kampanye" kicker="Sumber data kantor" icon="folder"/>
    {active&&eligible.length>1&&<label>Mandat kampanye<select value={mandate.id} onChange={event=>setSelected(event.target.value)}>
      {eligible.map(item=><option key={item.id} value={item.id}>{mandateLabel(item)}</option>)}
    </select></label>}
    {active&&capability.loading?<DeskState kind="loading" title="Memeriksa izin kampanye…"/>:active&&capability.page?.campaign&&
      <Suspense fallback={<DeskState kind="loading" title="Memuat register…"/>}>
        <CampaignRuntimePanel key={mandate.id} mandate={mandate} enabled
          supportsPlanSupersession={capability.page.campaignPlanSupersession===true}
          supportsLocationBinding={capability.page.campaignLocationBinding===true}/>
      </Suspense>}
  </section>
}
