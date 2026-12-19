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

const targets=[
  ['agenda-title','Agenda'],['access-notifications-title','Notifikasi'],['team-office-title','Tugas tim'],
  ['approval-title','Persetujuan'],['pora-title','PORA'],['finance-title','Keuangan'],
  ['reimbursement-title','Penggantian biaya'],['secretariat-title','Sekretariat'],['cms-title','CMS'],
  ['invitation-title','Undangan'],['push-demo-title','Pengaturan notifikasi'],
] as const

export default function WorkspaceModules({session,focusOnMount}:{session:AccessSession;focusOnMount:boolean}) {
  const content=useRef<HTMLDivElement>(null)
  const heading=useRef<HTMLHeadingElement>(null)
  const [links,setLinks]=useState<(typeof targets)[number][]>([])
  useEffect(()=>{
    const root=content.current
    if (!root) return
    function update() {
      const active=targets.filter(([id])=>root?.querySelector('#'+id))
      setLinks(old=>old.length===active.length&&old.every(([id],index)=>id===active[index]?.[0])?old:active)
    }
    update()
    const observer=new MutationObserver(update)
    observer.observe(root,{childList:true,subtree:true})
    if (focusOnMount) heading.current?.focus({preventScroll:true})
    return ()=>observer.disconnect()
  },[focusOnMount])

  function focusModule(event:MouseEvent<HTMLAnchorElement>,id:string) {
    if (event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return
    const element=content.current?.querySelector<HTMLElement>('#'+id)
    if (!element) return
    element.tabIndex=-1
    element.focus({preventScroll:true})
  }

  return (
    <section className="workspace-modules" aria-labelledby="workspace-title">
      <nav className="workspace-nav" aria-labelledby="workspace-title">
        <h2 ref={heading} tabIndex={-1} id="workspace-title">Ruang kerja</h2>
        <p>Pilih bagian yang ingin kamu buka.</p>
        <ul className="workspace-shortcuts">
          {links.map(([id,label])=><li key={id}><a href={'#'+id} onClick={event=>focusModule(event,id)}>{label}</a></li>)}
        </ul>
      </nav>
      <div ref={content} className="workspace-content">
        <AccessNotifications />
        <AgendaPanel session={session} />
        <TeamPanel mandates={session.mandates} />
        <ApprovalPanel mandates={session.mandates} />
        <PoraPanel mandates={session.mandates} />
        <FinancePanel mandates={session.mandates} />
        <ReimbursementPanel mandates={session.mandates} />
        <SecretariatPanel mandates={session.mandates} />
        <CmsPanel mandates={session.mandates} />
        <InvitationPanel mandates={session.mandates} />
        <PushDemoPanel />
      </div>
    </section>
  )
}
