import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hashToken, opaqueToken } from '../../apps/api/src/access/repository'
import { ACCEPT_INVITATION_PATH, SESSION_PATH, sessionResponse } from '../../packages/contracts/src/index'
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
  requestOrigin?: string
} = {}) {
  const headers = new Headers({
    Origin: options.requestOrigin ?? origin,
  })
  if (options.jwt) headers.set('Cf-Access-Jwt-Assertion', options.jwt)
  if (options.cookie) headers.set('Cookie', options.cookie)
  if (options.token) headers.set('Content-Type', 'application/json')
  return harness.app.request(origin + path, {
    method: options.method,
    body: options.token ? JSON.stringify({ token: options.token }) : undefined,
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
