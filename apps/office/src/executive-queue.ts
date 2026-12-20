import type {ApprovalsPage,TeamTasksPage} from '@ayn/contracts'
import {taskNextAction} from './task-work-queue'

export type ExecutiveTarget={mandateId:string;itemId:string}
export type ExecutiveDestination='team-office-title'|'approval-title'
type Task=Pick<TeamTasksPage['entries'][number],'id'|'title'|'dueAt'|'status'|'allowedStatuses'|'canCheckItems'|'checklist'>
type Request=Pick<ApprovalsPage['entries'][number],'id'|'title'|'createdAt'|'status'|'reviewAvailable'|'allowedActions'>
export const executiveQueueLimit=4

export function executiveTaskQueue(entries:readonly Task[]) {
  return entries.flatMap(item=>{
    const label=taskNextAction(item)
    return label?[{id:item.id,title:item.title,date:item.dueAt,label}]:[]
  }).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date)||a.id.localeCompare(b.id)).slice(0,executiveQueueLimit)
}
export function executiveApprovalQueue(entries:readonly Request[]) {
  return entries.filter(item=>item.status==='pending'&&item.reviewAvailable&&
    item.allowedActions.some(action=>action==='approve'||action==='reject'))
    .map(item=>({id:item.id,title:item.title,date:item.createdAt,label:'Keputusan dibutuhkan'}))
    .sort((a,b)=>Date.parse(a.date)-Date.parse(b.date)||a.id.localeCompare(b.id)).slice(0,executiveQueueLimit)
}
