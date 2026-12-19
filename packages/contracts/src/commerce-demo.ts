import { z } from 'zod'

export const commerceDemoPath=(mandate:string)=>'/api/v1/commerce-demo/'+encodeURIComponent(mandate)
export const demoCatalog={
  badge:{label:'Pin acara sintetis',credits:15},
  booklet:{label:'Buku acara sintetis',credits:25},
  workshop:{label:'Tiket lokakarya sintetis',credits:40},
} as const
export const demoSku=z.enum(['badge','booklet','workshop'])
const id=z.uuid()
const credits=z.number().int().min(0).max(2000)
export const demoGift=z.strictObject({id,credits:z.union([z.literal(25),z.literal(50),z.literal(100)])})
const cartItem=z.strictObject({sku:demoSku,quantity:z.number().int().min(1).max(5)})
export const demoCheckout=z.strictObject({
  id,giftId:id.nullable(),
  items:z.array(cartItem).min(1).max(3).refine(items=>new Set(items.map(i=>i.sku)).size===items.length),
})
export const demoOrder=z.object({
  id,giftId:id.nullable(),total:credits,items:z.array(cartItem.extend({unitCredits:credits})).min(1).max(3),
})
export const demoDashboard=z.object({
  canIssue:z.boolean(),
  cards:z.array(z.object({id,initial:credits,balance:credits})).max(20),
  orders:z.array(demoOrder).max(20),
})
export type DemoCheckout=z.infer<typeof demoCheckout>
export type DemoGift=z.infer<typeof demoGift>
export type DemoOrder=z.infer<typeof demoOrder>
