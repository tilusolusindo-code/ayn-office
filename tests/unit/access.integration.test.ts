import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { runScheduledTeamReminders } from '../../apps/api/src/team/reminders'
import { hashToken, opaqueToken } from '../../apps/api/src/access/repository'
import { ACCEPT_INVITATION_PATH, ACCESS_NOTIFICATIONS_PATH, SESSION_PATH, approvalPath, approvalsPage, accessNotificationRead, accessNotificationsPage, delegatedInvitationIssued, delegatedInvitationList, delegatedMandateList, delegationPath, delegationScopes, sessionResponse, teamMembersPage, teamPath, teamTasksPage, teamCommentsPage } from '../../packages/contracts/src/index'
import type { AccessRole } from '../../packages/contracts/src/index'

import { startAccessHarness, testAudience as audience, testEmail as email } from '../support/access'
const origin = 'https://ayn-office.example.invalid'
const scopePath = (event?: string, division?: string) =>
  `/api/v1/access/workspaces/office${event ? `?event=${event}${division ? `&division=${division}` : ''}` : ''}`

let harness: Awaited<ReturnType<typeof startAccessHarness>>
let database: typeof harness.database
const assertion: typeof harness.assertion = (...args) => harness.assertion(...args)

function request(path: string, options: {
  method?: string
  jwt?: string
  cookie?: string
  token?: string
  body?: object
  requestOrigin?: string
} = {}) {
  const headers = new Headers({
    Origin: options.requestOrigin ?? origin,
  })
  if (options.jwt) headers.set('Cf-Access-Jwt-Assertion', options.jwt)
  if (options.cookie) headers.set('Cookie', options.cookie)
  const body = options.token ? { token: options.token } : options.body
  if (body) headers.set('Content-Type', 'application/json')
  return harness.app.request(origin + path, {
    method: options.method,
    body: body ? JSON.stringify(body) : undefined,
    headers,
  }, harness.bindings)
}

