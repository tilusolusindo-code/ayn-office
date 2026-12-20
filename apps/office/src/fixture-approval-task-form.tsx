import {ApprovalTaskForm} from './approval-task-form'

export default function FixtureApprovalTaskForm({item,path}:{item:{version:number};path:string}) {
  return <ApprovalTaskForm item={item} path={path} simulation/>
}
