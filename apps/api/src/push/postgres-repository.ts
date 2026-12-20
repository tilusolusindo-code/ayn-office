import type { PushDemoPreferences } from '@ayn/contracts'
import type { QueryClient,TransactionClient } from '../access/postgres-delegation'
import type { pushDemoRepository } from './repository'

const viewer=`WITH viewer AS (
  SELECT ayn_office.push_web_subject() AS subject,ayn_office.push_web_session() AS id_hash
)`
const valid='v.subject IS NOT NULL AND v.id_hash IS NOT NULL'
const defaults:PushDemoPreferences={access:false,tasks:false,approvals:false,agenda:false,briefing:false,briefingAt:480,
  quietStart:null,quietEnd:null,offsetMinutes:0}
type Flag='access'|'tasks'|'approvals'|'agenda'|'briefing'
type Row=Omit<PushDemoPreferences,Flag>&Record<Flag,number|null>&{enabled:boolean}
type Params=(string|number|null)[]

// Keep subscription writes and delivery settlement ordered without holding a lock across fetch.
export async function lockPushSubscription(tx:QueryClient,id:string) {
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('ayn-push-subscription:'||$1::text,0))",[id])
}

export function postgresPushRepository(db:QueryClient & TransactionClient):ReturnType<typeof pushDemoRepository> {
  const first=async <T>(query:string,args:Params=[],client:QueryClient=db)=>
    (await client.query<T>(viewer+query,args)).rows[0]??null
  return {
    async status(id) {
      const row=await first<Row>(`SELECT EXISTS(SELECT 1 FROM ayn_office.push_demo_devices d WHERE d.id=$1 AND d.subject=v.subject
          AND d.session_id_hash=v.id_hash) AS enabled,p.access,p.tasks,p.approvals,p.agenda,p.briefing,p.briefing_at AS "briefingAt",
        p.quiet_start AS "quietStart",p.quiet_end AS "quietEnd",p.offset_minutes AS "offsetMinutes"
        FROM viewer v LEFT JOIN ayn_office.push_demo_preferences p ON p.subject=v.subject WHERE ${valid}`,[id])
      return row?{enabled:row.enabled,preferences:row.access===null?defaults:{
        access:!!row.access,tasks:!!row.tasks,approvals:!!row.approvals,agenda:!!row.agenda,briefing:!!row.briefing,
        briefingAt:row.briefingAt,quietStart:row.quietStart,quietEnd:row.quietEnd,offsetMinutes:row.offsetMinutes,
      }}:null
    },
    enable(id) {
      return db.transaction(async tx=>{
        const locked=await first(`SELECT pg_advisory_xact_lock(hashtextextended('ayn-push-device:'||v.subject,0)) FROM viewer v WHERE ${valid}`,[],tx)
        if (!locked) return 'blocked'
        const row=await first(`INSERT INTO ayn_office.push_demo_devices(id,subject,session_id_hash,enabled_at)
          SELECT $1,v.subject,v.id_hash,ayn_office.epoch_seconds() FROM viewer v WHERE ${valid}
            AND (SELECT count(*) FROM ayn_office.push_demo_devices d JOIN ayn_office.sessions s ON s.id_hash=d.session_id_hash
              WHERE d.subject=v.subject AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds())<5
          ON CONFLICT(id) DO NOTHING RETURNING id`,[id],tx)
        if (row) return 'created'
        return await first(`SELECT 1 FROM viewer v JOIN ayn_office.push_demo_devices d ON d.subject=v.subject AND d.session_id_hash=v.id_hash
          WHERE d.id=$1`,[id],tx)?'existing':'blocked'
      })
    },
    async disable(id) {
      return !!await first(`DELETE FROM ayn_office.push_demo_devices d USING viewer v
        WHERE d.id=$1 AND d.subject=v.subject AND d.session_id_hash=v.id_hash RETURNING d.id`,[id])
    },
    resolveClick(tag) {
      return first<{section:'agenda'|'inbox'}>(`, result AS MATERIALIZED (SELECT ayn_office.push_resolve_click($1) AS section)
        SELECT section FROM result WHERE section IS NOT NULL`,[tag])
    },
    async browserLinked(id) {
      const row=await first<{linked:boolean}>(`SELECT EXISTS(SELECT 1 FROM ayn_office.push_browser_subscriptions b
        JOIN ayn_office.push_demo_devices d ON d.id=b.device_id WHERE d.id=$1 AND d.subject=v.subject AND d.session_id_hash=v.id_hash
          AND (b.expiration_ms IS NULL OR b.expiration_ms>ayn_office.epoch_seconds()*1000)) AS linked FROM viewer v WHERE ${valid}`,[id])
      return row?.linked??null
    },
    async browserSubscribe(p) {
      try {
        return await db.transaction(async tx=>{
          await lockPushSubscription(tx,p.deviceId)
          return !!await first(`INSERT INTO ayn_office.push_browser_subscriptions(device_id,endpoint,p256dh,auth_key,expiration_ms,opted_in_at)
          SELECT d.id,$2,$3,$4,$5,ayn_office.epoch_seconds() FROM viewer v JOIN ayn_office.push_demo_devices d
            ON d.id=$1 AND d.subject=v.subject AND d.session_id_hash=v.id_hash
          ON CONFLICT(device_id) DO UPDATE SET endpoint=$2,p256dh=$3,auth_key=$4,
            expiration_ms=$5,opted_in_at=ayn_office.epoch_seconds() RETURNING device_id`,
        [p.deviceId,p.endpoint,p.keys.p256dh,p.keys.auth,p.expirationTime],tx)
        })
      } catch(error) {
        if (error instanceof Error && 'code' in error && error.code==='23505') return false
        throw error
      }
    },
    async browserDisable(id) {
      return db.transaction(async tx=>{
        await lockPushSubscription(tx,id)
        return !!await first(`DELETE FROM ayn_office.push_browser_subscriptions b USING ayn_office.push_demo_devices d,viewer v
          WHERE b.device_id=$1 AND d.id=b.device_id AND d.subject=v.subject AND d.session_id_hash=v.id_hash RETURNING b.device_id`,[id],tx)
      })
    },
    async preferences(p) {
      return !!await first(`INSERT INTO ayn_office.push_demo_preferences(subject,access,tasks,approvals,quiet_start,quiet_end,offset_minutes,agenda,briefing,briefing_at)
        SELECT v.subject,$1,$2,$3,$4,$5,$6,$7,$8,$9 FROM viewer v WHERE ${valid}
        ON CONFLICT(subject) DO UPDATE SET access=$1,tasks=$2,approvals=$3,quiet_start=$4,quiet_end=$5,offset_minutes=$6,
          agenda=$7,briefing=$8,briefing_at=$9 RETURNING subject`,
      [+p.access,+p.tasks,+p.approvals,p.quietStart,p.quietEnd,p.offsetMinutes,+p.agenda,+p.briefing,p.briefingAt])
    },
  }
}
