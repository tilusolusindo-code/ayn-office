import type { AgendaCreate, AgendaRange, AgendaUpdate, BriefingRange } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import { toEntry } from './repository'
import type { agendaRepository, AgendaRow } from './repository'

export const postgresAgendaActor = `WITH actor AS (
  SELECT i.subject, bool_or(m.role='owner') AS principal
  FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.workspace_id=$4
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND m.event_id IS NULL AND m.division_id IS NULL AND m.role IN ('owner','assistant')
  GROUP BY i.subject
)`
const visible = "(a.visibility='office' OR (actor.principal AND a.owner_subject=actor.subject))"
const conflict = `a.status='scheduled' AND EXISTS (
  SELECT 1 FROM ayn_office.agenda_entries other
  WHERE other.workspace_id=a.workspace_id AND other.id<>a.id AND other.status='scheduled'
    AND other.starts_at<a.ends_at AND other.ends_at>a.starts_at
    AND (other.visibility='office' OR (actor.principal AND other.owner_subject=actor.subject))
)`
const entryFields = `a.id,a.owner_subject,a.title,a.location,a.synthetic_location_id,a.notes,a.starts_at::double precision AS starts_at,
  a.ends_at::double precision AS ends_at,a.visibility,a.status,a.version::double precision AS version,
  ${conflict} AS has_conflict`
const size = 30

