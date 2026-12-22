import type {ReactNode} from 'react'
import {OfficeIcon} from './office-icon'
import type {OfficeIconName} from './office-icon'
import {WorkspaceDetail} from './workspace-sheet'

type StateKind='loading'|'empty'|'error'
const stateIcon:Record<StateKind,OfficeIconName>={loading:'calendar',empty:'folder',error:'bell'}

export function NativeState({kind,title,description,action,onAction}:{
  kind:StateKind;title:string;description?:string;action?:string;onAction?:()=>void
}) {
  return <div className="native-state" data-kind={kind} role={kind==='loading'?'status':kind==='error'?'alert':undefined}>
    <span className="native-state-icon"><OfficeIcon name={stateIcon[kind]}/></span>
    <div><p className="native-state-title">{title}</p>{description&&<p className="native-state-copy">{description}</p>}</div>
    {action&&onAction&&<button type="button" className="native-secondary" onClick={onAction}>{action}</button>}
  </div>
}

export function NativeSheet({open,onClose,title,eyebrow,description,children}:{
  open:boolean;onClose:()=>void;title:string;eyebrow?:string;description?:string;children:ReactNode
}) {
  if(!open) return null
  return <WorkspaceDetail title={title} context={eyebrow} description={description} onClose={onClose}>{children}</WorkspaceDetail>
}
