import {describe,expect,it} from 'vitest'
import {executiveApprovalQueue,executiveTaskQueue} from '../../apps/office/src/executive-queue'

describe('executive action queue',()=>{
  it('uses allowed task transitions, puts earliest first, caps results and omits fields outside the row',()=>{
    type Task=Parameters<typeof executiveTaskQueue>[0][number]
    const base:Task={id:'0',title:'Sintetis',dueAt:'2027-01-01T00:00:00Z',status:'assigned',
      allowedStatuses:['in_progress'],canCheckItems:false,checklist:[]}
    const rows=Array.from({length:5},(_,index)=>({...base,id:String(index+1),dueAt:'2027-01-0'+(5-index)+'T00:00:00Z',description:'Not part of queue'}))
    const result=executiveTaskQueue([{...base,id:'blocked',allowedStatuses:[]},...rows])
    expect(result.map(item=>item.id)).toEqual(['5','4','3','2'])
    expect(Object.keys(result[0]!).sort()).toEqual(['date','id','label','title'])
  })
  it('only queues pending, reviewable records with approve or reject permission',()=>{
    type Request=Parameters<typeof executiveApprovalQueue>[0][number]
    const base:Request={id:'allowed',title:'Synthetic',createdAt:'2027-01-01T00:00:00Z',status:'pending',
      reviewAvailable:true,allowedActions:['reject']}
    expect(executiveApprovalQueue([base,{...base,id:'unavailable',reviewAvailable:false},
      {...base,id:'own',allowedActions:['withdraw']},{...base,id:'final',status:'approved'}]).map(item=>item.id)).toEqual(['allowed'])
  })
})
