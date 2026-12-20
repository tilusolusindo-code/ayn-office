import type { WorkerBindings } from '../env'
import type { QueryClient,TransactionClient } from '../access/postgres-delegation'
import { lockPushSubscription } from './postgres-repository'
import { pushSimulationEnabled } from './repository'
import type { DemoTransport } from './service'
import { webPushTransport } from './web-transport'

const queue='ayn_office.push_demo_deliveries'
const eligible='ayn_office.push_demo_eligible_events()'
const now='ayn_office.epoch_seconds()'
// Leave time for the 8-second provider request and a scheduling margin.
const minimumLeaseSeconds=10
type Delivery={device_id:string;event_id:string}
type Subscription={endpoint:string|null;p256dh:string|null;auth_key:string|null;
  expiration_ms:number|null;opted_in_at:string|null}
const subscriptionColumns='b.endpoint,b.p256dh,b.auth_key,b.expiration_ms::double precision AS expiration_ms,b.opted_in_at::text AS opted_in_at'
const sameSubscription=(sent:Subscription,current:Subscription|undefined)=>
  sent.endpoint===(current?.endpoint??null)&&sent.p256dh===(current?.p256dh??null)&&sent.auth_key===(current?.auth_key??null)
  &&sent.expiration_ms===(current?.expiration_ms??null)&&sent.opted_in_at===(current?.opted_in_at??null)
