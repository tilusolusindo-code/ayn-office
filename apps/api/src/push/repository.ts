import type { PushBrowserSubscription, PushDemoPreferences } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'

export const pushSimulationEnabled=(env:{APP_MODE?:string;ENABLE_DEMO?:string;ENABLE_PUSH_SIMULATION?:string})=>
  env.APP_MODE==='development'&&env.ENABLE_DEMO==='true'&&env.ENABLE_PUSH_SIMULATION==='true'

const viewer=`WITH viewer AS (
  SELECT s.id_hash,s.subject FROM sessions s JOIN identities i ON i.subject=s.subject
  WHERE s.id_hash=?1 AND s.subject=?2 AND i.email=?3 AND s.revoked_at IS NULL AND s.expires_at>unixepoch()
    AND EXISTS (SELECT 1 FROM active_mandates m WHERE m.subject=s.subject)
)`
const defaults={access:false,tasks:false,approvals:false,agenda:false,briefing:false,briefingAt:480,quietStart:null,quietEnd:null,offsetMinutes:0}
type Row={enabled:number;access:number|null;tasks:number;approvals:number;agenda:number;briefing:number;briefingAt:number;quietStart:number|null;quietEnd:number|null;offsetMinutes:number}

export function pushDemoRepository(db:D1Database,identity:AccessIdentity,sessionHash:string) {
  const actor=[sessionHash,identity.subject,identity.email] as const
  const query=(sql:string)=>db.prepare(viewer+sql)
  return {
    async status(id:string) {
      const row=await query(`SELECT EXISTS(SELECT 1 FROM push_demo_devices d WHERE d.id=?4 AND d.subject=v.subject
          AND d.session_id_hash=v.id_hash) AS enabled,p.access,p.tasks,p.approvals,p.agenda,p.briefing,p.briefing_at AS briefingAt,p.quiet_start AS quietStart,
          p.quiet_end AS quietEnd,p.offset_minutes AS offsetMinutes
        FROM viewer v LEFT JOIN push_demo_preferences p ON p.subject=v.subject`).bind(...actor,id).first<Row>()
      if (!row) return null
      return {enabled:!!row.enabled,preferences:row.access===null?defaults:{
        access:!!row.access,tasks:!!row.tasks,approvals:!!row.approvals,agenda:!!row.agenda,briefing:!!row.briefing,briefingAt:row.briefingAt,quietStart:row.quietStart,
        quietEnd:row.quietEnd,offsetMinutes:row.offsetMinutes,
      }}
    },
    async enable(id:string) {
      const insert=query(`INSERT INTO push_demo_devices(id,subject,session_id_hash,enabled_at)
        SELECT ?4,v.subject,v.id_hash,unixepoch() FROM viewer v WHERE
        (SELECT count(*) FROM push_demo_devices d JOIN sessions s ON s.id_hash=d.session_id_hash
         WHERE d.subject=v.subject AND s.revoked_at IS NULL AND s.expires_at>unixepoch())<5
        ON CONFLICT(id) DO NOTHING`).bind(...actor,id)
      const find=query(`SELECT 1 FROM push_demo_devices d JOIN viewer v ON v.subject=d.subject
        AND v.id_hash=d.session_id_hash WHERE d.id=?4`).bind(...actor,id)
      const [result,owned]=await db.batch([insert,find])
      return owned?.results.length ? (result?.meta.changes ? 'created':'existing') : 'blocked'
    },
    async disable(id:string) {
      const row=await query(`DELETE FROM push_demo_devices WHERE id=?4 AND EXISTS
        (SELECT 1 FROM viewer v WHERE v.subject=push_demo_devices.subject AND v.id_hash=push_demo_devices.session_id_hash)
        RETURNING id`).bind(...actor,id).first()
      return !!row
    },
    async resolveClick(tag:string) {
      return query(`SELECT CASE WHEN a.event_id LIKE 'agenda:%' OR a.event_id LIKE 'briefing:%' THEN 'agenda'
        ELSE 'inbox' END AS section FROM viewer v JOIN push_demo_devices d ON d.subject=v.subject AND d.session_id_hash=v.id_hash
        JOIN push_demo_deliveries a ON a.device_id=d.id JOIN push_demo_eligible_events e
          ON e.device_id=a.device_id AND e.event_id=a.event_id
        WHERE a.tag=?4 AND a.state='accepted' AND a.expires_at>unixepoch()`).bind(...actor,tag)
        .first<{section:'agenda'|'inbox'}>()
    },
    async browserLinked(id:string) {
      const row=await query(`SELECT EXISTS(SELECT 1 FROM push_browser_subscriptions b JOIN push_demo_devices d ON d.id=b.device_id
        WHERE d.id=?4 AND d.subject=v.subject AND d.session_id_hash=v.id_hash
         AND (b.expiration_ms IS NULL OR b.expiration_ms>unixepoch()*1000)) AS linked
        FROM viewer v`).bind(...actor,id).first<{linked:number}>()
      return row ? !!row.linked : null
    },
    async browserSubscribe(p:PushBrowserSubscription) {
      // A canonical endpoint may be linked to at most one session-owned device.
      const row=await query(`INSERT INTO push_browser_subscriptions(device_id,endpoint,p256dh,auth_key,expiration_ms,opted_in_at)
        SELECT d.id,?5,?6,?7,?8,unixepoch() FROM viewer v JOIN push_demo_devices d
          ON d.id=?4 AND d.subject=v.subject AND d.session_id_hash=v.id_hash
        WHERE NOT EXISTS (SELECT 1 FROM push_browser_subscriptions b WHERE b.endpoint=?5 AND b.device_id<>d.id)
        ON CONFLICT(device_id) DO UPDATE SET endpoint=excluded.endpoint,p256dh=excluded.p256dh,
          auth_key=excluded.auth_key,expiration_ms=excluded.expiration_ms,opted_in_at=excluded.opted_in_at
        RETURNING device_id`).bind(...actor,p.deviceId,p.endpoint,p.keys.p256dh,p.keys.auth,p.expirationTime).first()
      return !!row
    },
    async browserDisable(id:string) {
      const row=await query(`DELETE FROM push_browser_subscriptions WHERE device_id=?4 AND EXISTS(
        SELECT 1 FROM viewer v JOIN push_demo_devices d ON d.id=?4 AND d.subject=v.subject AND d.session_id_hash=v.id_hash)
        RETURNING device_id`).bind(...actor,id).first()
      return !!row
    },
    async preferences(p:PushDemoPreferences) {
      const row=await query(`INSERT INTO push_demo_preferences(subject,access,tasks,approvals,quiet_start,quiet_end,offset_minutes,agenda,briefing,briefing_at)
        SELECT subject,?4,?5,?6,?7,?8,?9,?10,?11,?12 FROM viewer WHERE true
        ON CONFLICT(subject) DO UPDATE SET access=excluded.access,tasks=excluded.tasks,approvals=excluded.approvals,
          quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end,offset_minutes=excluded.offset_minutes,
          agenda=excluded.agenda,briefing=excluded.briefing,briefing_at=excluded.briefing_at
        RETURNING subject`).bind(...actor,+p.access,+p.tasks,+p.approvals,p.quietStart,p.quietEnd,p.offsetMinutes,+p.agenda,+p.briefing,p.briefingAt).first()
      return !!row
    },
  }
}
