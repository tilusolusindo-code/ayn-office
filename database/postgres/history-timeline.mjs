import assert from 'node:assert/strict'

export function chronologicalHistory(steps) {
  const copy=steps.map(step=>{
    assert.ok(/^\d+$/.test(String(step.at)),'Missing historical timestamp')
    return {...step,at:BigInt(step.at)}
  })
  copy.sort((a,b)=>a.at<b.at?-1:a.at>b.at?1:0)
  const sameTime=new Map()
  for(const step of copy) {
    // SQLite audit is only second-precision. Refuse to guess order within a scope
    // when a tie can affect a snapshot or a proof's permission at upload.
    if (!step.eventId&&!step.entryId) continue
    for(const [kind,id] of [['event',step.eventId],['entry',step.entryId]]) {
      if (!id) continue
      const key=JSON.stringify([step.workspace,kind,id])
      const prev=sameTime.get(key)
      if(prev?.at===step.at) {
        const incompatible=kind==='entry'||step.kind==='report-final'||prev.kind==='report-final'
        if(incompatible) throw Error('Ambiguous audit chronology; an authoritative order is required')
      }
      sameTime.set(key,{at:step.at,kind:step.kind})
    }
  }
  return copy
}
