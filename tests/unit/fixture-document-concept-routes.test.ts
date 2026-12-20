import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { hashToken } from '../../apps/api/src/access/repository'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { documentConceptFixtureRoutes } from '../../apps/api/src/secretariat/fixture-document-concept-routes'

let db: PGlite
let router: ReturnType<typeof documentConceptFixtureRoutes>
const expiresAt = Math.floor(Date.now() / 1000) + 3600
const people = { owner: '1', assistant: '2', other: '3', lead: '4', revoked: '5', expired: '6' } as const
type Person = keyof typeof people
const subject = (who: Person) => 'fixture-' + who
const email = (who: Person) => who + '@example.invalid'
const token = (who: Person) => people[who].repeat(64)
const env = { APP_MODE: 'development', ACCESS_TEAM_DOMAIN: 'ayn-fixture.cloudflareaccess.com', ACCESS_AUDIENCE: 'a'.repeat(64) }
const origin = 'https://ayn-concepts.invalid'
const query = 'concept=pertanggungjawaban-keuangan&includeNarrower=true'
const request = (who: Person, opts: {
  workspace?: string; mandate?: Person; session?: Person; access?: boolean; mode?: string; query?: string
} = {}) => router.request(origin + '/api/v1/fixtures/workspaces/' +
  (opts.workspace ?? 'fixture-office') + '/mandates/' + subject(opts.mandate ?? who) + '-mandate/document-concepts?' +
  (opts.query ?? query), { headers: {
  Cookie: sessionCookie + '=' + token(opts.session ?? who),
  ...(opts.access === false ? {} : { 'Cf-Access-Jwt-Assertion': who }),
} }, { ...env, APP_MODE: opts.mode ?? 'development' })