async function invite(subject: string, role: AccessRole, options: {
  workspace?: string; event?: string; division?: string; parent?: string; expired?: boolean; duration?: number
} = {}) {
  const id = crypto.randomUUID()
  const token = opaqueToken()
  const now = Math.floor(Date.now() / 1000)
  await database.prepare(`
    INSERT INTO invitations (
      id, token_hash, email, role, workspace_id, event_id, division_id, parent_id, issued_at, expires_at, membership_expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, await hashToken(token), email(subject), role, options.workspace ?? 'office', options.event ?? null,
    options.division ?? null, options.parent ?? null, now - 60, options.expired ? now - 1 : now + 120,
    now + (options.duration ?? 3600)).run()
  return { id, token }
}

async function accept(jwt: string, token: string) {
  return request(ACCEPT_INVITATION_PATH, { method: 'POST', jwt, token })
}

async function grant(subject: string, role: AccessRole, options?: Parameters<typeof invite>[2]) {
  const invitation = await invite(subject, role, options)
  const jwt = await assertion(subject)
  const response = await accept(jwt, invitation.token)
  expect(response.status, await response.text()).toBe(204)
  return { ...invitation, jwt }
}

async function login(jwt: string) {
  const response = await request(SESSION_PATH, { method: 'POST', jwt })
  expect(response.status, await response.text()).toBe(204)
  const header = response.headers.get('set-cookie') ?? ''
  expect(header).toContain('Secure')
  expect(header).toContain('HttpOnly')
  expect(header).toContain('SameSite=Strict')
  return header.split(';')[0]!
}

beforeAll(async () => {
  harness = await startAccessHarness()
  database = harness.database
  await database.batch([
    database.prepare("INSERT INTO workspaces VALUES ('office', 'Kantor Sintetis'), ('other', 'Workspace Lain')"),
    database.prepare("INSERT INTO access_events VALUES ('office', 'event-a', 'Kegiatan A'), ('office', 'event-b', 'Kegiatan B'), ('other', 'event-a', 'Kegiatan Lain')"),
    database.prepare("INSERT INTO access_divisions VALUES ('office', 'event-a', 'div-a', 'Divisi A'), ('office', 'event-a', 'div-b', 'Divisi B'), ('office', 'event-b', 'div-a', 'Divisi A')"),
  ])
}, 15_000)

afterAll(async () => { await harness?.runtime.dispose() })

describe('IAM dengan Hono, JWT RS256 dan D1 lokal', () => {
  it('memerlukan JWT valid, origin yang sama, dan mandat aktif sebelum membuka sesi', async () => {
    const token = await assertion('uninvited')
    expect((await request(SESSION_PATH, { method: 'POST' })).status).toBe(401)
    expect((await request(SESSION_PATH, { method: 'POST', jwt: token, requestOrigin: 'https://other.example.invalid' })).status).toBe(403)
    expect((await request(SESSION_PATH, { method: 'POST', jwt: await assertion('uninvited', 'b'.repeat(64)) })).status).toBe(401)
    expect((await request(SESSION_PATH, { method: 'POST', jwt: await assertion('uninvited', audience, '-1s') })).status).toBe(401)
    expect((await request(SESSION_PATH, { method: 'POST', jwt: `${token}!` })).status).toBe(401)
    expect((await request(SESSION_PATH, { method: 'POST', jwt: token })).status).toBe(403)
  })

  it('mengikat undangan ke email dan menyelesaikan dua penukaran paralel tepat satu kali', async () => {
    const { token, id } = await invite('recipient', 'owner')
    const jwt = await assertion('recipient')
    expect((await accept(await assertion('someone-else'), token)).status).toBe(403)
    const responses = await Promise.all([accept(jwt, token), accept(jwt, token)])
    expect(responses.map((response) => response.status).sort()).toEqual([204, 403])
    const stored = await database.prepare('SELECT token_hash, accepted_subject FROM invitations WHERE id = ?').bind(id).first()
    expect(stored).toEqual({ token_hash: await hashToken(token), accepted_subject: 'recipient' })
    expect(await database.prepare("SELECT count(*) FROM access_audit WHERE target_id = ? AND action = 'invitation.accepted'").bind(id).first<number>('count(*)')).toBe(1)
    const expired = await invite('late', 'owner', { expired: true })
    expect((await accept(await assertion('late'), expired.token)).status).toBe(403)
    expect(await database.prepare("SELECT subject FROM identities WHERE subject IN ('late', 'someone-else')").first()).toBeNull()

    const cookie = await login(jwt)
    const session = await request(SESSION_PATH, { jwt, cookie })
    expect(sessionResponse.parse(await session.json())).toMatchObject({
      email: email('recipient'), mandates: [{ role: 'owner', workspaceName: 'Kantor Sintetis' }],
    })
    expect((await request(scopePath('event-b'), { jwt, cookie })).status).toBe(204)
    expect((await request('/api/v1/access/workspaces/other?event=event-a', { jwt, cookie })).status).toBe(404)
    expect((await request(SESSION_PATH, { jwt: await assertion('forged-user'), cookie })).status).toBe(401)
    expect((await request(SESSION_PATH, { method: 'DELETE', jwt, cookie })).status).toBe(204)
    expect((await request(SESSION_PATH, { jwt, cookie })).status).toBe(401)
  })

  it('membatasi lingkup, jabatan dan masa mandat turunan serta mencabut rantai secara independen', async () => {
    const owner = await grant('owner', 'owner', { duration: 7200 })
    const assistant = await grant('assistant', 'assistant', { parent: owner.id, duration: 6000 })
    const leadA = await grant('lead-a', 'event_lead', { parent: assistant.id, event: 'event-a', duration: 5500 })
    const leadB = await grant('lead-b', 'event_lead', { parent: assistant.id, event: 'event-b', duration: 5500 })
    const divisionA = await grant('division-a', 'division_lead', { parent: leadA.id, event: 'event-a', division: 'div-a', duration: 5000 })
    const divisionB = await grant('division-b', 'division_lead', { parent: leadB.id, event: 'event-b', division: 'div-a', duration: 5000 })
    const memberA = await grant('member', 'member', { parent: divisionA.id, event: 'event-a', division: 'div-a' })

    const invalid = [
      { role: 'member', options: { parent: divisionA.id, event: 'event-a', division: 'div-b' } },
      { role: 'member', options: { parent: divisionA.id, event: 'event-b', division: 'div-a' } },
      { role: 'member', options: { parent: divisionA.id, event: 'event-a', division: 'div-a', duration: 7000 } },
      { role: 'assistant', options: { parent: divisionA.id } },
      { role: 'event_lead', options: { parent: assistant.id, workspace: 'other', event: 'event-a' } },
    ] satisfies { role: AccessRole; options: Parameters<typeof invite>[2] }[]
    for (const { role, options } of invalid) {
      const { token } = await invite('overreach', role, options)
      expect((await accept(await assertion('overreach'), token)).status).toBe(403)
    }

    const cookie = await login(memberA.jwt)
    const requester = { jwt: memberA.jwt, cookie }
    expect((await request(scopePath('event-a', 'div-a'), requester)).status).toBe(204)
    expect((await request(scopePath('event-a', 'div-b'), requester)).status).toBe(404)
    expect((await request(scopePath('event-b', 'div-a'), requester)).status).toBe(404)
    expect((await request(scopePath(), requester)).status).toBe(404)
    await grant('member', 'member', { parent: divisionB.id, event: 'event-b', division: 'div-a' })
    expect((await request(scopePath('event-b', 'div-a'), requester)).status).toBe(204)

    await database.prepare('UPDATE mandates SET revoked_at = unixepoch() WHERE id = ?').bind(leadA.id).run()
    expect((await request(scopePath('event-a', 'div-a'), requester)).status).toBe(404)
    expect((await request(scopePath('event-b', 'div-a'), requester)).status).toBe(204)

    await database.prepare('UPDATE mandates SET starts_at = unixepoch() - 60, expires_at = unixepoch() - 1 WHERE id = ?').bind(leadB.id).run()
    expect((await request(scopePath('event-b', 'div-a'), requester)).status).toBe(404)
    expect((await request(SESSION_PATH, requester)).status).toBe(401)
    expect(await database.prepare("SELECT count(*) FROM mandates WHERE subject = 'member'").first<number>('count(*)')).toBe(2)
  })
})

describe('API undangan berjenjang', () => {
  const expiresIn = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString()
  const invitations = (id: string) => delegationPath(id) + '/invitations'

  it('menerbitkan, menukarkan, dan mencatat riwayat undangan sepanjang rantai mandat', async () => {
    const root = await grant('api-root', 'owner', { duration: 7200 })
    const issue = async (
      parent: { id: string; jwt: string }, subject: string, role: AccessRole, scopeId: string | null, duration: number,
    ) => {
      const cookie = await login(parent.jwt)
      const path = invitations(parent.id)
      const body = { email: email(subject), role, scopeId, membershipExpiresAt: expiresIn(duration) }
      const created = await request(path, { method: 'POST', jwt: parent.jwt, cookie, body })
      expect(created.status, await created.clone().text()).toBe(201)
      expect(created.headers.get('Cache-Control')).toBe('no-store')
      const issued = delegatedInvitationIssued.parse(await created.json())
      expect((await request(path, { method: 'POST', jwt: parent.jwt, cookie, body })).status).toBe(409)
      const jwt = await assertion(subject)
      expect((await accept(await assertion('different-email'), issued.token)).status).toBe(403)
      expect((await accept(jwt, issued.token)).status).toBe(204)
      expect((await accept(jwt, issued.token)).status).toBe(403)
      const history = await request(path, { jwt: parent.jwt, cookie })
      const json = await history.text()
      expect(json).not.toContain(issued.token)
      expect(delegatedInvitationList.parse(JSON.parse(json)).entries).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: issued.id, status: 'accepted', email: email(subject) }),
      ]))
      expect(await database.prepare('SELECT token_hash FROM invitations WHERE id = ?').bind(issued.id)
        .first('token_hash')).toBe(await hashToken(issued.token))
      return { id: issued.id, jwt }
    }
    const officer = await issue(root, 'api-assistant', 'assistant', null, 6300)
    const chair = await issue(officer, 'api-event-lead', 'event_lead', 'event-a', 5200)
    const division = await issue(chair, 'api-division-lead', 'division_lead', 'div-a', 4100)
    const member = await issue(division, 'api-member', 'member', null, 3000)
    const cookie = await login(member.jwt)
    expect((await request(scopePath('event-a', 'div-a'), { jwt: member.jwt, cookie })).status).toBe(204)
    expect((await request(scopePath('event-b', 'div-a'), { jwt: member.jwt, cookie })).status).toBe(404)
    expect((await request(invitations(member.id), { jwt: member.jwt, cookie })).status).toBe(404)
  })

  it('menolak akses silang, CSRF, pelampauan mandat dan penggunaan tautan yang ditarik atau kedaluwarsa', async () => {
    const root = await grant('restrict-root', 'owner', { duration: 7200 })
    const assistant = await grant('restrict-assistant', 'assistant', { parent: root.id, duration: 6500 })
    const chairA = await grant('restrict-event-a', 'event_lead', { parent: assistant.id, event: 'event-a', duration: 5000 })
    const chairB = await grant('restrict-event-b', 'event_lead', { parent: assistant.id, event: 'event-b', duration: 4000 })
    const actor = { jwt: chairB.jwt, cookie: await login(chairB.jwt) }
    const outsider = { jwt: chairA.jwt, cookie: await login(chairA.jwt) }
    const path = invitations(chairB.id)
    const create = (emailSubject: string, role: AccessRole, scopeId: string, duration: number) => ({
      email: email(emailSubject), role, scopeId, membershipExpiresAt: expiresIn(duration),
    })
    const body = create('restrict-recipient', 'division_lead', 'div-a', 3000)
    expect((await request(path)).status).toBe(401)
    expect((await request(path, outsider)).status).toBe(404)
    expect((await request(path, { ...outsider, method: 'POST', body })).status).toBe(404)
    expect((await request(path, { ...actor, method: 'POST', body, requestOrigin: 'https://other.example.invalid' })).status).toBe(403)
    const scope = await request(delegationPath(chairB.id) + '/scopes', actor)
    expect(delegationScopes.parse(await scope.json())).toEqual({
      roles: [{ role: 'division_lead', scope: 'division' }],
      options: [{ id: 'div-a', name: 'Divisi A' }],
      next: null,
    })
    for (const invalid of [
      create('restrict-recipient', 'division_lead', 'div-b', 3000),
      create('restrict-recipient', 'division_lead', 'div-a', 5000),
      create('restrict-recipient', 'event_lead', 'div-a', 3000),
    ]) {
      expect((await request(path, { ...actor, method: 'POST', body: invalid })).status).toBe(409)
    }
    const concurrent = await Promise.all([1, 2].map(() => request(path, { ...actor, method: 'POST', body })))
    expect(concurrent.map((response) => response.status).sort()).toEqual([201, 409])
    const created = concurrent.find((response) => response.status === 201)!
    const issued = delegatedInvitationIssued.parse(await created.json())
    const foreignDelete = invitations(chairA.id) + '/' + issued.id
    expect((await request(foreignDelete, { ...outsider, method: 'DELETE' })).status).toBe(404)
    const target = path + '/' + issued.id
    expect((await request(target, { ...actor, method: 'DELETE' })).status).toBe(204)
    expect((await request(target, { ...actor, method: 'DELETE' })).status).toBe(404)
    const recipient = await assertion('restrict-recipient')
    expect((await accept(recipient, issued.token)).status).toBe(403)
    const renewed = await request(path, { ...actor, method: 'POST', body })
    const expired = delegatedInvitationIssued.parse(await renewed.json())
    await database.prepare('UPDATE invitations SET issued_at = unixepoch() - 60, expires_at = unixepoch() - 1 WHERE id = ?')
      .bind(expired.id).run()
    expect((await accept(recipient, expired.token)).status).toBe(403)
    const history = await request(path, actor)
    expect(delegatedInvitationList.parse(await history.json()).entries.map((entry) => entry.status).sort()).toEqual(['expired', 'revoked'])
    expect(await database.prepare('SELECT action FROM access_audit WHERE target_id = ? ORDER BY rowid').bind(issued.id)
      .all().then((rows) => rows.results)).toEqual([{ action: 'invitation.issued' }, { action: 'invitation.revoked' }])
  })
})

it('memperpanjang hanya mandat langsung yang aktif dan mencabut satu cabang dengan audit atomik', async () => {
  const root = await grant('lifecycle-root', 'owner', { duration: 7200 })
  const assistant = await grant('lifecycle-pa', 'assistant', { parent: root.id, duration: 6300 })
  const chairA = await grant('lifecycle-chair-a', 'event_lead', { parent: assistant.id, event: 'event-a', duration: 5000 })
  const chairB = await grant('lifecycle-chair-b', 'event_lead', { parent: assistant.id, event: 'event-b', duration: 5000 })
  const lead = await grant('lifecycle-shared', 'division_lead', { parent: chairA.id, event: 'event-a', division: 'div-a', duration: 4000 })
  const other = await grant('lifecycle-shared', 'division_lead', { parent: chairB.id, event: 'event-b', division: 'div-a', duration: 3900 })
  const pending = await invite('lifecycle-recipient', 'member', {
    parent: lead.id, event: 'event-a', division: 'div-a', duration: 3600,
  })
  const member = await grant('lifecycle-member', 'member', {
    parent: lead.id, event: 'event-a', division: 'div-a', duration: 3500,
  })
  const actor = { jwt: assistant.jwt, cookie: await login(assistant.jwt) }
  const managerA = { jwt: chairA.jwt, cookie: await login(chairA.jwt) }
  const assignee = { jwt: lead.jwt, cookie: await login(lead.jwt) }
  const descendant = { jwt: member.jwt, cookie: await login(member.jwt) }
  const managed = (parentId: string) => delegationPath(parentId) + '/mandates'
  const direct = (parentId: string, childId: string) => managed(parentId) + '/' + childId

  expect((await request(managed(assistant.id))).status).toBe(401)
  expect((await request(managed(assistant.id), managerA)).status).toBe(404)
  const listed = await request(managed(assistant.id), actor)
  expect(listed.headers.get('Cache-Control')).toBe('no-store')
  const page = delegatedMandateList.parse(await listed.json())
  expect(page.entries.map(({ id }) => id).sort()).toEqual([chairA.id, chairB.id].sort())
  const expiresAt = (id: string) => database.prepare('SELECT expires_at FROM mandates WHERE id = ?').bind(id).first<number>('expires_at')
  const iso = (seconds: number) => new Date(seconds * 1000).toISOString()
  const previous = (await expiresAt(chairA.id))!
  const originalLeadExpiry = await expiresAt(lead.id)
  const newExpiry = previous + 600
  const body = { expectedExpiresAt: iso(previous), expiresAt: iso(newExpiry) }
  const patch = { ...actor, method: 'PATCH', body }

  expect((await request(direct(assistant.id, lead.id), patch)).status).toBe(404)
  expect((await request(direct(chairA.id, other.id), { ...managerA, method: 'DELETE' })).status).toBe(404)
  expect((await request(direct(assistant.id, chairA.id), { ...patch, requestOrigin: 'https://elsewhere.example.invalid' })).status).toBe(403)
  expect((await request(direct(assistant.id, chairA.id), { ...patch, body: { ...body, expiresAt: iso(previous + 1600) } })).status).toBe(409)
  expect((await request(direct(assistant.id, chairA.id), { ...patch, body: { ...body, expiresAt: iso(previous - 60) } })).status).toBe(409)
  const updated = await Promise.all([1, 2].map(() => request(direct(assistant.id, chairA.id), patch)))
  expect(updated.map(({ status }) => status).sort()).toEqual([204, 409])
  expect(await expiresAt(chairA.id)).toBe(newExpiry)
  expect(await expiresAt(lead.id)).toBe(originalLeadExpiry)
  expect((await request(scopePath('event-a', 'div-a'), descendant)).status).toBe(204)

  expect((await request(direct(assistant.id, chairA.id), { ...actor, method: 'DELETE' })).status).toBe(204)
  expect((await request(direct(assistant.id, chairA.id), patch)).status).toBe(404)
  expect((await request(direct(assistant.id, chairA.id), { ...actor, method: 'DELETE' })).status).toBe(404)
  expect((await request(scopePath('event-a', 'div-a'), descendant)).status).toBe(404)
  expect((await request(scopePath('event-a', 'div-a'), assignee)).status).toBe(404)
  expect((await request(scopePath('event-b', 'div-a'), assignee)).status).toBe(204)
  expect((await accept(await assertion('lifecycle-recipient'), pending.token)).status).toBe(403)
  expect(await database.prepare('SELECT count(*) FROM mandates WHERE id IN (?, ?)').bind(lead.id, member.id)
    .first<number>('count(*)')).toBe(2)
  const audit = await database.prepare(`
    SELECT action, actor_subject, previous_expires_at, new_expires_at FROM access_audit
    WHERE target_id = ? AND action IN ('mandate.renewed', 'mandate.revoked') ORDER BY id
  `).bind(chairA.id).all()
  expect(audit.results).toEqual([
    { action: 'mandate.renewed', actor_subject: 'lifecycle-pa', previous_expires_at: previous, new_expires_at: newExpiry },
    { action: 'mandate.revoked', actor_subject: 'lifecycle-pa', previous_expires_at: newExpiry, new_expires_at: null },
  ])
})

it('menyerahkan satu jabatan secara atomik dengan lingkup, masa berlaku, dan tim aktif yang sama', async () => {
  const root = await grant('handover-owner', 'owner', { duration: 7200 })
  const assistant = await grant('handover-pa', 'assistant', { parent: root.id, duration: 6500 })
  const incumbent = await grant('handover-current', 'event_lead', { parent: assistant.id, event: 'event-a', duration: 5300 })
  const independent = await grant('handover-current', 'event_lead', { parent: assistant.id, event: 'event-b', duration: 5100 })
  const division = await grant('handover-division', 'division_lead', { parent: incumbent.id, event: 'event-a', division: 'div-a', duration: 3800 })
  const member = await grant('handover-member', 'member', { parent: division.id, event: 'event-a', division: 'div-a' })
  const pending = await invite('handover-pending', 'division_lead', {
    parent: incumbent.id, event: 'event-a', division: 'div-b', duration: 3600,
  })
  const actor = { jwt: assistant.jwt, cookie: await login(assistant.jwt) }
  const formerActor = { jwt: incumbent.jwt, cookie: await login(incumbent.jwt) }
  const assignee = { jwt: member.jwt, cookie: await login(member.jwt) }
  const path = delegationPath(assistant.id)
  const incumbentPath = path + '/mandates/' + incumbent.id
  const handoverPath = incumbentPath + '/handover'
  const previousExpiry = (await database.prepare('SELECT expires_at FROM mandates WHERE id = ?')
    .bind(incumbent.id).first<number>('expires_at'))!
  const iso = (seconds: number) => new Date(seconds * 1000).toISOString()
  const body = { email: email('handover-next'), expectedExpiresAt: iso(previousExpiry) }
  const issue = async (target: string, options = actor, data = body) =>
    request(target, { ...options, method: 'POST', body: data })
  expect((await issue(handoverPath, formerActor)).status).toBe(404)
  expect((await issue(path + '/mandates/' + division.id + '/handover')).status).toBe(404)
  expect((await issue(handoverPath, actor, { ...body, email: email('handover-current') })).status).toBe(409)

  const initial = await issue(handoverPath)
  expect(initial.status, await initial.clone().text()).toBe(201)
  const stale = delegatedInvitationIssued.parse(await initial.json())
  const renewed = previousExpiry + 120
  expect((await request(incumbentPath, {
    ...actor, method: 'PATCH', body: { expectedExpiresAt: iso(previousExpiry), expiresAt: iso(renewed) },
  })).status).toBe(204)
  const recipient = await assertion('handover-next')
  expect((await accept(recipient, stale.token)).status).toBe(403)

  const offered = await Promise.all([1, 2].map(() => issue(handoverPath, actor, { ...body, expectedExpiresAt: iso(renewed) })))
  expect(offered.map(({ status }) => status).sort()).toEqual([201, 409])
  const issued = delegatedInvitationIssued.parse(await offered.find(({ status }) => status === 201)!.json())
  expect(issued.membershipExpiresAt).toBe(iso(renewed))
  expect((await accept(await assertion('incorrect-handover-email'), issued.token)).status).toBe(403)
  expect((await request(scopePath('event-a'), formerActor)).status).toBe(204)
  expect((await request(scopePath('event-a', 'div-a'), assignee)).status).toBe(204)
  const accepted = await Promise.all([accept(recipient, issued.token), accept(recipient, issued.token)])
  expect(accepted.map(({ status }) => status).sort()).toEqual([204, 403])

  const receiver = { jwt: recipient, cookie: await login(recipient) }
  expect((await request(scopePath('event-a'), receiver)).status).toBe(204)
  expect((await request(scopePath('event-b'), receiver)).status).toBe(404)
  expect((await request(scopePath('event-a'), formerActor)).status).toBe(404)
  expect((await request(scopePath('event-b'), formerActor)).status).toBe(204)
  expect((await request(scopePath('event-a', 'div-a'), assignee)).status).toBe(204)
  expect((await accept(await assertion('handover-pending'), pending.token)).status).toBe(403)
  expect(await database.prepare('SELECT parent_id FROM mandates WHERE id = ?').bind(division.id).first('parent_id')).toBe(issued.id)
  expect(await database.prepare('SELECT parent_id FROM mandates WHERE id = ?').bind(independent.id).first('parent_id')).toBe(assistant.id)
  expect(await database.prepare('SELECT previous_mandate_id FROM access_audit WHERE target_id = ? AND action = ?')
    .bind(issued.id, 'mandate.handover.accepted').first('previous_mandate_id')).toBe(incumbent.id)
  const history = await request(path + '/invitations', actor)
  expect(delegatedInvitationList.parse(await history.json()).entries).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: stale.id, status: 'invalidated', replacesMandateId: incumbent.id }),
    expect.objectContaining({ id: issued.id, status: 'accepted', replacesMandateId: incumbent.id }),
  ]))
  const notices = await request(ACCESS_NOTIFICATIONS_PATH, receiver)
  expect(accessNotificationsPage.parse(await notices.json()).entries).toEqual([
    expect.objectContaining({ kind: 'handover', scope: { workspaceName: 'Kantor Sintetis', eventName: 'Kegiatan A', divisionName: null } }),
  ])
})

describe('kotak masuk perubahan akses', () => {
  const path = ACCESS_NOTIFICATIONS_PATH
  const read = (id: string) => path + '/' + id + '/read'

  it('mengikat notifikasi kepada penerima dan menyembunyikan detail dari cakupan yang dicabut atau kedaluwarsa', async () => {
    const owner = await grant('notice-owner', 'owner', { duration: 6800 })
    const assistant = await grant('notice-pa', 'assistant', { parent: owner.id, duration: 5500 })
    const leadA = await grant('notice-recipient', 'event_lead', {
      parent: assistant.id, event: 'event-a', duration: 4500,
    })
    const leadB = await grant('notice-recipient', 'event_lead', {
      parent: assistant.id, event: 'event-b', duration: 4500,
    })
    const actor = { jwt: assistant.jwt, cookie: await login(assistant.jwt) }
    const recipient = { jwt: leadA.jwt, cookie: await login(leadA.jwt) }
    const observe = async () => {
      const response = await request(path, recipient)
      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      return accessNotificationsPage.parse(await response.json()).entries
    }

    expect((await request(path)).status).toBe(401)
    expect((await request(path, { jwt: actor.jwt, cookie: recipient.cookie })).status).toBe(401)
    const original = await observe()
    expect(original).toHaveLength(2)
    const specific = original.find((entry) => entry.scope?.eventName === 'Kegiatan A')!
    expect(specific).toMatchObject({ kind: 'granted', readAt: null })
    expect((await request(read(specific.id), { ...actor, method: 'PATCH' })).status).toBe(404)
    expect((await request(read(specific.id), {
      ...recipient, method: 'PATCH', requestOrigin: 'https://another.example.invalid',
    })).status).toBe(403)
    const readOnce = await request(read(specific.id), { ...recipient, method: 'PATCH' })
    const readAgain = await request(read(specific.id), { ...recipient, method: 'PATCH' })
    expect(readOnce.status).toBe(200)
    expect(accessNotificationRead.parse(await readAgain.json())).toEqual(accessNotificationRead.parse(await readOnce.json()))
    const secondSession = { jwt: leadA.jwt, cookie: await login(leadA.jwt) }
    const secondInbox = await request(path, secondSession)
    expect(accessNotificationsPage.parse(await secondInbox.json()).entries.find(({ id }) => id === specific.id)?.readAt)
      .not.toBeNull()

    const scope = delegationPath(assistant.id) + '/mandates/' + leadA.id
    const expiry = (await database.prepare('SELECT expires_at FROM mandates WHERE id = ?').bind(leadA.id).first<number>('expires_at'))!
    expect((await request(scope, {
      ...actor, method: 'PATCH', body: { expectedExpiresAt: new Date(expiry * 1000).toISOString(), expiresAt: new Date((expiry + 120) * 1000).toISOString() },
    })).status).toBe(204)
    expect((await observe()).find(({ kind }) => kind === 'renewed')?.scope?.eventName).toBe('Kegiatan A')
    expect((await request(scope, { ...actor, method: 'DELETE' })).status).toBe(204)

    const revoked = await observe()
    expect(revoked).toHaveLength(2)
    expect(revoked).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'revoked', scope: null }),
      expect.objectContaining({ kind: 'granted', scope: expect.objectContaining({ eventName: 'Kegiatan B' }) }),
    ]))
    expect(JSON.stringify(revoked)).not.toContain('Kegiatan A')
    expect((await request(read(specific.id), { ...recipient, method: 'PATCH' })).status).toBe(404)
    const generic = revoked.find(({ kind }) => kind === 'revoked')!
    expect((await request(read(generic.id), { ...recipient, method: 'PATCH' })).status).toBe(200)

    await grant('notice-recipient', 'owner', { workspace: 'other' })
    await database.prepare('UPDATE mandates SET starts_at = unixepoch() - 60, expires_at = unixepoch() - 1 WHERE id = ?').bind(leadB.id).run()
    expect(await observe()).toEqual([
      expect.objectContaining({ kind: 'granted', scope: expect.objectContaining({ workspaceName: 'Workspace Lain' }) }),
    ])
    expect((await request(read(generic.id), { ...recipient, method: 'PATCH' })).status).toBe(404)
    await request(SESSION_PATH, { ...recipient, method: 'DELETE' })
    expect((await request(path, recipient)).status).toBe(401)
  })

  it('mengambil halaman secara stabil ketika banyak kejadian memiliki waktu yang sama', async () => {
    const owner = await grant('notice-pagination', 'owner')
    const actor = { jwt: owner.jwt, cookie: await login(owner.jwt) }
    const instant = Math.floor(Date.now() / 1000)
    await database.batch(Array.from({ length: 22 }, () => database.prepare(`
      INSERT INTO access_audit (action, actor_subject, target_id, occurred_at)
      VALUES ('mandate.renewed', 'notice-pagination', ?, ?)
    `).bind(owner.id, instant)))
    expect((await request(path + '?beforeAt=' + new Date(instant * 1000).toISOString(), actor)).status).toBe(400)
    const first = accessNotificationsPage.parse(await (await request(path, actor)).json())
    expect(first.entries).toHaveLength(20)
    const query = new URLSearchParams({ beforeAt: first.next!.at, beforeId: first.next!.id })
    const second = accessNotificationsPage.parse(await (await request(path + '?' + query, actor)).json())
    expect(second.entries).toHaveLength(3)
    expect(second.next).toBeNull()
    expect(new Set([...first.entries, ...second.entries].map(({ id }) => id)).size).toBe(23)
  })
})

describe('Team Office', () => {
  it('membatasi direktori dan penugasan pada mandat yang tepat dan mencatat siklus tugas', async () => {
    const owner = await grant('tasks-owner', 'owner', { duration: 6900 })
    const assistant = await grant('tasks-assistant', 'assistant', { parent: owner.id, duration: 6400 })
    const chairA = await grant('tasks-chair-a', 'event_lead', { parent: assistant.id, event: 'event-a', duration: 5600 })
    const chairB = await grant('tasks-chair-b', 'event_lead', { parent: assistant.id, event: 'event-b', duration: 5500 })
    const leadA = await grant('tasks-lead-a', 'division_lead', { parent: chairA.id, event: 'event-a', division: 'div-a', duration: 5000 })
    const leadB = await grant('tasks-lead-b', 'division_lead', { parent: chairB.id, event: 'event-b', division: 'div-a', duration: 4900 })
    const first = await grant('tasks-staff', 'member', { parent: leadA.id, event: 'event-a', division: 'div-a', duration: 4000 })
    const second = await grant('tasks-staff', 'member', { parent: leadB.id, event: 'event-b', division: 'div-a', duration: 4000 })
    const manager = { jwt: leadA.jwt, cookie: await login(leadA.jwt) }
    const otherManager = { jwt: leadB.jwt, cookie: await login(leadB.jwt) }
    const staff = { jwt: first.jwt, cookie: await login(first.jwt) }
    const paths = (id: string) => ({ members: teamPath(id) + '/members', tasks: teamPath(id) + '/tasks' })
    const limited = paths(leadA.id)
    expect((await request(limited.members)).status).toBe(401)
    expect((await request(limited.members, otherManager)).status).toBe(404)
    const directory = await request(limited.members, manager)
    expect(directory.headers.get('Cache-Control')).toBe('no-store')
    expect(teamMembersPage.parse(await directory.json()).entries).toEqual([
      expect.objectContaining({ mandateId: first.id, email: email('tasks-staff'), eventName: 'Kegiatan A' }),
    ])
    const staffDirectory = await request(paths(first.id).members, staff)
    expect(teamMembersPage.parse(await staffDirectory.json()).entries).toEqual([])

    const body = {
      id: crypto.randomUUID(), assigneeMandateId: first.id, title: 'Ringkasan panitia', description: 'Draf singkat',
      dueAt: new Date(Date.now() + 1800_000).toISOString(),
    }
    const create = (target: string, actor = manager, input = body) => request(target, { ...actor, method: 'POST', body: input })
    expect((await create(limited.tasks, manager, { ...body, assigneeMandateId: second.id })).status).toBe(404)
    expect((await create(limited.tasks, manager, { ...body, dueAt: new Date(Date.now() + 4100_000).toISOString() })).status).toBe(409)
    expect((await create(paths(first.id).tasks, staff)).status).toBe(404)
    const replies = await Promise.all([create(limited.tasks), create(limited.tasks)])
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 201])
    expect((await create(limited.tasks, manager, { ...body, title: 'Judul berbeda' })).status).toBe(409)

    const notices = async (actor = staff) => accessNotificationsPage.parse(
      await (await request(ACCESS_NOTIFICATIONS_PATH, actor)).json()
    ).entries.filter((entry) => entry.task?.title === body.title)
    const assigned = (await notices())[0]!
    expect(assigned).toMatchObject({
      kind: 'task_assigned', readAt: null, scope: { eventName: 'Kegiatan A' }, task: { title: body.title },
    })
    expect(await notices(otherManager)).toEqual([])
    const readPath = ACCESS_NOTIFICATIONS_PATH + '/' + assigned.id + '/read'
    expect((await request(readPath, { ...otherManager, method: 'PATCH' })).status).toBe(404)
    expect((await request(readPath, { ...staff, method: 'PATCH', requestOrigin: 'https://other.example.invalid' })).status).toBe(403)
    const firstRead = await request(readPath, { ...staff, method: 'PATCH' })
    expect(firstRead.status).toBe(200)
    expect(await (await request(readPath, { ...staff, method: 'PATCH' })).json()).toEqual(await firstRead.json())
    expect((await notices({ jwt: first.jwt, cookie: await login(first.jwt) }))[0]?.readAt).not.toBeNull()

    // Repeated Cron invocations (including overlapping invocations) produce one reminder.
    await Promise.all([runScheduledTeamReminders(harness.bindings), runScheduledTeamReminders(harness.bindings)])
    expect((await notices()).filter(({ kind }) => kind === 'task_due_soon')).toHaveLength(1)
    expect(await notices(otherManager)).toEqual([])
    // Advance the task clock using the synthetic fixture, leaving the active mandate unchanged.
    await database.prepare('UPDATE team_tasks SET created_at = unixepoch() - 120, due_at = unixepoch() - 1 WHERE id = ?')
      .bind(body.id).run()
    await runScheduledTeamReminders(harness.bindings)
    await runScheduledTeamReminders(harness.bindings)
    expect((await notices()).map(({ kind }) => kind)).toEqual(expect.arrayContaining(['task_assigned', 'task_overdue']))
    expect((await notices()).filter(({ kind }) => kind === 'task_overdue')).toHaveLength(1)
    expect((await notices()).some(({ kind }) => kind === 'task_due_soon')).toBe(false)

    const tasks = async (id: string, actor = staff) => teamTasksPage.parse(await (await request(paths(id).tasks, actor)).json()).entries
    expect(await tasks(second.id)).toEqual([])
    expect(await tasks(leadB.id, otherManager)).toEqual([])
    expect(await tasks(first.id)).toEqual([
      expect.objectContaining({ id: body.id, title: body.title, status: 'assigned', version: 1, allowedStatuses: ['in_progress'] }),
    ])
    const update = (id: string, actor: typeof staff, version: number, status: string) => request(paths(id).tasks + '/' + body.id, {
      ...actor, method: 'PATCH', body: { version, status },
    })
    expect((await update(second.id, staff, 1, 'in_progress')).status).toBe(404)
    expect((await update(first.id, staff, 1, 'completed')).status).toBe(409)
    expect((await update(leadA.id, manager, 1, 'in_progress')).status).toBe(409)
    expect((await update(first.id, staff, 1, 'in_progress')).status).toBe(204)
    expect((await update(first.id, staff, 1, 'submitted')).status).toBe(409)
    expect((await update(first.id, staff, 2, 'submitted')).status).toBe(204)
    expect((await notices(manager)).map(({ kind }) => kind)).toEqual(expect.arrayContaining(['task_started', 'task_submitted']))
    expect((await notices()).some(({ kind }) => kind === 'task_overdue')).toBe(false)
    await runScheduledTeamReminders(harness.bindings)
    expect((await notices()).some(({ kind }) => kind === 'task_overdue')).toBe(false)
    expect((await update(leadA.id, manager, 3, 'in_progress')).status).toBe(204)
    expect((await update(first.id, staff, 4, 'submitted')).status).toBe(204)
    expect((await update(leadA.id, manager, 5, 'completed')).status).toBe(204)
    expect(await tasks(first.id)).toEqual([expect.objectContaining({ status: 'completed', version: 6, allowedStatuses: [] })])
    expect(await database.prepare('SELECT count(*) FROM team_task_audit WHERE task_id = ?').bind(body.id).first('count(*)')).toBe(6)
    expect((await notices()).map(({ kind }) => kind).sort()).toEqual(['task_assigned', 'task_completed', 'task_returned'])
    expect((await notices(manager)).map(({ kind }) => kind).sort()).toEqual(['task_started', 'task_submitted', 'task_submitted'])
    expect(await database.prepare('SELECT count(*) FROM team_task_notifications WHERE task_id = ?').bind(body.id).first('count(*)')).toBe(8)

    const branch = delegationPath(leadA.id) + '/mandates/' + first.id
    expect((await request(branch, { ...manager, method: 'DELETE' })).status).toBe(204)
    expect((await request(paths(first.id).tasks, staff)).status).toBe(404)
    expect(await tasks(second.id)).toEqual([])
    expect(await notices()).toEqual([])
    expect(await notices(manager)).toEqual([])
    expect((await request(readPath, { ...staff, method: 'PATCH' })).status).toBe(404)
    expect(await tasks(leadA.id, manager)).toEqual([expect.objectContaining({ status: 'completed', allowedStatuses: [] })])
  })

  it('mengelola checklist atomik, batas item, konflik versi, dan isolasi mandat', async () => {
    const owner = await grant('checklist-owner', 'owner', { duration: 7200 })
    const member = await grant('checklist-member', 'assistant', { parent: owner.id, duration: 6000 })
    const other = await grant('checklist-other', 'owner', { workspace: 'other', duration: 7200 })
    const second = await grant('checklist-member', 'assistant', { workspace: 'other', parent: other.id, duration: 6000 })
    const manager = { jwt: owner.jwt, cookie: await login(owner.jwt) }
    const staff = { jwt: member.jwt, cookie: await login(member.jwt) }
    const outsider = { jwt: other.jwt, cookie: await login(other.jwt) }
    const taskId = crypto.randomUUID()
    const taskPath = (mandate: string) => teamPath(mandate) + '/tasks'
    const path = (mandate: string) => taskPath(mandate) + '/' + taskId
    const itemId = crypto.randomUUID()
    const extraId = crypto.randomUUID()
    const item = { id: itemId, label: 'Susun dokumen sintetis', version: 1 }
    const add = (mandate: string, actor: typeof staff, body = item, requestOrigin = origin) =>
      request(path(mandate) + '/checklist', { ...actor, method: 'POST', body, requestOrigin })
    const change = (mandate: string, actor: typeof staff, version: number, action: string, id: string = itemId) =>
      request(path(mandate) + '/checklist/' + id, { ...actor, method: 'PATCH', body: { version, action } })
    const transition = (mandate: string, actor: typeof staff, version: number, status: string) =>
      request(path(mandate), { ...actor, method: 'PATCH', body: { version, status } })
    const list = async (mandate: string, actor: typeof staff) =>
      teamTasksPage.parse(await (await request(taskPath(mandate), actor)).json()).entries

    expect((await request(taskPath(owner.id), { ...manager, method: 'POST', body: {
      id: taskId, assigneeMandateId: member.id, title: 'Tugas checklist sintetis', description: '',
      dueAt: new Date(Date.now() + 1800_000).toISOString(),
    } })).status).toBe(201)
    expect((await add(owner.id, manager, item, 'https://foreign.example.invalid')).status).toBe(403)
    expect((await add(owner.id, manager, { ...item, label: '   ' })).status).toBe(400)
    expect((await add(member.id, staff)).status).toBe(409)
    expect((await add(second.id, staff)).status).toBe(404)
    expect((await add(other.id, outsider)).status).toBe(404)
    const added = await Promise.all([add(owner.id, manager), add(owner.id, manager)])
    expect(added.map(({ status }) => status).sort()).toEqual([201, 409])
    expect((await list(owner.id, manager))[0]).toMatchObject({
      version: 2, checklist: [{ id: itemId, label: item.label, completed: false }],
      canManageChecklist: true, canCheckItems: false,
    })
    expect(await list(second.id, staff)).toEqual([])
    expect((await change(member.id, staff, 2, 'complete')).status).toBe(409)
    expect((await transition(member.id, staff, 2, 'in_progress')).status).toBe(204)
    expect((await list(member.id, staff))[0]).toMatchObject({
      version: 3, allowedStatuses: [], canManageChecklist: false, canCheckItems: true,
    })
    expect((await transition(member.id, staff, 3, 'submitted')).status).toBe(409)
    expect((await change(owner.id, manager, 3, 'complete')).status).toBe(409)
    expect((await change(member.id, staff, 3, 'remove')).status).toBe(409)
    expect((await change(second.id, staff, 3, 'complete')).status).toBe(404)
    expect((await change(other.id, outsider, 3, 'complete')).status).toBe(404)

    expect((await add(owner.id, manager, { id: extraId, label: 'Item opsional', version: 3 })).status).toBe(201)
    expect((await change(owner.id, manager, 4, 'remove', extraId)).status).toBe(204)
    expect((await change(owner.id, manager, 5, 'remove', extraId)).status).toBe(409)
    expect((await change(member.id, staff, 5, 'complete', extraId)).status).toBe(409)
    const changes = await Promise.all([change(member.id, staff, 5, 'complete'), change(member.id, staff, 5, 'complete')])
    expect(changes.map(({ status }) => status).sort()).toEqual([204, 409])
    expect((await list(member.id, { ...staff, cookie: await login(member.jwt) }))[0]).toMatchObject({
      version: 6, checklist: [{ id: itemId, completed: true }], allowedStatuses: ['submitted'],
    })

    // Opening an item and submitting with the same version cannot both succeed.
    const race = await Promise.all([change(member.id, staff, 6, 'reopen'), transition(member.id, staff, 6, 'submitted')])
    expect(race.map(({ status }) => status).sort()).toEqual([204, 409])
    let task = (await list(member.id, staff))[0]!
    if (task.status === 'submitted') {
      expect(task.checklist.every(({ completed }) => completed)).toBe(true)
      expect((await change(member.id, staff, task.version, 'reopen')).status).toBe(409)
      expect((await transition(owner.id, manager, task.version, 'in_progress')).status).toBe(204)
    } else {
      expect(task.checklist[0]?.completed).toBe(false)
      expect((await change(member.id, staff, task.version, 'complete')).status).toBe(204)
    }
    task = (await list(member.id, staff))[0]!
    if (!task.checklist[0]?.completed) {
      expect((await change(member.id, staff, task.version, 'complete')).status).toBe(204)
      task = (await list(member.id, staff))[0]!
    }

    for (let i = 1; i < 20; i++) {
      expect((await add(owner.id, manager, { id: crypto.randomUUID(), label: 'Item ' + i, version: task.version + i - 1 })).status).toBe(201)
    }
    task = (await list(member.id, staff))[0]!
    expect(task.checklist).toHaveLength(20)
    expect((await add(owner.id, manager, { id: crypto.randomUUID(), label: 'Melebihi batas', version: task.version })).status).toBe(409)
    expect((await transition(member.id, staff, task.version, 'submitted')).status).toBe(409)
    // Close the remaining items and verify the full review loop, irrespective of who won the prior race.
    let version = task.version
    for (const remaining of task.checklist.filter(({ completed }) => !completed)) {
      expect((await change(member.id, staff, version++, 'complete', remaining.id)).status).toBe(204)
    }
    expect((await transition(member.id, staff, version++, 'submitted')).status).toBe(204)
    expect((await change(member.id, staff, version, 'reopen')).status).toBe(409)
    expect((await add(owner.id, manager, { id: crypto.randomUUID(), label: 'Saat diperiksa', version })).status).toBe(409)
    expect((await change(owner.id, manager, version, 'remove')).status).toBe(409)
    expect((await transition(owner.id, manager, version++, 'completed')).status).toBe(204)
    expect((await change(member.id, staff, version, 'reopen')).status).toBe(409)
    task = (await list(member.id, staff))[0]!
    expect(task).toMatchObject({ version, status: 'completed', canManageChecklist: false, canCheckItems: false })
    expect(task.checklist.every(({ completed }) => completed)).toBe(true)
    const audits = await database.prepare(`
      SELECT version, actor_mandate_id, previous_state, state FROM team_checklist_audit WHERE task_id = ? ORDER BY version
    `).bind(taskId).all()
    expect(audits.results.slice(0, 4)).toEqual([
      { version: 2, actor_mandate_id: owner.id, previous_state: null, state: 'open' },
      { version: 4, actor_mandate_id: owner.id, previous_state: null, state: 'open' },
      { version: 5, actor_mandate_id: owner.id, previous_state: 'open', state: 'removed' },
      { version: 6, actor_mandate_id: member.id, previous_state: 'open', state: 'done' },
    ])
    const statusAudits = await database.prepare('SELECT version FROM team_task_audit WHERE task_id = ?').bind(taskId).all()
    expect(new Set([...audits.results, ...statusAudits.results].map((entry) => entry.version)).size).toBe(task.version)
    expect(await database.prepare('SELECT count(*) FROM team_task_notifications WHERE task_id = ?').bind(taskId).first('count(*)')).toBe(statusAudits.results.length)
    expect((await request(delegationPath(owner.id) + '/mandates/' + member.id, { ...manager, method: 'DELETE' })).status).toBe(204)
    expect((await request(taskPath(member.id), staff)).status).toBe(404)
    expect((await change(member.id, staff, task.version, 'reopen')).status).toBe(404)
    expect((await list(owner.id, manager))[0]).toMatchObject({ canManageChecklist: false, canCheckItems: false, checklist: task.checklist })
    expect((await add(owner.id, manager, { id: crypto.randomUUID(), label: 'Akses dicabut', version: task.version })).status).toBe(409)
  })

})


describe('Persetujuan administratif', () => {
  const credentials = async (grant: { jwt: string }) => ({ jwt: grant.jwt, cookie: await login(grant.jwt) })
  const draft = (title = 'Pengajuan sintetik') => ({ id: crypto.randomUUID(), title, description: 'Rincian administrasi untuk pengujian' })
  const create = (mandate: string, actor: Awaited<ReturnType<typeof credentials>>, body = draft(), requestOrigin = origin) =>
    request(approvalPath(mandate), { ...actor, method: 'POST', body, requestOrigin })
  const decide = (mandate: string, actor: Awaited<ReturnType<typeof credentials>>, id: string, action: string, version = 1, note = '') =>
    request(approvalPath(mandate) + '/' + id, { ...actor, method: 'PATCH', body: { action, version, note } })
  const page = async (mandate: string, actor: Awaited<ReturnType<typeof credentials>>, query = '') => {
    const response = await request(approvalPath(mandate) + query, actor)
    expect(response.status, await response.clone().text()).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    return approvalsPage.parse(await response.json())
  }
  const notices = async (actor: Awaited<ReturnType<typeof credentials>>) =>
    accessNotificationsPage.parse(await (await request(ACCESS_NOTIFICATIONS_PATH, actor)).json()).entries.filter((entry) => entry.approval)

  it('menetapkan atasan langsung, menjaga keputusan atomik, dan menerbitkan notifikasi sekali', async () => {
    const root = await grant('approval-owner', 'owner', { duration: 7200 })
    const assistant = await grant('approval-pa', 'assistant', { parent: root.id, duration: 6000 })
    const bob = await grant('approval-bob', 'assistant', { parent: root.id, duration: 6000 })
    const other = await grant('approval-other', 'owner', { workspace: 'other', duration: 7200 })
    const independent = await grant('approval-pa', 'assistant', { workspace: 'other', parent: other.id, duration: 6000 })
    const manager = await credentials(root)
    const staff = await credentials(assistant)
    const peer = await credentials(bob)
    const outsider = await credentials(other)
    const input = draft('Permintaan jadwal rapat sintetis')

    expect((await request(approvalPath(assistant.id))).status).toBe(401)
    expect((await request(approvalPath(assistant.id), peer)).status).toBe(404)
    expect((await page(root.id, manager)).canSubmit).toBe(false)
    expect((await create(root.id, manager, input)).status).toBe(409)
    expect((await create(assistant.id, staff, input, 'https://elsewhere.example.invalid')).status).toBe(403)
    expect((await create(assistant.id, staff, { ...input, description: ' ' })).status).toBe(400)
    expect((await request(approvalPath(assistant.id), { ...staff, method: 'POST', body: { ...input, reviewerMandateId: bob.id } })).status).toBe(400)
    const created = await Promise.all([create(assistant.id, staff, input), create(assistant.id, staff, input)])
    expect(created.map(({ status }) => status).sort()).toEqual([200, 201])
    expect((await create(assistant.id, staff, { ...input, title: 'Berbeda' })).status).toBe(409)
    expect((await page(assistant.id, staff))).toMatchObject({ canSubmit: true, entries: [{
      id: input.id, requesterMandateId: assistant.id, reviewerEmail: email('approval-owner'),
      status: 'pending', version: 1, allowedActions: ['withdraw'], reviewAvailable: true,
    }] })
    expect((await page(root.id, manager)).entries).toEqual([expect.objectContaining({ id: input.id, allowedActions: ['approve', 'reject'] })])
    expect((await page(independent.id, staff)).entries).toEqual([])
    expect((await page(other.id, outsider)).entries).toEqual([])
    expect((await decide(independent.id, staff, input.id, 'withdraw')).status).toBe(404)
    expect((await decide(bob.id, peer, input.id, 'approve')).status).toBe(404)
    expect((await decide(assistant.id, staff, input.id, 'approve')).status).toBe(409)
    expect((await decide(root.id, manager, input.id, 'withdraw')).status).toBe(409)
    expect((await decide(root.id, manager, input.id, 'reject', 1, ' ')).status).toBe(400)
    const initialNotice = (await notices(manager))[0]!
    expect(initialNotice).toMatchObject({ kind: 'approval_requested', approval: { title: input.title }, readAt: null })
    expect(await notices(staff)).toEqual([])
    const readPath = ACCESS_NOTIFICATIONS_PATH + '/' + initialNotice.id + '/read'
    expect((await request(readPath, { ...staff, method: 'PATCH' })).status).toBe(404)
    expect((await request(readPath, { ...manager, method: 'PATCH' })).status).toBe(200)
    expect((await notices(await credentials(root)))[0]?.readAt).not.toBeNull()

    const racing = await Promise.all([decide(root.id, manager, input.id, 'approve', 1, 'Sesuai'),
      decide(assistant.id, staff, input.id, 'withdraw', 1, 'Ditarik')])
    expect(racing.map(({ status }) => status).sort()).toEqual([204, 409])
    const entry = (await page(assistant.id, staff)).entries[0]!
    expect(['approved', 'withdrawn']).toContain(entry.status)
    expect(entry).toMatchObject({ version: 2, allowedActions: [] })
    expect((await decide(root.id, manager, input.id, 'reject', 2, 'Terlambat')).status).toBe(409)
    expect((await create(assistant.id, staff, input)).status).toBe(200)

    const accepted = draft('Dokumen disetujui')
    const rejected = draft('Dokumen ditolak')
    const withdrawn = draft('Dokumen ditarik')
    for (const input of [accepted, rejected, withdrawn]) expect((await create(assistant.id, staff, input)).status).toBe(201)
    expect((await decide(root.id, manager, accepted.id, 'approve', 1, 'Sesuai')).status).toBe(204)
    expect((await decide(root.id, manager, rejected.id, 'reject', 1, 'Perlu revisi')).status).toBe(204)
    expect((await decide(assistant.id, staff, withdrawn.id, 'withdraw')).status).toBe(204)
    expect((await page(assistant.id, staff)).entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: accepted.id, status: 'approved', decisionNote: 'Sesuai' }),
      expect.objectContaining({ id: rejected.id, status: 'rejected', decisionNote: 'Perlu revisi' }),
      expect.objectContaining({ id: withdrawn.id, status: 'withdrawn' }),
    ]))
    const audit = await database.prepare('SELECT version, actor_mandate_id, previous_status, status FROM approval_audit WHERE request_id = ? ORDER BY version').bind(rejected.id).all()
    expect(audit.results).toEqual([
      { version: 1, actor_mandate_id: assistant.id, previous_status: null, status: 'pending' },
      { version: 2, actor_mandate_id: root.id, previous_status: 'pending', status: 'rejected' },
    ])
    for (const item of [input, accepted, rejected, withdrawn]) {
      expect(await database.prepare('SELECT count(*) FROM approval_notifications WHERE request_id = ?').bind(item.id).first('count(*)')).toBe(2)
    }
    expect((await notices(staff)).map(({ kind }) => kind)).toEqual(expect.arrayContaining(['approval_approved', 'approval_rejected']))
    expect((await notices(manager)).map(({ kind }) => kind)).toContain('approval_withdrawn')
    expect(await notices(outsider)).toEqual([])
  })

  it('tidak mengalihkan pengajuan atau notifikasi saat serah terima dan pencabutan', async () => {
    const root = await grant('approval-handover-root', 'owner', { duration: 7200 })
    const assistant = await grant('approval-handover-pa', 'assistant', { parent: root.id, duration: 6000 })
    const lead = await grant('approval-handover-lead', 'event_lead', { parent: assistant.id, event: 'event-a', duration: 5500 })
    const manager = await credentials(root)
    const oldReviewer = await credentials(assistant)
    const requester = await credentials(lead)
    const input = draft('Pengajuan sebelum serah terima')
    expect((await create(lead.id, requester, input)).status).toBe(201)
    expect((await page(root.id, manager)).entries).toEqual([])
    expect((await page(assistant.id, oldReviewer)).entries).toHaveLength(1)
    const notification = (await notices(oldReviewer))[0]!
    const expiry = (await database.prepare('SELECT expires_at FROM mandates WHERE id = ?').bind(assistant.id).first<number>('expires_at'))!
    const transfer = await request(delegationPath(root.id) + '/mandates/' + assistant.id + '/handover', {
      ...manager, method: 'POST', body: { email: email('approval-handover-next'), expectedExpiresAt: new Date(expiry * 1000).toISOString() },
    })
    expect(transfer.status).toBe(201)
    const issued = delegatedInvitationIssued.parse(await transfer.json())
    const nextJwt = await assertion('approval-handover-next')
    expect((await accept(nextJwt, issued.token)).status).toBe(204)
    const successor = await credentials({ jwt: nextJwt })
    expect((await request(approvalPath(assistant.id), oldReviewer)).status).toBe(404)
    expect((await request(ACCESS_NOTIFICATIONS_PATH + '/' + notification.id + '/read', { ...oldReviewer, method: 'PATCH' })).status).toBe(404)
    expect((await page(issued.id, successor)).entries).toEqual([])
    expect(await notices(successor)).toEqual([])
    expect((await decide(issued.id, successor, input.id, 'approve')).status).toBe(404)
    expect((await page(lead.id, requester)).entries).toEqual([expect.objectContaining({
      id: input.id, reviewAvailable: false, allowedActions: ['withdraw'], status: 'pending',
    })])
    expect((await decide(lead.id, requester, input.id, 'withdraw')).status).toBe(204)
    const resubmission = draft('Pengajuan baru setelah serah terima')
    expect((await create(lead.id, requester, resubmission)).status).toBe(201)
    expect((await page(issued.id, successor)).entries).toEqual([expect.objectContaining({ id: resubmission.id, allowedActions: ['approve', 'reject'] })])
    const newNotification = (await notices(successor))[0]!
    expect((await request(delegationPath(issued.id) + '/mandates/' + lead.id, { ...successor, method: 'DELETE' })).status).toBe(204)
    expect((await page(issued.id, successor)).entries).toEqual([])
    expect(await notices(successor)).toEqual([])
    expect((await decide(issued.id, successor, resubmission.id, 'approve')).status).toBe(404)
    expect((await request(ACCESS_NOTIFICATIONS_PATH + '/' + newNotification.id + '/read', { ...successor, method: 'PATCH' })).status).toBe(404)
    expect((await request(approvalPath(lead.id), requester)).status).toBe(404)
    expect(await database.prepare('SELECT status FROM approval_requests WHERE id = ?').bind(resubmission.id).first('status')).toBe('pending')
  })

  it('memblokir persetujuan diri dan memaginasi pengajuan dengan cursor stabil', async () => {
    const root = await grant('approval-page-owner', 'owner', { duration: 7200 })
    const self = await grant('approval-page-owner', 'assistant', { parent: root.id, duration: 6000 })
    const assistant = await grant('approval-page-pa', 'assistant', { parent: root.id, duration: 6000 })
    const manager = await credentials(root)
    const staff = await credentials(assistant)
    expect((await page(self.id, manager)).canSubmit).toBe(false)
    expect((await create(self.id, manager)).status).toBe(409)
    const inputs = Array.from({ length: 22 }, (_, i) => draft('Pengajuan ' + i))
    for (const input of inputs) expect((await create(assistant.id, staff, input)).status).toBe(201)
    // Force a shared timestamp to exercise the ID tie-breaker.
    await database.prepare('UPDATE approval_requests SET created_at = unixepoch() WHERE requester_mandate_id = ?').bind(assistant.id).run()
    const firstPage = await page(root.id, manager)
    expect(firstPage.entries).toHaveLength(20)
    expect(firstPage.next).not.toBeNull()
    const next = firstPage.next!
    const secondPage = await page(root.id, manager, '?' + new URLSearchParams({ beforeAt: next.at, beforeId: next.id }))
    expect(secondPage.entries).toHaveLength(2)
    expect(secondPage.next).toBeNull()
    expect([...firstPage.entries, ...secondPage.entries].map(({ id }) => id).sort()).toEqual(inputs.map(({ id }) => id).sort())
    expect((await request(approvalPath(root.id) + '?beforeAt=' + next.at, manager)).status).toBe(400)
    await database.prepare('UPDATE mandates SET starts_at = unixepoch() - 60, expires_at = unixepoch() - 1 WHERE id = ?').bind(assistant.id).run()
    expect((await page(root.id, manager)).entries).toEqual([])
    expect(await notices(manager)).toEqual([])
    expect((await decide(root.id, manager, inputs[0]!.id, 'approve')).status).toBe(404)
  })
})


describe('Komentar tugas Team Office', () => {
  const credentials = async (grant: { jwt: string }) => ({ jwt: grant.jwt, cookie: await login(grant.jwt) })
  const tasksPath = (mandate: string) => teamPath(mandate) + '/tasks'
  const commentsPath = (mandate: string, taskId: string) => tasksPath(mandate) + '/' + taskId + '/comments'
  const makeTask = async (managerId: string, actor: Awaited<ReturnType<typeof credentials>>, memberId: string) => {
    const body = { id: crypto.randomUUID(), assigneeMandateId: memberId, title: 'Ringkasan tugas untuk komentar', description: '',
      dueAt: new Date(Date.now() + 1800_000).toISOString() }
    expect((await request(tasksPath(managerId), { ...actor, method: 'POST', body })).status).toBe(201)
    return body.id
  }
  const draft = (body: string) => ({ id: crypto.randomUUID(), body, assignmentGeneration: 1 })
  const add = (mandate: string, taskId: string, actor: Awaited<ReturnType<typeof credentials>>, body: { id: string; body: string; assignmentGeneration: number }, requestOrigin = origin) =>
    request(commentsPath(mandate, taskId), { ...actor, method: 'POST', body, requestOrigin })
  const list = async (mandate: string, taskId: string, actor: Awaited<ReturnType<typeof credentials>>, query = '') => {
    const response = await request(commentsPath(mandate, taskId) + query, actor)
    expect(response.status, await response.clone().text()).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    return teamCommentsPage.parse(await response.json())
  }
  const inbox = async (actor: Awaited<ReturnType<typeof credentials>>) =>
    accessNotificationsPage.parse(await (await request(ACCESS_NOTIFICATIONS_PATH, actor)).json()).entries.filter(({ kind }) => kind === 'task_commented')

  it('membatasi peserta, menyimpan komentar/audit/notifikasi atomik, lalu mengunci tugas selesai', async () => {
    const root = await grant('comment-owner', 'owner', { duration: 7200 })
    const member = await grant('comment-pa', 'assistant', { parent: root.id, duration: 6000 })
    const sibling = await grant('comment-sibling', 'assistant', { parent: root.id, duration: 6000 })
    const other = await grant('comment-other', 'owner', { workspace: 'other', duration: 7200 })
    const second = await grant('comment-pa', 'assistant', { workspace: 'other', parent: other.id, duration: 6000 })
    const manager = await credentials(root), staff = await credentials(member), peer = await credentials(sibling), outsider = await credentials(other)
    const taskId = await makeTask(root.id, manager, member.id)
    const path = commentsPath(member.id, taskId)
    const message = draft('  Mohon siapkan <dokumen> sintetis.  ')
    expect((await request(path)).status).toBe(401)
    expect((await request(path, peer)).status).toBe(404)
    expect((await request(commentsPath(second.id, taskId), staff)).status).toBe(404)
    expect((await request(commentsPath(other.id, taskId), outsider)).status).toBe(404)
    expect((await add(root.id, taskId, manager, message, 'https://foreign.example.invalid')).status).toBe(403)
    expect((await add(root.id, taskId, manager, draft(' '))).status).toBe(400)
    expect((await add(root.id, taskId, manager, draft('x'.repeat(2001)))).status).toBe(400)
    expect((await request(commentsPath(root.id, taskId), {
      ...manager, method: 'POST', body: { ...message, authorMandateId: member.id },
    })).status).toBe(400)
    expect((await add(second.id, taskId, staff, message)).status).toBe(404)
    expect((await add(sibling.id, taskId, peer, message)).status).toBe(404)
    const results = await Promise.all([add(root.id, taskId, manager, message), add(root.id, taskId, manager, message)])
    expect(results.map(({ status }) => status).sort()).toEqual([200, 201])
    expect((await add(root.id, taskId, manager, { ...message, body: 'Berbeda' })).status).toBe(409)
    expect((await add(member.id, taskId, staff, message)).status).toBe(409)
    expect(await list(member.id, taskId, staff)).toMatchObject({
      canComment: true, entries: [{ id: message.id, body: message.body.trim(), authorEmail: email('comment-owner'), authorMandateId: root.id, authorRole: 'owner' }],
    })
    const received = (await inbox(staff))[0]!
    expect(received).toMatchObject({ kind: 'task_commented', task: { title: 'Ringkasan tugas untuk komentar' }, readAt: null })
    expect(JSON.stringify(received)).not.toContain('<dokumen>')
    expect(await inbox(manager)).toEqual([])
    expect(await inbox(outsider)).toEqual([])
    const noticePath = ACCESS_NOTIFICATIONS_PATH + '/' + received.id + '/read'
    expect((await request(noticePath, { ...manager, method: 'PATCH' })).status).toBe(404)
    expect((await request(noticePath, { ...staff, method: 'PATCH', requestOrigin: 'https://foreign.example.invalid' })).status).toBe(403)
    expect((await request(noticePath, { ...staff, method: 'PATCH' })).status).toBe(200)
    expect((await inbox(await credentials(member)))[0]?.readAt).not.toBeNull()

    const reply = draft('Siap, dokumen akan saya lengkapi.')
    expect((await add(member.id, taskId, staff, reply)).status).toBe(201)
    expect((await list(root.id, taskId, manager)).entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: reply.id, authorMandateId: member.id, body: reply.body }),
      expect.objectContaining({ id: message.id, authorMandateId: root.id }),
    ]))
    expect(await database.prepare('SELECT version FROM team_tasks WHERE id = ?').bind(taskId).first('version')).toBe(1)
    expect(await database.prepare('SELECT count(*) FROM team_task_audit WHERE task_id = ?').bind(taskId).first('count(*)')).toBe(1)
    const audits = await database.prepare('SELECT comment_id, actor_mandate_id FROM team_task_comment_audit WHERE task_id = ?').bind(taskId).all()
    expect(audits.results).toEqual(expect.arrayContaining([
      { comment_id: message.id, actor_mandate_id: root.id }, { comment_id: reply.id, actor_mandate_id: member.id },
    ]))
    expect(audits.results).toHaveLength(2)
    expect(await database.prepare('SELECT count(*) FROM team_task_comment_notifications WHERE comment_id IN (?, ?)').bind(message.id, reply.id).first('count(*)')).toBe(2)
    const change = (mandate: string, actor: typeof staff, version: number, status: string) =>
      request(tasksPath(mandate) + '/' + taskId, { ...actor, method: 'PATCH', body: { version, status } })
    expect((await change(member.id, staff, 1, 'in_progress')).status).toBe(204)
    expect((await change(member.id, staff, 2, 'submitted')).status).toBe(204)
    const finalComment = draft('Catatan saat pemeriksaan')
    expect((await add(root.id, taskId, manager, finalComment)).status).toBe(201)
    const racingComment = draft('Komentar bersamaan dengan persetujuan')
    const [completion, concurrent] = await Promise.all([
      change(root.id, manager, 3, 'completed'), add(member.id, taskId, staff, racingComment),
    ])
    expect(completion.status).toBe(204)
    expect([201, 409]).toContain(concurrent.status)
    expect(await database.prepare('SELECT count(*) FROM team_task_comment_audit WHERE comment_id = ?').bind(racingComment.id).first('count(*)'))
      .toBe(concurrent.status === 201 ? 1 : 0)
    expect((await add(member.id, taskId, staff, draft('Setelah selesai'))).status).toBe(409)
    expect((await add(root.id, taskId, manager, draft('Setelah selesai'))).status).toBe(409)
    expect((await add(root.id, taskId, manager, finalComment)).status).toBe(200)
    expect((await list(member.id, taskId, staff))).toMatchObject({ canComment: false })
    expect((await request(delegationPath(root.id) + '/mandates/' + member.id, { ...manager, method: 'DELETE' })).status).toBe(204)
    expect((await request(path, staff)).status).toBe(404)
    expect((await add(member.id, taskId, staff, reply)).status).toBe(404)
    expect((await request(noticePath, { ...staff, method: 'PATCH' })).status).toBe(404)
    expect(await inbox(staff)).toEqual([])
    expect(await inbox(manager)).toEqual([])
    expect((await list(root.id, taskId, manager))).toMatchObject({ canComment: false })
  })

  it('mengikuti otorisasi tugas saat serah terima tanpa mengalihkan notifikasi lama', async () => {
    const root = await grant('comment-transfer-root', 'owner', { duration: 7200 })
    const parent = await grant('comment-transfer-pa', 'assistant', { parent: root.id, duration: 6100 })
    const child = await grant('comment-transfer-lead', 'event_lead', { parent: parent.id, event: 'event-a', duration: 5000 })
    const manager = await credentials(root), former = await credentials(parent), staff = await credentials(child)
    const taskId = await makeTask(parent.id, former, child.id)
    const first = draft('Instruksi sebelum serah terima'), reply = draft('Jawaban sebelum serah terima')
    expect((await add(parent.id, taskId, former, first)).status).toBe(201)
    expect((await add(child.id, taskId, staff, reply)).status).toBe(201)
    const oldNotice = (await inbox(staff))[0]!
    const expiry = (await database.prepare('SELECT expires_at FROM mandates WHERE id = ?').bind(parent.id).first<number>('expires_at'))!
    const transfer = await request(delegationPath(root.id) + '/mandates/' + parent.id + '/handover', {
      ...manager, method: 'POST', body: { email: email('comment-transfer-next'), expectedExpiresAt: new Date(expiry * 1000).toISOString() },
    })
    expect(transfer.status).toBe(201)
    const issued = delegatedInvitationIssued.parse(await transfer.json())
    const jwt = await assertion('comment-transfer-next')
    expect((await accept(jwt, issued.token)).status).toBe(204)
    const successor = await credentials({ jwt })
    expect((await request(commentsPath(parent.id, taskId), former)).status).toBe(404)
    expect((await add(parent.id, taskId, former, draft('Mandat lama'))).status).toBe(404)
    expect((await request(commentsPath(root.id, taskId), manager)).status).toBe(404)
    expect((await list(issued.id, taskId, successor)).entries.map(({ id }) => id).sort()).toEqual([first.id, reply.id].sort())
    expect(await inbox(successor)).toEqual([])
    expect(await inbox(staff)).toEqual([])
    expect((await request(ACCESS_NOTIFICATIONS_PATH + '/' + oldNotice.id + '/read', { ...staff, method: 'PATCH' })).status).toBe(404)
    expect((await add(issued.id, taskId, successor, draft('Instruksi penerus'))).status).toBe(201)
    expect((await inbox(staff))).toHaveLength(1)
    await database.prepare('UPDATE mandates SET starts_at = unixepoch() - 60, expires_at = unixepoch() - 1 WHERE id = ?').bind(child.id).run()
    expect((await list(issued.id, taskId, successor))).toMatchObject({ canComment: false })
    expect((await add(issued.id, taskId, successor, draft('Anggota kedaluwarsa'))).status).toBe(409)
  })

  it('memaginasi komentar tanpa duplikasi pada waktu yang sama', async () => {
    const root = await grant('comment-page-root', 'owner', { duration: 7200 })
    const member = await grant('comment-page-pa', 'assistant', { parent: root.id, duration: 6000 })
    const manager = await credentials(root), staff = await credentials(member)
    const taskId = await makeTask(root.id, manager, member.id)
    const drafts = Array.from({ length: 22 }, (_, index) => draft('Komentar sintetis ' + index))
    for (const item of drafts) expect((await add(member.id, taskId, staff, item)).status).toBe(201)
    await database.prepare('UPDATE team_task_comments SET created_at = unixepoch() WHERE task_id = ?').bind(taskId).run()
    const first = await list(root.id, taskId, manager)
    expect(first.entries).toHaveLength(20)
    expect(first.next).not.toBeNull()
    const next = first.next!
    const second = await list(root.id, taskId, manager, '?' + new URLSearchParams({ beforeAt: next.at, beforeId: next.id }))
    expect(second.entries).toHaveLength(2)
    expect(second.next).toBeNull()
    expect([...first.entries, ...second.entries].map(({ id }) => id).sort()).toEqual(drafts.map(({ id }) => id).sort())
    expect((await request(commentsPath(root.id, taskId) + '?beforeAt=' + next.at, manager)).status).toBe(400)
  })
})
