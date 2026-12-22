import { z } from 'zod'

export const pushDemoPath='/api/v1/push-demo'
export const pushDemoDevice=z.strictObject({deviceId:z.uuid()})
const minute=z.number().int().min(0).max(1439).nullable()
export const pushDemoPreferences=z.strictObject({
  access:z.boolean(),tasks:z.boolean(),approvals:z.boolean(),
  agenda:z.boolean().default(false),briefing:z.boolean().default(false),briefingAt:z.number().int().min(0).max(1439).default(480),
  quietStart:minute,quietEnd:minute,offsetMinutes:z.number().int().min(-720).max(840),
}).refine(p=>(p.quietStart===null)===(p.quietEnd===null)&&(p.quietStart===null||p.quietStart!==p.quietEnd))
export const pushDemoStatus=z.strictObject({enabled:z.boolean(),preferences:pushDemoPreferences})
export type PushDemoPreferences=z.infer<typeof pushDemoPreferences>
export const pushBrowserConfig=z.strictObject({publicKey:z.string().regex(/^[A-Za-z0-9_-]{87}$/),linked:z.boolean()})
export const pushBrowserSubscription=pushDemoDevice.extend({
  endpoint:z.string().max(1600),
  expirationTime:z.number().int().positive().max(8640000000000000).nullable(),
  keys:z.strictObject({p256dh:z.string().regex(/^[A-Za-z0-9_-]{87}$/),auth:z.string().regex(/^[A-Za-z0-9_-]{22}$/)}),
})
export type PushBrowserSubscription=z.infer<typeof pushBrowserSubscription>

export const pushClickQuery=z.strictObject({tag:z.string().regex(/^[a-f0-9]{32}$/)})
export const pushClickResult=z.strictObject({section:z.enum(['agenda','inbox'])})
