import { demoCatalog,demoDashboard,demoOrder } from '@ayn/contracts'
import type { DemoCheckout,DemoGift } from '@ayn/contracts'
import type { QueryClient } from '../access/postgres-delegation'
import type { commerceDemoRepository } from './repository'

const actor=`WITH actor AS (
  SELECT * FROM ayn_office.staging_actor()
  WHERE role IN ('owner','assistant') AND event_id IS NULL AND division_id IS NULL
)`
const columns='id,gift_id AS "giftId",total,items_json AS items'

export function postgresCommerce(db:QueryClient):ReturnType<typeof commerceDemoRepository> {
  const first=async <Row>(query:string,args:(string|number|null)[]=[])=>(await db.query<Row>(actor+query,args)).rows[0]??null
  const role=()=>first<{role:string}>(' SELECT role FROM actor')
  return {
    async dashboard() {
      const row=await first<{role:string;cards:unknown;orders:unknown}>(`
        , cards AS (
          SELECT g.id,g.credits AS initial,g.remaining AS balance,g.created_at
          FROM actor a JOIN ayn_office.commerce_demo_gifts g ON g.workspace_id=a.workspace_id
          ORDER BY g.created_at DESC,g.id COLLATE "C" DESC LIMIT 20
        ), orders AS (
          SELECT o.id,o.gift_id AS "giftId",o.total,o.items_json AS items,o.created_at
          FROM actor a JOIN ayn_office.commerce_demo_orders o ON o.workspace_id=a.workspace_id
          ORDER BY o.created_at DESC,o.id COLLATE "C" DESC LIMIT 20
        ) SELECT role,
          (SELECT COALESCE(jsonb_agg(to_jsonb(cards)-'created_at' ORDER BY created_at DESC,id COLLATE "C" DESC),'[]') FROM cards) AS cards,
          (SELECT COALESCE(jsonb_agg(to_jsonb(orders)-'created_at' ORDER BY created_at DESC,id COLLATE "C" DESC),'[]') FROM orders) AS orders
        FROM actor`)
      return row?demoDashboard.parse({canIssue:row.role==='owner',cards:row.cards,orders:row.orders}):null
    },
    async issue(input:DemoGift) {
      const args=[input.id,input.credits]
      const saved=await first(`INSERT INTO ayn_office.commerce_demo_gifts(workspace_id,id,credits,remaining,actor_mandate_id)
        SELECT a.workspace_id,$1,$2,$2,a.id FROM actor a WHERE a.role='owner'
        ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id`,args)
      if (saved) return 'created'
      const same=await first(`SELECT 1 FROM actor a JOIN ayn_office.commerce_demo_gifts g ON g.workspace_id=a.workspace_id
        WHERE a.role='owner' AND g.id=$1 AND g.credits=$2 AND g.actor_mandate_id=a.id`,args)
      return same?'replayed':(await role())?.role==='owner'?'conflict':'not_found'
    },
    async checkout(input:DemoCheckout) {
      const items=[...input.items].sort((a,b)=>a.sku.localeCompare(b.sku))
        .map(({sku,quantity})=>({sku,quantity,unitCredits:demoCatalog[sku].credits}))
      const total=items.reduce((sum,line)=>sum+line.quantity*line.unitCredits,0)
      const args=[input.id,input.giftId,JSON.stringify(items),total]
      try {
        const saved=await first(`INSERT INTO ayn_office.commerce_demo_orders(workspace_id,id,gift_id,items_json,total,actor_mandate_id)
          SELECT a.workspace_id,$1,$2,$3::text::jsonb,$4,a.id FROM actor a WHERE $2::text IS NULL OR EXISTS(
            SELECT 1 FROM ayn_office.commerce_demo_gifts g WHERE g.workspace_id=a.workspace_id AND g.id=$2)
          ON CONFLICT(workspace_id,id) DO NOTHING RETURNING ${columns}`,args)
        if (saved) return {state:'created',order:demoOrder.parse(saved)}
        const same=await first(`SELECT o.id,o.gift_id AS "giftId",o.total,o.items_json AS items
          FROM actor a JOIN ayn_office.commerce_demo_orders o ON o.workspace_id=a.workspace_id
          WHERE o.id=$1 AND o.gift_id IS NOT DISTINCT FROM $2 AND o.items_json=$3::text::jsonb AND o.total=$4 AND o.actor_mandate_id=a.id`,args)
        if (same) return {state:'replayed',order:demoOrder.parse(same)}
        return {state:await role()?'conflict':'not_found'}
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code==='PZ001') return {state:'conflict'}
        throw error
      }
    },
  }
}