export function postgresAgenda(db:QueryClient & TransactionClient, identity:AccessIdentity, idHash:string, workspace:string):
ReturnType<typeof agendaRepository> {
  const credentials = [idHash,identity.subject,identity.email,workspace]

  async function find(client:QueryClient,id:string) {
    const {rows} = await client.query<AgendaRow>(postgresAgendaActor+`
      SELECT ${entryFields} FROM actor CROSS JOIN ayn_office.agenda_entries a
      WHERE a.workspace_id=$4 AND a.id=$5 AND ${visible}`,[...credentials,id])
    return rows[0]
  }

  return {
    async list(range:AgendaRange) {
      const {rows} = await db.query<{entry:AgendaRow|null}>(postgresAgendaActor+`
        SELECT to_jsonb(page) AS entry FROM actor LEFT JOIN LATERAL (
          SELECT ${entryFields} FROM ayn_office.agenda_entries a
          WHERE a.workspace_id=$4 AND ${visible} AND a.starts_at<$6 AND a.ends_at>$5
            AND ($7::bigint IS NULL OR (a.starts_at,a.id)>($7,$8))
          ORDER BY a.starts_at,a.id LIMIT $9
        ) page ON true ORDER BY page.starts_at,page.id COLLATE "C"`,[
        ...credentials,Date.parse(range.from),Date.parse(range.to),
        range.afterStart ? Date.parse(range.afterStart) : null,range.afterId??null,size+1,
      ])
      if (!rows.length) return null
      const entries = rows.slice(0,size).flatMap(row=>row.entry ? [toEntry(row.entry)] : [])
      const last = rows.length>size ? entries.at(-1) : undefined
      return {entries,next:last ? {start:last.startsAt,id:last.id} : null}
    },

    async briefing(range:BriefingRange) {
      const {rows} = await db.query<{scheduled:number;cancelled:number;conflicts:number;upcoming:AgendaRow[]}>(postgresAgendaActor+`
        , eligible AS (
          SELECT ${entryFields} FROM actor CROSS JOIN ayn_office.agenda_entries a
          WHERE a.workspace_id=$4 AND ${visible} AND a.starts_at<$6 AND a.ends_at>$5
        )
        SELECT
          (SELECT count(*)::int FROM eligible WHERE status='scheduled') AS scheduled,
          (SELECT count(*)::int FROM eligible WHERE status='cancelled') AS cancelled,
          (SELECT count(*)::int FROM eligible WHERE has_conflict) AS conflicts,
          (SELECT COALESCE(jsonb_agg(to_jsonb(upcoming) ORDER BY upcoming.starts_at,upcoming.id COLLATE "C"),'[]'::jsonb)
            FROM (SELECT * FROM eligible WHERE status='scheduled' AND ends_at>ayn_office.epoch_seconds()*1000
              ORDER BY starts_at,id COLLATE "C" LIMIT 5) upcoming) AS upcoming
        FROM actor`,[...credentials,Date.parse(range.from),Date.parse(range.to)])
      const summary = rows[0]
      if (!summary) return null
      const {upcoming,...counts} = summary
      return {...counts,upcoming:upcoming.map(row=>{
        const {id,title,startsAt,endsAt,hasConflict} = toEntry(row)
        return {id,title,startsAt,endsAt,hasConflict}
      })}
    },

    async get(id:string) {
      const row = await find(db,id)
      return row ? toEntry(row) : null
    },

    async create(input:AgendaCreate) {
      return db.transaction(async tx=>{
        const {rows} = await tx.query<{id:string;version:number}>(postgresAgendaActor+`
          INSERT INTO ayn_office.agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,
            starts_at,ends_at,status,version,created_at,updated_at,updated_by,synthetic_location_id)
          SELECT $4,$5,actor.subject,$6,$7,$8,$9,$10,$11,'scheduled',1,
            ayn_office.epoch_seconds(),ayn_office.epoch_seconds(),actor.subject,$12
          FROM actor WHERE $6='office' OR actor.principal
          ON CONFLICT(workspace_id,id) DO NOTHING RETURNING id,version::double precision AS version`,[
          ...credentials,input.id,input.visibility,input.title,input.location,input.notes,
          Date.parse(input.startsAt),Date.parse(input.endsAt),input.locationId??null,
        ])
        if (rows[0]) return {status:'created' as const,...rows[0]}
        const existing = await find(tx,input.id)
        if (existing?.owner_subject!==identity.subject) return {status:'hidden' as const}
        const current = toEntry(existing)
        if (current.version===1 && current.visibility===input.visibility && current.title===input.title &&
            current.location===input.location && (current.locationId??null)===(input.locationId??null) && current.notes===input.notes &&
            current.startsAt===input.startsAt && current.endsAt===input.endsAt) {
          return {status:'replayed' as const,id:current.id,version:current.version}
        }
        return {status:'conflict' as const}
      })
    },

    async update(id:string,change:AgendaUpdate | {version:number}) {
      const editing = 'title' in change
      const assignments = editing
        ? `title=$7,location=$8,notes=$9,starts_at=$10,ends_at=$11,
          synthetic_location_id=CASE WHEN $12::integer=1 THEN $13::text
            WHEN a.location<>$8 THEN NULL ELSE a.synthetic_location_id END`
        : "status='cancelled'"
      const fields = editing ? [change.title,change.location,change.notes,Date.parse(change.startsAt),Date.parse(change.endsAt),
        Number(change.locationId!==undefined),change.locationId??null] : []
      return db.transaction(async tx=>{
        const {rows} = await tx.query<{id:string;version:number}>(postgresAgendaActor+`
          UPDATE ayn_office.agenda_entries a SET ${assignments},version=version+1,
            updated_at=ayn_office.epoch_seconds(),updated_by=(SELECT subject FROM actor)
          WHERE a.workspace_id=$4 AND a.id=$5 AND a.version=$6 AND a.status='scheduled'
            AND EXISTS (SELECT 1 FROM actor WHERE ${visible})
          RETURNING id,version::double precision AS version`,[...credentials,id,change.version,...fields])
        if (rows[0]) return {status:'updated' as const,...rows[0]}
        const existing = await find(tx,id)
        if (!existing) return {status:'hidden' as const}
        if (!editing && existing.status==='cancelled' && existing.version===change.version+1) {
          return {status:'updated' as const,id,version:existing.version}
        }
        return {status:'conflict' as const}
      })
    },
  }
}
