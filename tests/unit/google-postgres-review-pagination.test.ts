import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'
import { postgresGoogleImport } from '../../apps/api/src/google/postgres-import'
import { googleImportPage } from '../../packages/contracts/src/google-calendar'

const calendar = 'fixture-review@group.calendar.google.com'
const hash = 'a'.repeat(64)
const at = '2090-02-01T09:00:00.000Z'
const id = (i: number) => '00000000-0000-4000-8000-' + String(i).padStart(12, '0')

it('paginates same-time local reviews with the restricted native role and keeps private rows hidden', async () => {
  const db = new PGlite()
  try {
    for (const migration of ['0001_iam_foundation', '0003_iam_lifecycle', '0005_agenda', '0006_google_oauth',
      '0007_agenda_google_outbox', '0008_google_reconciliation', '0009_staging_iam_agenda_role', '0010_staging_google_role']) {
      await db.exec(await readFile(new URL('../../database/postgres/' + migration + '.sql', import.meta.url), 'utf8'))
    }
    await db.exec('INSERT INTO ayn_office.workspaces VALUES (\'office\',\'Fixture\'),(\'other\',\'Separate\');'
      + 'INSERT INTO ayn_office.identities VALUES (\'owner\',\'owner@example.invalid\',ayn_office.epoch_seconds());'
      + 'INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at) '
      + 'VALUES (\'mandate\',\'owner\',\'office\',\'owner\',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+600);')
    await db.query("INSERT INTO ayn_office.sessions VALUES ($1,'owner',ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+600,NULL)", [hash])
    await db.query("INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,"
      + "refresh_sealed,calendar_id,calendar_name,created_at) VALUES ('owner','office','fixture-google','owner@example.invalid',"
      + "'fixture', $1,'Fixture calendar',ayn_office.epoch_seconds())", [calendar])
    await db.exec("INSERT INTO ayn_office.google_calendar_pull(subject,calendar_id,generation) "
      + "SELECT subject, calendar_id,sync_generation FROM ayn_office.google_calendar_connections")
    for (let i = 23; i >= 1; i -= 1) {
      await db.query("INSERT INTO ayn_office.agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,"
        + "starts_at,ends_at,status,version,created_at,updated_at,updated_by) VALUES"
        + " ('office',$1,'owner',$2,'Fixture local','','',$3,$4,'scheduled',1,ayn_office.epoch_seconds(),ayn_office.epoch_seconds(),'owner')",
      [id(i), i === 23 ? 'principal' : 'office', Date.parse(at), Date.parse(at) + 3_600_000])
      await db.query("INSERT INTO ayn_office.agenda_google_sync(workspace_id,agenda_id,subject,calendar_id,google_subject,generation,remote_id,request_meet)"
        + " SELECT workspace_id,$1,subject,calendar_id,google_subject,sync_generation,$2,0 FROM ayn_office.google_calendar_connections",
      [id(i), 'fixture-id-' + i])
      await db.query("INSERT INTO ayn_office.google_agenda_reviews(subject,workspace_id,agenda_id,revision,epoch,change)"
        + " VALUES ('owner','office',$1,'cancel:fixture',1,'cancel')", [id(i)])
    }
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const actor = { subject: 'owner', email: 'owner@example.invalid', expiresAt: Math.floor(Date.now() / 1000) + 600 }
    const repo = postgresGoogleImport(db, actor, hash, 'office', calendar)
    const first = googleImportPage.parse(await repo.list({ reviewPage: '1' }))
    expect(first.reviews.map(x => x.agendaId)).toEqual(Array.from({length:20},(_, i)=>id(i+1)))
    expect(first.nextReview).toEqual({ start: at, id: id(20) })
    const second = googleImportPage.parse(await repo.list({ reviewPage: '1', afterReviewStart: at, afterReviewId: id(20) }))
    expect(second.reviews.map(x => x.agendaId)).toEqual([id(21),id(22)])
    expect(second.nextReview).toBeNull()
    expect(await postgresGoogleImport(db, actor, hash, 'other', calendar).list({ reviewPage: '1' })).toBeNull()
    expect(await postgresGoogleImport(db, actor, hash, 'office', 'other-calendar').list({ reviewPage: '1' })).toBeNull()
    expect(await postgresGoogleImport(db, actor, 'b'.repeat(64), 'office', calendar).list({ reviewPage: '1' })).toBeNull()
  } finally { await db.close() }
},30_000)