export async function runPostgresPushSimulation(db:QueryClient & TransactionClient,env:WorkerBindings,
  fixture:DemoTransport=async()=>202,network:typeof fetch=fetch) {
  if (!pushSimulationEnabled(env)) return
  const browser=webPushTransport(env,network)
  // In live mode, incomplete configuration or a closed window must not touch the queue.
  if (env.ENABLE_WEB_PUSH_TRANSPORT==='true'&&!browser) return
  await db.transaction(async tx=>{
    await tx.query(`DELETE FROM ayn_office.push_demo_devices WHERE id IN (SELECT id FROM ayn_office.push_demo_expired_devices LIMIT 100)`)
    await tx.query(`DELETE FROM ${queue} WHERE (device_id,event_id) IN (
      SELECT device_id,event_id FROM ${queue} WHERE expires_at<=${now}-86400 LIMIT 100 FOR UPDATE SKIP LOCKED)`)
    await tx.query(`UPDATE ${queue} SET state='cancelled',lease_id=NULL WHERE (device_id,event_id) IN (
      SELECT d.device_id,d.event_id FROM ${queue} d WHERE d.state IN ('pending','leased') AND
       (d.expires_at<=${now} OR NOT EXISTS(SELECT 1 FROM ${eligible} e WHERE e.device_id=d.device_id AND e.event_id=d.event_id))
      LIMIT 100 FOR UPDATE OF d SKIP LOCKED)`)
    await tx.query(`UPDATE ${queue} SET state='failed',lease_id=NULL WHERE (device_id,event_id) IN (
      SELECT device_id,event_id FROM ${queue} WHERE state='leased' AND attempts>=3 AND available_at<=${now}
      LIMIT 100 FOR UPDATE SKIP LOCKED)`)
    await tx.query(`INSERT INTO ${queue}(device_id,event_id,expires_at,available_at)
      SELECT e.device_id,e.event_id,e.created_at+86400,${now} FROM ${eligible} e
      WHERE NOT EXISTS(SELECT 1 FROM ${queue} d WHERE d.device_id=e.device_id AND d.event_id=e.event_id)
      ORDER BY e.created_at,e.event_id,e.device_id LIMIT 40 ON CONFLICT(device_id,event_id) DO NOTHING`)
  })
  const lease=crypto.randomUUID()
  const {rows}=await db.query<Delivery>(`WITH due AS (
    SELECT d.device_id,d.event_id FROM ${queue} d JOIN ${eligible} e USING(device_id,event_id)
    WHERE d.state IN ('pending','leased') AND d.expires_at>${now} AND d.available_at<=${now} AND d.attempts<3 AND NOT e.quiet_now
      AND ($2::integer = 1 OR NOT EXISTS (
        SELECT 1 FROM ayn_office.push_browser_subscriptions b WHERE b.device_id=d.device_id))
    ORDER BY d.available_at,d.device_id,d.event_id LIMIT 8 FOR UPDATE OF d SKIP LOCKED
  ) UPDATE ${queue} d SET state='leased',lease_id=$1,available_at=${now}+120,attempts=d.attempts+1
    FROM due WHERE d.device_id=due.device_id AND d.event_id=due.event_id RETURNING d.device_id,d.event_id`,[lease,browser ? 1 : 0])
  const selected='device_id=$1 AND event_id=$2 AND lease_id=$3'
  for (const item of rows) {
    const args=[item.device_id,item.event_id,lease]
    const fresh=(await db.query<Subscription&{tag:string;delivered_before_opt_in:boolean}>(`SELECT d.tag,${subscriptionColumns},
        COALESCE(e.created_at<b.opted_in_at,false) AS delivered_before_opt_in
      FROM ${queue} d JOIN ${eligible} e USING(device_id,event_id)
      LEFT JOIN ayn_office.push_browser_subscriptions b USING(device_id)
      WHERE d.device_id=$1 AND d.event_id=$2 AND d.lease_id=$3 AND d.state='leased'
        AND d.available_at>${now}+${minimumLeaseSeconds} AND d.expires_at>${now} AND NOT e.quiet_now`,args)).rows[0]
    // A browser subscription may have been added between the claim and the fresh read.
    if (!fresh||(fresh.endpoint&&!browser)) {
      await db.query(`UPDATE ${queue} SET lease_id=NULL,attempts=attempts-1,available_at=${now}+60,
        state=CASE WHEN expires_at>${now} AND EXISTS(SELECT 1 FROM ${eligible} e WHERE e.device_id=$1 AND e.event_id=$2)
          THEN 'pending' ELSE 'cancelled' END WHERE ${selected}`,args)
      continue
    }
    if (fresh.endpoint&&fresh.delivered_before_opt_in) {
      await db.query(`UPDATE ${queue} SET state='cancelled',lease_id=NULL WHERE ${selected}`,args)
      continue
    }
    let status=503
    try {
      status=fresh.endpoint&&fresh.p256dh&&fresh.auth_key&&browser
        ?fresh.expiration_ms!==null&&fresh.expiration_ms<=Date.now()?410:await browser({
          endpoint:fresh.endpoint,expirationTime:fresh.expiration_ms,keys:{p256dh:fresh.p256dh,auth:fresh.auth_key},
        },fresh.tag)
        :await fixture(item.device_id,{id:fresh.tag})
    } catch { /* Retry only under the bounded lease policy. */ }
    await db.transaction(async tx=>{
      await lockPushSubscription(tx,item.device_id)
      const current=(await tx.query<Subscription>(`SELECT ${subscriptionColumns}
        FROM ayn_office.push_browser_subscriptions b WHERE b.device_id=$1`,[item.device_id])).rows[0]
      if (!sameSubscription(fresh,current)) {
        // Never deliver an old event to the replacement subscription or apply an old provider receipt to it.
        await tx.query(`UPDATE ${queue} SET state='cancelled',lease_id=NULL WHERE ${selected}`,args)
      } else if (status===404||status===410) {
        await tx.query(`DELETE FROM ayn_office.push_demo_devices WHERE id=$1 AND EXISTS(SELECT 1 FROM ${queue} WHERE ${selected})`,args)
      } else {
        await tx.query(`UPDATE ${queue} SET lease_id=NULL,
          state=CASE WHEN $4=1 THEN 'accepted' WHEN $5=1 AND attempts<3 THEN 'pending' ELSE 'failed' END,
          receiver=CASE WHEN $4=1 THEN $6::text ELSE NULL END,
          available_at=${now}+CASE attempts WHEN 1 THEN 60 ELSE 300 END WHERE ${selected}`,
        [...args,+(status>=200&&status<300),+(status===408||status===429||status>=500),fresh.endpoint?'push_service':'fixture'])
      }
    })
  }
}
