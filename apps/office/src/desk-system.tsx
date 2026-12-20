import type {MouseEvent,ReactNode} from 'react'
import {OfficeIcon} from './office-icon'
import type {OfficeIconName} from './office-icon'

export type DeskNavigate=(event:MouseEvent<HTMLAnchorElement>,id:string)=>void

export function DeskLink({to,go,children,kind='text',ariaLabel}:{
  to:string;go:DeskNavigate;children:ReactNode;kind?:'text'|'contrast'|'row';ariaLabel?:string
}) {
  return <a href={'#'+to} className={'desk-link desk-link--'+kind} aria-label={ariaLabel} onClick={event=>go(event,to)}>
    {children}<OfficeIcon name="arrow"/>
  </a>
}

export function DeskSection({title,kicker,action,children,className=''}:{
  title:string;kicker?:string;action?:ReactNode;children:ReactNode;className?:string
}) {
  return <section className={'desk-section '+className} aria-label={title}>
    <header className="desk-section-heading"><div>{kicker&&<p className="desk-label">{kicker}</p>}<h2>{title}</h2></div>{action}</header>
    {children}
  </section>
}

export function DeskMark({name,tone='neutral'}:{name:OfficeIconName;tone?:'neutral'|'accent'|'soft'}) {
  return <span className="desk-mark" data-tone={tone}><OfficeIcon name={name}/></span>
}

export function DeskState({kind,title,detail,action,onAction}:{
  kind:'loading'|'empty'|'error';title:string;detail?:string;action?:string;onAction?:()=>void
}) {
  return <div className="desk-state" data-kind={kind} role={kind==='error'?'alert':kind==='loading'?'status':undefined}>
    <span aria-hidden="true" className="desk-state-mark"/>
    <div><p>{title}</p>{detail&&<small>{detail}</small>}</div>
    {action&&onAction&&<button type="button" onClick={onAction}>{action}</button>}
  </div>
}

export function DeskPageHeader({id,title,kicker,description,action,icon}:{
  id:string;title:string;kicker:string;description?:string;action?:ReactNode;icon:OfficeIconName
}) {
  return <header className="desk-page-header">
    <div className="desk-page-identity">
      <DeskMark name={icon} tone="accent"/>
      <div><p className="desk-page-kicker">{kicker}</p><h2 id={id}>{title}</h2>{description&&<p className="desk-page-description">{description}</p>}</div>
    </div>
    {action&&<div className="desk-page-actions">{action}</div>}
  </header>
}
