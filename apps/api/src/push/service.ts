import type { WorkerBindings } from '../env'
import { pushSimulationEnabled } from './repository'
import { webPushTransport } from './web-transport'

type Payload={id:string}
export type DemoTransport=(deviceId:string,payload:Payload)=>Promise<number>
// No network call by default. A simulated 202 is not provider or device delivery.
const localTransport:DemoTransport=async()=>202

export async function runScheduledPushSimulation(env:WorkerBindings,transport:DemoTransport=localTransport,network:typeof fetch=fetch) {
  if (!pushSimulationEnabled(env)||!env.DB) return
  const db=env.DB
  const browserTransport=webPushTransport(env,network)
  await db.batch([
    db.prepare(`DELETE FROM push_demo_devices WHERE rowid IN (
      SELECT d.rowid FROM push_demo_devices d JOIN sessions s ON s.id_hash=d.session_id_hash
      WHERE s.revoked_at IS NOT NULL OR s.expires_at<=unixepoch() LIMIT 100)`),
    db.prepare(`DELETE FROM push_demo_deliveries WHERE rowid IN (
      SELECT rowid FROM push_demo_deliveries WHERE expires_at<=unixepoch()-86400 LIMIT 100)`),
    db.prepare(`UPDATE push_demo_deliveries SET state='cancelled',lease_id=NULL WHERE rowid IN (
      SELECT d.rowid FROM push_demo_deliveries d WHERE d.state IN ('pending','leased') AND
        (d.expires_at<=unixepoch() OR NOT EXISTS(SELECT 1 FROM push_demo_eligible_events e
          WHERE e.device_id=d.device_id AND e.event_id=d.event_id)) LIMIT 100)`),
    db.prepare(`UPDATE push_demo_deliveries SET state='failed',lease_id=NULL WHERE rowid IN (
      SELECT rowid FROM push_demo_deliveries WHERE state='leased' AND attempts>=3 AND available_at<=unixepoch() LIMIT 100)`),
    db.prepare(`INSERT INTO push_demo_deliveries(device_id,event_id,expires_at,available_at)
      SELECT e.device_id,e.event_id,e.created_at+86400,unixepoch() FROM push_demo_eligible_events e
      WHERE NOT EXISTS(SELECT 1 FROM push_demo_deliveries d WHERE d.device_id=e.device_id AND d.event_id=e.event_id)
      ORDER BY e.created_at,e.event_id,e.device_id LIMIT 40
      ON CONFLICT(device_id,event_id) DO NOTHING`),
  ])
  const lease=crypto.randomUUID()
  const claimed=await db.prepare(`UPDATE push_demo_deliveries SET state='leased',lease_id=?1,available_at=unixepoch()+120,attempts=attempts+1
    WHERE rowid IN (SELECT d.rowid FROM push_demo_deliveries d JOIN push_demo_eligible_events e
      ON e.device_id=d.device_id AND e.event_id=d.event_id
      WHERE d.state IN ('pending','leased') AND d.expires_at>unixepoch() AND d.available_at<=unixepoch()
        AND d.attempts<3 AND e.quiet_now=0 ORDER BY d.available_at,d.rowid LIMIT 8)
    RETURNING device_id,event_id`).bind(lease).all<{device_id:string;event_id:string}>()
  for (const item of claimed.results) {
    const args=[item.device_id,item.event_id,lease] as const
    // Scope, preference, quiet-hours and session are evaluated again immediately before send.
    const fresh=await db.prepare(`SELECT d.tag,b.endpoint,b.p256dh,b.auth_key,b.expiration_ms,b.opted_in_at,e.created_at FROM push_demo_deliveries d JOIN push_demo_eligible_events e
      ON e.device_id=d.device_id AND e.event_id=d.event_id LEFT JOIN push_browser_subscriptions b ON b.device_id=d.device_id
      WHERE d.device_id=?1 AND d.event_id=?2 AND d.lease_id=?3 AND d.expires_at>unixepoch() AND e.quiet_now=0`)
      .bind(...args).first<{tag:string;endpoint:string|null;p256dh:string|null;auth_key:string|null;expiration_ms:number|null;opted_in_at:number|null;created_at:number}>()
    if (!fresh) {
      await db.prepare(`UPDATE push_demo_deliveries SET lease_id=NULL,attempts=attempts-1,available_at=unixepoch()+60,
        state=CASE WHEN EXISTS(SELECT 1 FROM push_demo_eligible_events e WHERE e.device_id=?1 AND e.event_id=?2)
          AND expires_at>unixepoch() THEN 'pending' ELSE 'cancelled' END
        WHERE device_id=?1 AND event_id=?2 AND lease_id=?3`).bind(...args).run()
      continue
    }
    if (fresh.endpoint&&(!browserTransport||fresh.opted_in_at===null||fresh.created_at<fresh.opted_in_at)) {
      await db.prepare(`UPDATE push_demo_deliveries SET state='cancelled',lease_id=NULL
        WHERE device_id=?1 AND event_id=?2 AND lease_id=?3`).bind(...args).run()
      continue
    }
    let status=503
    try {
      if (fresh.endpoint&&fresh.p256dh&&fresh.auth_key&&browserTransport) {
        status=fresh.expiration_ms!==null&&fresh.expiration_ms<=Date.now()?410:await browserTransport({
          endpoint:fresh.endpoint,expirationTime:fresh.expiration_ms,keys:{p256dh:fresh.p256dh,auth:fresh.auth_key},
        },fresh.tag)
      } else {
        status=await transport(item.device_id,{id:fresh.tag})
      }
    } catch { /* transient */ }
    if (status===404||status===410) {
      await db.prepare(`DELETE FROM push_demo_devices WHERE id=?1 AND EXISTS(
        SELECT 1 FROM push_demo_deliveries WHERE device_id=?1 AND event_id=?2 AND lease_id=?3)`).bind(...args).run()
      continue
    }
    const accepted=status>=200&&status<300
    const transient=status===408||status===429||status>=500
    await db.prepare(`UPDATE push_demo_deliveries SET lease_id=NULL,
      state=CASE WHEN ?4=1 THEN 'accepted' WHEN ?5=1 AND attempts<3 THEN 'pending' ELSE 'failed' END,
      receiver=CASE WHEN ?4=1 THEN ?6 ELSE NULL END,
      available_at=unixepoch()+CASE attempts WHEN 1 THEN 60 ELSE 300 END
      WHERE device_id=?1 AND event_id=?2 AND lease_id=?3`).bind(...args,+accepted,+transient,fresh.endpoint?'push_service':'fixture').run()
  }
}
