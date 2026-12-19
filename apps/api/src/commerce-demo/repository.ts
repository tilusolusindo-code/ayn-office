import { demoCatalog, demoDashboard, demoOrder } from '@ayn/contracts'
import type { DemoCheckout, DemoGift } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'

const actorScope=`WITH actor AS (
  SELECT m.* FROM sessions s JOIN identities i ON i.subject=s.subject JOIN active_mandates m ON m.subject=i.subject
  WHERE s.id_hash=?1 AND i.subject=?2 AND i.email=?3 AND m.id=?4 AND s.revoked_at IS NULL
    AND s.expires_at>unixepoch() AND m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL
)`
type OrderRow={id:string;giftId:string|null;total:number;itemsJson:string}
const columns='id,gift_id AS giftId,total,items_json AS itemsJson'
const order=(row:OrderRow)=>demoOrder.parse({id:row.id,giftId:row.giftId,total:row.total,items:JSON.parse(row.itemsJson)})

export function commerceDemoRepository(db:D1Database,identity:AccessIdentity,sessionHash:string,mandate:string) {
  const actor=[sessionHash,identity.subject,identity.email,mandate] as const
  const query=(sql:string)=>db.prepare(actorScope+sql)
  const role=()=>query('SELECT role FROM actor').bind(...actor).first<{role:string}>()
  return {
    async dashboard() {
      const [allowed,gifts,orders]=await db.batch([
        query('SELECT role FROM actor').bind(...actor),
        query(`SELECT g.id,g.credits AS initial,g.credits-COALESCE(
          (SELECT sum(o.total) FROM commerce_demo_orders o WHERE o.workspace_id=g.workspace_id AND o.gift_id=g.id),0) AS balance
          FROM actor a JOIN commerce_demo_gifts g ON g.workspace_id=a.workspace_id
          ORDER BY g.created_at DESC,g.id DESC LIMIT 20`).bind(...actor),
        query(`SELECT o.id,o.gift_id AS giftId,o.total,o.items_json AS itemsJson
          FROM actor a JOIN commerce_demo_orders o ON o.workspace_id=a.workspace_id
          ORDER BY o.created_at DESC,o.id DESC LIMIT 20`).bind(...actor),
      ])
      const permission=allowed?.results[0] as {role:string}|undefined
      if (!permission||!gifts||!orders) return null
      return demoDashboard.parse({canIssue:permission.role==='owner',cards:gifts.results,orders:(orders.results as OrderRow[]).map(order)})
    },
    async issue(input:DemoGift) {
      const args=[...actor,input.id,input.credits] as const
      const saved=await query(`INSERT INTO commerce_demo_gifts (workspace_id,id,credits,actor_mandate_id,created_at)
        SELECT a.workspace_id,?5,?6,a.id,unixepoch() FROM actor a WHERE a.role='owner'
        ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id`).bind(...args).first()
      if (saved) return 'created'
      const same=await query(`SELECT 1 FROM actor a JOIN commerce_demo_gifts g ON g.workspace_id=a.workspace_id
        WHERE a.role='owner' AND g.id=?5 AND g.credits=?6 AND g.actor_mandate_id=a.id`).bind(...args).first()
      if (same) return 'replayed'
      return (await role())?.role==='owner'?'conflict':'not_found'
    },
    async checkout(input:DemoCheckout) {
      const items=[...input.items].sort((a,b)=>a.sku.localeCompare(b.sku))
        .map(({sku,quantity})=>({sku,quantity,unitCredits:demoCatalog[sku].credits}))
      const total=items.reduce((sum,line)=>sum+line.quantity*line.unitCredits,0)
      const args=[...actor,input.id,input.giftId,JSON.stringify(items),total] as const
      const saved=await query(`INSERT INTO commerce_demo_orders (workspace_id,id,gift_id,items_json,total,actor_mandate_id,created_at)
        SELECT a.workspace_id,?5,?6,?7,?8,a.id,unixepoch() FROM actor a WHERE true
        ON CONFLICT(workspace_id,id) DO NOTHING RETURNING ${columns}`).bind(...args).first<OrderRow>()
      if (saved) return {state:'created' as const,order:order(saved)}
      const same=await query(`SELECT o.id,o.gift_id AS giftId,o.total,o.items_json AS itemsJson
        FROM actor a JOIN commerce_demo_orders o ON o.workspace_id=a.workspace_id
        WHERE o.id=?5 AND o.gift_id IS ?6 AND o.items_json=?7 AND o.total=?8 AND o.actor_mandate_id=a.id`).bind(...args).first<OrderRow>()
      if (same) return {state:'replayed' as const,order:order(same)}
      return {state:await role()?'conflict' as const:'not_found' as const}
    },
  }
}
