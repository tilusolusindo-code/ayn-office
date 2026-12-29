import {z} from 'zod'

// Canvassing work management contract (PROPOSAL, CV-1). Aggregate activity only:
// no person, address, contact or support/vote inference. Status list must match
// apps/office/src/gis-canvassing.ts (checked by tests/unit/gis-canvassing-contract.test.ts).

export const canvassingStatus=z.enum(['belum','staf','siap_pimpinan','dikunjungi'])

export const canvassingAreaCode=z.string().regex(/^[0-9]{2}(\.[0-9]{2}){0,3}$/)

export const canvassingUnit=z.strictObject({
  areaCode:canvassingAreaCode,
  unit:z.string().trim().min(1).max(40),
  status:canvassingStatus,
  households:z.number().int().min(0).max(100_000),
  version:z.number().int().min(1),
}).refine(u=>(u.status==='belum')===(u.households===0),{
  message:'households must be 0 exactly when status is belum',
  path:['households'],
})

export const canvassingTransitionRequest=z.strictObject({
  areaCode:canvassingAreaCode,
  unit:z.string().trim().min(1).max(40),
  to:canvassingStatus,
  households:z.number().int().min(0).max(100_000).optional(),
  note:z.string().trim().min(1).max(120).optional(),
  expectedVersion:z.number().int().min(0),
  idempotencyKey:z.string().uuid(),
}).refine(r=>r.to==='belum'?(r.households===undefined||r.households===0):(r.households??0)>=1||r.households===undefined,{
  message:'households must be >= 1 when leaving belum, and 0 when returning to belum',
  path:['households'],
})

export const canvassingTransitionResult=z.strictObject({
  status:z.enum(['recorded','replayed','conflict','not_found','invalid_request','forbidden']),
  version:z.number().int().min(0).optional(),
})

export const canvassingSummary=z.strictObject({
  total:z.number().int().min(0),
  byStatus:z.record(canvassingStatus,z.number().int().min(0)),
  startedPct:z.number().min(0).max(100),
  visitedPct:z.number().min(0).max(100),
  households:z.number().int().min(0),
  areasWithoutActivity:z.number().int().min(0),
  disclaimer:z.literal('Mengukur aktivitas dan cakupan wilayah; bukan dukungan politik atau peluang menang.'),
})

export type CanvassingTransitionRequest=z.infer<typeof canvassingTransitionRequest>
