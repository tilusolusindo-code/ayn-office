import { z } from 'zod'

const workspace=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const event=z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const kind=z.enum(['activity','visit'])
const text=z.string().trim().min(1).max(160)
const instant=z.iso.datetime({precision:3}).refine(value=>
  Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString()===value)
const evidenceCode=z.enum(['activity_confirmed','minutes_verified'])
const status=z.enum(['planned','completed','cancelled'])
const commandIds={ entryId:z.uuid(),requestId:z.uuid() }
export const runtimeCampaignWorkspace=workspace
export const runtimeCampaignId=z.uuid()
export const runtimeCampaignCreate=z.strictObject({ id:runtimeCampaignId,eventId:event,name:text })
export const runtimeCampaignCommand=z.discriminatedUnion('action',[
  z.strictObject({ ...commandIds,action:z.literal('create'),expectedVersion:z.literal(0),kind,title:text,
    startsAt:instant,endsAt:instant }).refine(x=>x.startsAt<x.endsAt),
  z.strictObject({ ...commandIds,action:z.literal('cancel'),expectedVersion:z.literal(1) }),
  z.strictObject({ ...commandIds,action:z.literal('complete'),expectedVersion:z.literal(1),
    occurredAt:instant,evidenceCode:evidenceCode.nullable() }),
])
export const runtimeCampaignRegisterQuery=z.strictObject({
  from:z.iso.date(),toExclusive:z.iso.date(),kind:kind.optional(),status:status.optional(),
  afterAt:instant.optional(),afterId:z.uuid().optional(),
}).refine(q=>{
  const days=(Date.parse(q.toExclusive)-Date.parse(q.from))/86_400_000
  return days>=1 && days<=92 && (q.afterAt===undefined)===(q.afterId===undefined)
})
const version=z.union([z.literal(1),z.literal(2)])
export const runtimeCampaignDecision=z.strictObject({
  status:z.enum(['recorded','replayed','invalid_request','not_found','conflict']),version:version.nullable(),
}).refine(x=>(x.status==='recorded'||x.status==='replayed')===(x.version!==null))
export const runtimeCampaignCreateDecision=z.enum(['recorded','replayed','invalid_request','not_found','conflict'])
export const runtimeCampaignRegisterEntry=z.strictObject({
  id:z.uuid(),kind,title:text,status,startsAt:instant,endsAt:instant,version,
  actual:z.strictObject({occurredAt:instant,evidenceCode:evidenceCode.nullable()}).nullable(),
}).refine(x=>x.startsAt<x.endsAt && (x.status==='completed')===(x.actual!==null) &&
  (x.status==='planned')===(x.version===1))
export const runtimeCampaignRegisterPage=z.strictObject({
  id:runtimeCampaignId,eventId:event,name:text,timezone:z.literal('Asia/Jakarta'),
  entries:z.array(runtimeCampaignRegisterEntry).max(20),
  next:z.strictObject({afterAt:instant,afterId:z.uuid()}).nullable(),
})
