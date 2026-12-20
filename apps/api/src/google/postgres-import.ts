import type { GoogleAgendaDecision, GoogleAgendaReview, GoogleImportCandidate, GoogleImportQuery } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import { postgresAgendaActor } from '../agenda/postgres-agenda'
import type { AllDaySourceChange, googleImportRepository, PullState, StagedChange } from './import-repository'

const withGrant = postgresAgendaActor + `, google_grant AS (
  SELECT g.* FROM ayn_office.google_calendar_connections AS g JOIN actor ON actor.subject = g.subject
  WHERE g.workspace_id = $4 AND g.revoking = 0 AND g.calendar_id IS NOT NULL
    AND ($5::text IS NULL OR g.calendar_id = $5) AND g.sync_generation IS NOT NULL
)`

const selectedPull = `ayn_office.google_calendar_pull AS p
  JOIN google_grant AS g ON g.subject = p.subject AND g.calendar_id = p.calendar_id AND g.sync_generation = p.generation`
const leased = `EXISTS (SELECT 1 FROM ${selectedPull} WHERE p.lease = $6 AND p.lease_until > ayn_office.epoch_seconds())`
const current = `JOIN ayn_office.google_calendar_candidates AS c ON c.subject = p.subject AND c.epoch = p.epoch`
const managed = `EXISTS (SELECT 1 FROM ayn_office.agenda_google_sync AS s WHERE s.remote_id = (item.value ->> 'id')
  AND s.calendar_id = g.calendar_id AND s.google_subject = g.google_subject)`
const imported = `EXISTS (SELECT 1 FROM ayn_office.google_calendar_imports AS i WHERE i.event_id = (item.value ->> 'id')
  AND i.workspace_id = g.workspace_id AND i.google_subject = g.google_subject AND i.calendar_id = g.calendar_id)`


// Reuse the same pulled page and lease. Mapped rows never enter the ordinary import list.
const reviewRows = `, observed AS (
  SELECT p.subject, p.epoch, a.workspace_id, a.id AS agenda_id, source.source,
    (item.value ->> 'revision') AS revision, (item.value ->> 'change') AS change,
    (item.value ->> 'title') AS title, ((item.value ->> 'start')::bigint) AS starts_at,
    ((item.value ->> 'end')::bigint) AS ends_at, (item.value ->> 'fingerprint') AS fingerprint,
    CASE
      WHEN a.status = 'cancelled' THEN false
      WHEN (item.value ->> 'change') = 'cancel' THEN true
      WHEN (item.value ->> 'change') <> 'update' THEN false
      WHEN source.source = 'linked' THEN (
        (item.value ->> 'link') IS NOT DISTINCT FROM source.event_id AND NOT COALESCE((item.value ->> 'echo')::boolean, false)
        AND (item.value ->> 'fingerprint') IS DISTINCT FROM source.accepted_fingerprint
      )
      ELSE (
        (item.value ->> 'link') IS NULL AND (item.value ->> 'etag') IS DISTINCT FROM source.source_etag
        AND ((item.value ->> 'title') <> a.title OR ((item.value ->> 'start')::bigint) <> a.starts_at OR ((item.value ->> 'end')::bigint) <> a.ends_at)
      )
    END AS actionable,
    CASE
      WHEN (item.value ->> 'change') = 'hidden' THEN true
      WHEN (item.value ->> 'change') = 'update' AND (item.value ->> 'link') IS DISTINCT FROM source.event_id THEN true
      ELSE false
    END AS unsupported
  FROM ${selectedPull} CROSS JOIN jsonb_array_elements($7::text::jsonb) AS item
  JOIN ayn_office.google_agenda_sources AS source ON source.workspace_id = g.workspace_id AND source.subject = g.subject
    AND source.google_subject = g.google_subject AND source.calendar_id = g.calendar_id
    AND source.event_id = (item.value ->> 'id') AND (source.generation IS NULL OR source.generation = p.generation)
  JOIN ayn_office.agenda_entries AS a ON a.workspace_id = source.workspace_id AND a.id = source.agenda_id AND a.visibility = 'office'
  WHERE p.lease = $6 AND p.lease_until > ayn_office.epoch_seconds()
), outstanding AS (
  SELECT observed.* FROM observed WHERE actionable AND NOT EXISTS (
    SELECT 1 FROM ayn_office.google_agenda_decisions AS d
    WHERE d.workspace_id = observed.workspace_id AND d.agenda_id = observed.agenda_id AND d.revision = observed.revision
  )
)`

