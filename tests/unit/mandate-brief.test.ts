import {describe,expect,it} from 'vitest'
import {mandatesEndingWithin,summarizeMandates} from '../../apps/office/src/mandate-brief'
type Member=Parameters<typeof summarizeMandates>[0][number]
const now=Date.parse('2027-01-01T17:00:00.000Z')
const row=(id:string,days:number,role:Member['role']='member'):Member=>({id,role,email:id+'@example.invalid',
  eventName:null,divisionName:null,expiresAt:new Date(now+days*86_400_000).toISOString()})
describe('page-local organization mandate briefing',()=>{
  it('orders upcoming active deadlines and includes the exact boundary',()=>{
    const rows=[row('later',7),row('expired',-1),row('first',1),row('now',0),row('out',8)]
    expect(mandatesEndingWithin(rows,now,7).map(item=>item.id)).toEqual(['first','later'])
    expect(rows[0]?.id).toBe('later')
  })
  it('counts supplied roles and separates seven- and thirty-day deadlines',()=>{
    expect(summarizeMandates([row('short',5),row('long',30,'assistant'),row('beyond',31)],now))
      .toEqual({visible:3,week:1,month:2,byRole:[['member',2],['assistant',1]]})
    expect(summarizeMandates([],now)).toEqual({visible:0,week:0,month:0,byRole:[]})
  })
})