beforeAll(async () => {
  db = new PGlite()
  for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/' + name + '.sql', import.meta.url), 'utf8'))
  await db.exec(await readFile(new URL('../fixtures/document-concepts.sql', import.meta.url), 'utf8'))
  await db.exec(`
    INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Restricted office name'),('fixture-other','Restricted other name');
    INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-event','Restricted event');
  `)
  for (const who of Object.keys(people) as Person[]) {
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)', [subject(who), email(who)])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
      [await hashToken(token(who)), subject(who), who === 'expired' ? 2 : expiresAt, who === 'revoked' ? 2 : null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner-mandate','fixture-owner','fixture-office',NULL,'owner',NULL,1,$1),
    ('fixture-assistant-mandate','fixture-assistant','fixture-office',NULL,'assistant','fixture-owner-mandate',1,$1),
    ('fixture-lead-mandate','fixture-lead','fixture-office','fixture-event','event_lead','fixture-assistant-mandate',1,$1),
    ('fixture-other-mandate','fixture-other','fixture-other',NULL,'owner',NULL,1,$1),
    ('fixture-revoked-mandate','fixture-revoked','fixture-office',NULL,'owner',NULL,1,$1),
    ('fixture-expired-mandate','fixture-expired','fixture-office',NULL,'owner',NULL,1,$1)
  `, [expiresAt])
  await db.exec(`
    INSERT INTO ayn_concept_fixture.documents VALUES
      ('fixture-office','fixture-local',2),('fixture-office','fixture-old',2),
      ('fixture-office','fixture-other-mandate-only',1),('fixture-other','fixture-local',2);
    INSERT INTO ayn_concept_fixture.document_mandates VALUES
      ('fixture-office','fixture-local','fixture-owner-mandate'),
      ('fixture-office','fixture-old','fixture-owner-mandate'),
      ('fixture-office','fixture-other-mandate-only','fixture-assistant-mandate'),
      ('fixture-office','fixture-local','fixture-lead-mandate'),
      ('fixture-other','fixture-local','fixture-owner-mandate');
    INSERT INTO ayn_concept_fixture.labels VALUES
      ('fixture-office','fixture-local',1,2,'rekonsiliasi-kas','fixture-taxonomy-v1','fixture-reviewed'),
      ('fixture-office','fixture-old',1,1,'rekonsiliasi-kas','fixture-taxonomy-v1','fixture-reviewed'),
      ('fixture-office','fixture-old',2,2,'rekonsiliasi-kas','fixture-taxonomy-v2','fixture-reviewed'),
      ('fixture-office','fixture-old',3,2,'rekonsiliasi-kas','fixture-taxonomy-v1','fixture-pending'),
      ('fixture-office','fixture-other-mandate-only',1,1,'pertanggungjawaban-keuangan','fixture-taxonomy-v1','fixture-reviewed'),
      ('fixture-other','fixture-local',1,2,'pertanggungjawaban-keuangan','fixture-taxonomy-v1','fixture-reviewed');
    INSERT INTO ayn_concept_fixture.document_facets VALUES
      ('fixture-office','fixture-local',2,'fixture-taxonomy-v1','fixture-reviewed','finance','fixture-division-finance','transfer-evidence','confidential'),
      ('fixture-office','fixture-old',1,'fixture-taxonomy-v1','fixture-reviewed','finance','fixture-division-finance','transfer-evidence','confidential'),
      ('fixture-office','fixture-other-mandate-only',1,'fixture-taxonomy-v1','fixture-reviewed','finance','fixture-division-finance','transfer-evidence','office'),
      ('fixture-other','fixture-local',2,'fixture-taxonomy-v1','fixture-reviewed','finance','fixture-division-finance','transfer-evidence','confidential');
    SET ROLE ayn_staging_iam_agenda;
  `)
  router = documentConceptFixtureRoutes(async assertion => {
    if (!assertion || !Object.hasOwn(people, assertion)) return
    return { subject: subject(assertion as Person), email: email(assertion as Person), expiresAt }
  }, db)
}, 20000)
afterAll(async () => { await db?.close() })

it('searches persisted reviewed metadata only and makes unreconciled labels explicit', async () => {
  const response = await request('owner')
  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  expect(await response.json()).toEqual({
    status: 'ok', synthetic: true, taxonomyVersion: 'fixture-taxonomy-v1',
    concept: 'pertanggungjawaban-keuangan', matchCount: 1, coverage: 'partial', unindexedDocumentCount: 1,
    matches: [{
      documentId: 'fixture-local', documentVersion: 2, concept: 'rekonsiliasi-kas', relation: 'narrower', distance: 1,
    }],
  })
  expect(await (await request('owner', { query: 'concept=pertanggungjawaban-keuangan' })).json()).toMatchObject({
    matchCount: 0, coverage: 'partial', unindexedDocumentCount: 1,
  })
  expect(await (await request('assistant')).json()).toMatchObject({
    matchCount: 1, coverage: 'reviewed_fixture', matches: [{ documentId: 'fixture-other-mandate-only', relation: 'exact' }],
  })
  await expect(db.query('UPDATE ayn_concept_fixture.labels SET review=\'fixture-reviewed\'')).rejects.toMatchObject({ code: '42501' })
})

it('does not disclose metadata across workspace/mandate, with event scope or invalid session', async () => {
  for (const response of [
    await request('other'), await request('owner', { workspace: 'fixture-other' }), await request('lead'),
    await request('assistant', { mandate: 'owner' }), await request('assistant', { session: 'owner' }),
    await request('revoked'), await request('expired'),
  ]) {
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: { code: 'not_found' } })
  }
  const unauthenticated = await request('owner', { access: false })
  expect(unauthenticated.status).toBe(401)
  const empty = await request('other', { workspace: 'fixture-other' })
  expect(await empty.json()).toMatchObject({ status: 'ok', matchCount: 0, unindexedDocumentCount: 0, matches: [] })
})

it('does not serve outside development, accept free text/duplicate controls or enable writes', async () => {
  expect((await request('owner', { mode: 'staging' })).status).toBe(404)
  for (const bad of [
    query + '&limit=1&limit=2', query + '&text=ad-hoc', query + '&limit=21',
    'concept=free-text', 'concept=rekonsiliasi-kas&includeNarrower=1',
  ]) expect((await request('owner', { query: bad })).status).toBe(400)
  expect((await router.request(origin + '/api/v1/fixtures/workspaces/fixture-office/mandates/fixture-owner-mandate/document-concepts', {
    method: 'POST',
  }, env)).status).toBe(404)
})

it('applies governed facets only within the exact persisted workspace, mandate and current version', async () => {
  const selected = query + '&module=finance&division=fixture-division-finance&documentType=transfer-evidence'
  const owner = await request('owner', { query: selected + '&classification=confidential' })
  expect(owner.status).toBe(200)
  expect(owner.headers.get('Cache-Control')).toBe('no-store')
  expect(await owner.json()).toEqual({
    status: 'ok', synthetic: true, taxonomyVersion: 'fixture-taxonomy-v1',
    concept: 'pertanggungjawaban-keuangan', matchCount: 1, coverage: 'partial', unindexedDocumentCount: 1,
    facets: { module: 'finance', division: 'fixture-division-finance', documentType: 'transfer-evidence', classification: 'confidential' },
    matches: [{
      documentId: 'fixture-local', documentVersion: 2, concept: 'rekonsiliasi-kas', relation: 'narrower', distance: 1,
    }],
  })
  expect(await (await request('assistant', { query: selected + '&classification=office' })).json())
    .toMatchObject({ matchCount: 1, coverage: 'reviewed_fixture', matches: [{ documentId: 'fixture-other-mandate-only' }] })
  expect(await (await request('assistant', { query: selected + '&classification=confidential' })).json())
    .toMatchObject({ matchCount: 0, coverage: 'reviewed_fixture', matches: [] })
  const denied = await request('owner', { workspace: 'fixture-other', query: selected })
  expect(denied.status).toBe(404)
  expect(await denied.json()).toEqual({ error: { code: 'not_found' } })
  const ungranted = await request('other', { workspace: 'fixture-other', query: selected })
  expect(await ungranted.json()).toMatchObject({ matchCount: 0, coverage: 'reviewed_fixture', matches: [] })
  const revoked = await request('revoked', { query: selected })
  expect(revoked.status).toBe(404)
  for (const suffix of ['&module=pora', '&classification=office-private', '&division=real-id', '&documentType=free-text', '&classification=']) {
    expect((await request('owner', { query: selected + suffix })).status).toBe(400)
  }
  await expect(db.query('UPDATE ayn_concept_fixture.document_facets SET classification=\'office\'')).rejects.toMatchObject({ code: '42501' })
})