const reviewAccess = `FROM ${selectedPull}
  JOIN ayn_office.google_agenda_reviews AS r ON r.subject = p.subject AND r.workspace_id = g.workspace_id AND r.epoch = p.epoch
  JOIN ayn_office.agenda_entries AS a ON a.workspace_id = r.workspace_id AND a.id = r.agenda_id AND a.visibility = 'office'
  JOIN ayn_office.google_agenda_sources AS source ON source.agenda_id = a.id AND source.workspace_id = a.workspace_id
    AND source.subject = g.subject AND source.google_subject = g.google_subject AND source.calendar_id = g.calendar_id
    AND (source.generation IS NULL OR source.generation = p.generation)`

const expiredPage = Symbol('Google pull no longer current')
type Params = (string | number | null)[]
type CandidateRow = {event_id:string; etag:string; title:string; starts_at:number; ends_at:number}
type ReviewRow = {agenda_id:string; revision:string; change:'update'|'cancel'; title:string; starts_at:number; ends_at:number;
  version:number; status:'scheduled'|'cancelled'; local_title:string; local_start:number; local_end:number}

export function postgresGoogleImport(db:QueryClient & TransactionClient, identity:AccessIdentity, idHash:string, workspace:string, calendarPin?: string, collectAllDay=false):
ReturnType<typeof googleImportRepository> {
  const actor = [idHash,identity.subject,identity.email,workspace,calendarPin??null]
  function query<Row>(client:QueryClient, statement:string, args:Params = actor) {
    return client.query<Row>(withGrant+statement,args)
  }
  async function first<Row>(client:QueryClient, statement:string, args:Params = actor) {
    return (await query<Row>(client,statement,args)).rows[0]??null
  }
  function lockPull(client:QueryClient, condition = '', args:Params = actor) {
    return first(client,`SELECT p.subject FROM ${selectedPull} ${condition} FOR UPDATE OF p`,args)
  }

  return {
    async claim(lease:string) {
      return first<PullState>(db,`
        INSERT INTO ayn_office.google_calendar_pull(subject, calendar_id, generation, lease, lease_until, next_at)
        SELECT g.subject, g.calendar_id, g.sync_generation, $6, ayn_office.epoch_seconds() + 30, ayn_office.epoch_seconds() + 5
        FROM google_grant AS g WHERE g.api_retry_at <= ayn_office.epoch_seconds()
        ON CONFLICT(subject) DO UPDATE SET lease = excluded.lease, lease_until = excluded.lease_until, next_at = excluded.next_at
        WHERE google_calendar_pull.lease_until <= ayn_office.epoch_seconds() AND google_calendar_pull.next_at <= ayn_office.epoch_seconds()
          AND google_calendar_pull.calendar_id = excluded.calendar_id AND google_calendar_pull.generation = excluded.generation
        RETURNING calendar_id, epoch::double precision AS epoch, sync_token, page_token, (SELECT refresh_sealed FROM google_grant) AS refresh_sealed`,[...actor,lease])
    },

    async wait() {
      return first<{seconds:number}>(db,`
        SELECT (GREATEST(g.api_retry_at, COALESCE(p.next_at, 0), COALESCE(p.lease_until, 0)) - ayn_office.epoch_seconds())::double precision AS seconds
        FROM google_grant AS g LEFT JOIN ayn_office.google_calendar_pull AS p ON p.subject = g.subject`)
    },

    async stage(lease:string,epoch:number,changes:StagedChange[],nextPage:string|null,nextSync:string|null,dateChanges?:readonly AllDaySourceChange[]) {
      const leaseArgs = [...actor,lease]
      const args = [...leaseArgs,JSON.stringify(changes)]
      try {
        return await db.transaction(async tx=>{
          if (!await lockPull(tx,'WHERE p.lease=$6 AND p.lease_until>ayn_office.epoch_seconds() AND p.epoch=$7',[...leaseArgs,epoch])) return false
          if (collectAllDay && calendarPin && dateChanges?.length) {
            const staged = await tx.query<{ok:boolean}>(
              'SELECT ayn_office.google_all_day_stage_page($1,$2,$3,$4,$5,$6,$7::bigint,$8::jsonb) AS ok',
              [...leaseArgs,epoch,JSON.stringify(dateChanges)])
            if (!staged.rows[0]?.ok) throw expiredPage
          }
          if (changes.length) {
            await query(tx,`
          DELETE FROM ayn_office.google_calendar_candidates WHERE subject = $2 AND ${leased}
            AND event_id IN (
              SELECT (item.value ->> 'id') FROM jsonb_array_elements($7::text::jsonb) AS item CROSS JOIN google_grant AS g
              WHERE (item.value ->> 'change') <> 'update' OR (item.value ->> 'link') IS NOT NULL
                OR ((item.value ->> 'end')::bigint) <= ayn_office.epoch_seconds() * 1000 OR ${managed} OR ${imported}
            )`,args)
            await query(tx,`
          INSERT INTO ayn_office.google_calendar_candidates(subject, event_id, etag, title, starts_at, ends_at, epoch)
          SELECT p.subject, (item.value ->> 'id'), (item.value ->> 'etag'), (item.value ->> 'title'),
            ((item.value ->> 'start')::bigint), ((item.value ->> 'end')::bigint), p.epoch
          FROM ${selectedPull} CROSS JOIN jsonb_array_elements($7::text::jsonb) AS item
          WHERE p.lease = $6 AND p.lease_until > ayn_office.epoch_seconds() AND (item.value ->> 'change') = 'update'
            AND (item.value ->> 'link') IS NULL AND ((item.value ->> 'end')::bigint) > ayn_office.epoch_seconds() * 1000
            AND NOT ${managed} AND NOT ${imported}
          ON CONFLICT(subject, event_id) DO UPDATE SET etag = excluded.etag, title = excluded.title,
            starts_at = excluded.starts_at, ends_at = excluded.ends_at, epoch = excluded.epoch
          WHERE google_calendar_candidates.etag <> excluded.etag OR google_calendar_candidates.epoch <> excluded.epoch`,args)
            await query(tx,reviewRows+`
          DELETE FROM ayn_office.google_agenda_reviews AS r WHERE r.subject = $2 AND r.workspace_id = $4
            AND EXISTS (SELECT 1 FROM observed AS o WHERE o.agenda_id = r.agenda_id)
            AND NOT EXISTS (SELECT 1 FROM outstanding AS o WHERE o.agenda_id = r.agenda_id)`,args)
            await query(tx,reviewRows+`
          INSERT INTO ayn_office.google_agenda_reviews(subject, workspace_id, agenda_id, revision, epoch, change, title, starts_at, ends_at, fingerprint)
          SELECT subject, workspace_id, agenda_id, revision, epoch, change, title, starts_at, ends_at, fingerprint FROM outstanding
          WHERE true
          ON CONFLICT(subject, workspace_id, agenda_id) DO UPDATE SET
            revision = excluded.revision, epoch = excluded.epoch, change = excluded.change, title = excluded.title,
            starts_at = excluded.starts_at, ends_at = excluded.ends_at, fingerprint = excluded.fingerprint
          WHERE google_agenda_reviews.revision <> excluded.revision OR google_agenda_reviews.epoch <> excluded.epoch`,args)
            await query(tx,reviewRows+`
          UPDATE ayn_office.agenda_google_sync AS s SET review_hold = (SELECT (o.actionable OR o.unsupported)::int
            FROM observed AS o WHERE o.source = 'linked' AND o.agenda_id = s.agenda_id)
          WHERE s.workspace_id = $4 AND s.subject = $2 AND EXISTS (
            SELECT 1 FROM observed AS o WHERE o.source = 'linked' AND o.agenda_id = s.agenda_id
              AND s.review_hold <> (o.actionable OR o.unsupported)::int
          )`,args)
          }
          if (epoch>1) {
            await query(tx,`
          DELETE FROM ayn_office.google_calendar_candidates WHERE subject = $2 AND ${leased} AND event_id IN (
            SELECT event_id FROM ayn_office.google_calendar_candidates
            WHERE subject = $2 AND epoch < (SELECT epoch FROM ayn_office.google_calendar_pull WHERE subject = $2)
            ORDER BY epoch LIMIT 40
          )`,leaseArgs)
            await query(tx,`
          DELETE FROM ayn_office.google_agenda_reviews WHERE subject = $2 AND workspace_id = $4 AND ${leased} AND agenda_id IN (
            SELECT agenda_id FROM ayn_office.google_agenda_reviews
            WHERE subject = $2 AND workspace_id = $4 AND epoch < (SELECT epoch FROM ayn_office.google_calendar_pull WHERE subject = $2)
            ORDER BY epoch LIMIT 40
          )`,leaseArgs)
          }
          if (!await first(tx,`
          UPDATE ayn_office.google_calendar_pull SET page_token = $7, sync_token = COALESCE($8::text, sync_token),
            lease = NULL, lease_until = 0, next_at = ayn_office.epoch_seconds() + CASE WHEN $7::text IS NULL THEN 60 ELSE 5 END
          WHERE subject = $2 AND ${leased}
         RETURNING subject`,[...leaseArgs,nextPage,nextSync])) throw expiredPage
          return true
        })
      } catch (error) {
        if (error===expiredPage) return false
        throw error
      }
    },

    async reset(lease:string) {
      return Boolean(await first(db,`
        UPDATE ayn_office.google_calendar_pull SET epoch = epoch + 1, page_token = NULL, sync_token = NULL,
          lease = NULL, lease_until = 0, next_at = ayn_office.epoch_seconds() + 5
        WHERE subject = $2 AND ${leased}
       RETURNING subject`,[...actor,lease]))
    },

    async release(lease:string,delay:number) {
      await db.query(`
        UPDATE ayn_office.google_calendar_pull SET lease=NULL,lease_until=0,next_at=ayn_office.epoch_seconds()+$1
        WHERE subject=$2 AND lease=$3`,[delay,identity.subject,lease])
    },

    async applyCooldown(lease:string,delay:number) {
      await query(db,`
        UPDATE ayn_office.google_calendar_connections SET api_retry_at = GREATEST(api_retry_at, ayn_office.epoch_seconds() + $7)
        WHERE subject = $2 AND ${leased}`,[...actor,lease,delay])
    },

    async list(input:GoogleImportQuery) {
      const row = await first<{page_token:string|null;entries:CandidateRow[];reviews:ReviewRow[]}>(db,`
        , selection AS (
          SELECT p.page_token FROM google_grant AS g LEFT JOIN ayn_office.google_calendar_pull AS p ON p.subject = g.subject
        ), candidates AS (
          SELECT c.event_id, c.etag, c.title, c.starts_at, c.ends_at FROM ${selectedPull} ${current}
          WHERE c.ends_at > ayn_office.epoch_seconds() * 1000 AND ($6::bigint IS NULL OR (c.starts_at, c.event_id) > ($6, $7))
          ORDER BY c.starts_at, c.event_id LIMIT 21
        ), proposals AS (
          SELECT r.agenda_id, r.revision, r.change, r.title, r.starts_at, r.ends_at,
            a.version, a.status, a.title AS local_title, a.starts_at AS local_start, a.ends_at AS local_end
          ${reviewAccess}
          WHERE ($8::bigint IS NULL OR (a.starts_at, a.id COLLATE "C") > ($8, $9::text COLLATE "C"))
          ORDER BY a.starts_at, a.id COLLATE "C" LIMIT $10::int
        )
        SELECT selection.page_token,
          (SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.starts_at,c.event_id),'[]'::jsonb) FROM candidates c) AS entries,
          (SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.local_start,r.agenda_id COLLATE "C"),'[]'::jsonb) FROM proposals r) AS reviews
        FROM selection`,[...actor,input.afterStart ? Date.parse(input.afterStart) : null,input.afterId??null,
          input.afterReviewStart ? Date.parse(input.afterReviewStart) : null,input.afterReviewId??null,input.reviewPage ? 21 : 20])
      if (!row) return null
      const snapshot = (title:string,start:number,end:number) => ({
        title,startsAt:new Date(start).toISOString(),endsAt:new Date(end).toISOString(),
      })
      const page:GoogleImportCandidate[] = row.entries.slice(0,20).map(entry=>({
        id:entry.event_id,etag:entry.etag,...snapshot(entry.title,entry.starts_at,entry.ends_at),
      }))
      const last = row.entries.length>20 ? page.at(-1) : undefined
      const reviews:GoogleAgendaReview[] = row.reviews.slice(0,20).map(review=>({
        agendaId:review.agenda_id,revision:review.revision,localVersion:review.version,
        local:{...snapshot(review.local_title,review.local_start,review.local_end),status:review.status},
        google:review.change==='cancel' ? null : snapshot(review.title,review.starts_at,review.ends_at),
      }))
      const lastReview = row.reviews.length>20 ? reviews.at(-1) : undefined
      return {entries:page,reviews,next:last ? {start:last.startsAt,id:last.id} : null,moreFromGoogle:Boolean(row.page_token),
        ...(input.reviewPage ? {nextReview:lastReview ? {start:lastReview.local.startsAt,id:lastReview.agendaId} : null} : {})}
    },

    async importEvent(id:string,etag:string,agendaId:string) {
      try {
        return await db.transaction(async tx=>{
          // Serialize cursor updates and import consumption for the selected calendar.
          if (await lockPull(tx)) {
            const imported = await first<{agenda_id:string}>(tx,`
          INSERT INTO ayn_office.google_calendar_imports(workspace_id, google_subject, calendar_id, event_id, agenda_id, imported_by, imported_at, source_etag)
          SELECT $4, g.google_subject, g.calendar_id, c.event_id, $8, g.subject, ayn_office.epoch_seconds(), c.etag
          FROM ${selectedPull} ${current}
          WHERE c.event_id = $6 AND c.etag = $7 AND c.ends_at > ayn_office.epoch_seconds() * 1000
            AND NOT EXISTS (SELECT 1 FROM ayn_office.agenda_google_sync AS s
              WHERE s.remote_id = c.event_id AND s.calendar_id = g.calendar_id AND s.google_subject = g.google_subject)
          ON CONFLICT(workspace_id, google_subject, calendar_id, event_id) DO NOTHING
          RETURNING agenda_id`,[...actor,id,etag,agendaId])
            if (imported) return {agendaId:imported.agenda_id,created:true}
          }
          const existing = await first<{agenda_id:string}>(tx,`
          SELECT i.agenda_id FROM google_grant AS g JOIN ayn_office.google_calendar_imports AS i
            ON i.workspace_id = g.workspace_id AND i.google_subject = g.google_subject AND i.calendar_id = g.calendar_id
          WHERE i.event_id = $6`,[...actor,id])
          return existing ? {agendaId:existing.agenda_id,created:false} : null
        })
      } catch (error) {
        const pg=error as {code?:unknown;constraint?:unknown;constraint_name?:unknown}|null
        if (pg?.code==='23514' && (pg.constraint??pg.constraint_name)==='ayn_google_calendar_shape_conflict') return null
        throw error
      }
    },

    async decide(input:GoogleAgendaDecision) {
      return db.transaction(async tx=>{
        if (!await lockPull(tx)) return null
        const args = [...actor,input.agendaId,input.revision,input.localVersion]
        const currentReview = await first(tx,`
          SELECT a.id ${reviewAccess}
          WHERE r.agenda_id=$6 AND r.revision=$7 AND a.version=$8 FOR UPDATE OF a`,args)
        if (!currentReview) return null
        // Order locks like agenda updates: agenda first, then the corresponding outbox row.
        await tx.query(`SELECT 1 FROM ayn_office.agenda_google_sync
          WHERE workspace_id=$1 AND agenda_id=$2 FOR UPDATE`,[workspace,input.agendaId])
        return first<{agenda_id:string}>(tx,`
        INSERT INTO ayn_office.google_agenda_decisions(workspace_id, agenda_id, revision, actor_subject, local_version, choice, decided_at)
        SELECT $4, a.id, r.revision, g.subject, a.version, $9, ayn_office.epoch_seconds()
        ${reviewAccess}
        WHERE r.agenda_id = $6 AND r.revision = $7 AND a.version = $8
          AND ($9 = 'local' OR a.status = 'scheduled')
          AND NOT EXISTS (SELECT 1 FROM ayn_office.agenda_google_sync AS s
            WHERE s.workspace_id = a.workspace_id AND s.agenda_id = a.id AND s.lease_expires_at > ayn_office.epoch_seconds())
        ON CONFLICT(workspace_id, agenda_id, revision) DO NOTHING
        RETURNING agenda_id`,[...args,input.choice])
      })
    },
  }
}
