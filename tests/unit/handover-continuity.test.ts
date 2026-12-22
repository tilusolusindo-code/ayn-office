import {describe,expect,it} from 'vitest'
import {handoverContinuity} from '../../apps/office/src/handover-continuity'
type Entry=Parameters<typeof handoverContinuity>[0][number]
const row=(id:string,status:Entry['status'],replacesMandateId:string|null='synthetic-parent',expiresAt='2027-01-01T12:00:00.000Z'):Entry=>({
  id,status,replacesMandateId,expiresAt,role:'assistant',email:id+'@example.invalid',eventName:null,divisionName:null,
  issuedAt:'2027-01-01T09:00:00.000Z',membershipExpiresAt:'2027-01-08T12:00:00.000Z',
})
describe('handover continuity',()=>{
  it('separates regular invites and preserves server statuses',()=>{
    const entries=[row('regular','active',null),row('next','active'),row('accepted','accepted'),row('revoked','revoked'),row('expired','expired'),row('invalidated','invalidated')]
    expect(handoverContinuity(entries,'all')).toEqual({visible:entries,pending:1,accepted:1,closed:3})
    expect(handoverContinuity(entries,'handover').visible.map(item=>item.id)).toEqual(['next','accepted','revoked','expired','invalidated'])
  })
  it('orders waiting handovers by link expiry rather than mandate expiry',()=>{
    const later=row('later','active'),first=row('first','active','synthetic-parent','2027-01-01T10:00:00.000Z')
    const entries=[later,row('accepted','accepted'),first]
    expect(handoverContinuity(entries,'pending').visible).toEqual([first,later])
    expect(entries[0]).toBe(later)
  })
  it('shows nothing without server rows',()=>{
    expect(handoverContinuity([],'handover')).toEqual({visible:[],pending:0,accepted:0,closed:0})
  })
})
