import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SESSION_PATH } from '../../packages/contracts/src/index'
import { passwordPaths } from '../../apps/api/src/access/password-routes'
import { startAccessHarness, testEmail } from '../support/access'

const origin = 'https://ayn-office.example.invalid'
let harness: Awaited<ReturnType<typeof startAccessHarness>>
let ownerHeaders: Record<string, string>

const call = (path: string, body?: object, headers: Record<string, string> = {}, method = 'POST') =>
  harness.app.request(origin + path, {
    method, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }, harness.bindings)
const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]!

beforeAll(async () => {
  harness = await startAccessHarness()
  const db = harness.database
  const person = (subject: string) => db.prepare('INSERT INTO identities(subject,email,created_at) VALUES (?,?,unixepoch())')
    .bind(subject, testEmail(subject))
  const mandate = (id: string, subject: string, role: string, parent: string | null) => db.prepare(`
    INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES (?,?,'office',?,?,unixepoch(),unixepoch()+?)`).bind(id, subject, role, parent, parent ? 3600 : 7200)
  await db.batch([
    db.prepare("INSERT INTO workspaces(id,name) VALUES ('office','Kantor Sintetis')"),
    person('owner'), person('staff'), person('outsider'),
    mandate('m-owner', 'owner', 'owner', null), mandate('m-staff', 'staff', 'assistant', 'm-owner'),
  ])
  const assertion = { 'Cf-Access-Jwt-Assertion': await harness.assertion('owner') }
  ownerHeaders = { ...assertion, Cookie: cookieOf(await call(SESSION_PATH, undefined, assertion)) }
}, 60_000)
afterAll(async () => { await harness.runtime.dispose() })

const link = async (email: string) => {
  const response = await call(passwordPaths.link, { email }, ownerHeaders)
  expect(response.status).toBe(201)
  return (await response.json() as { token: string }).token
}

describe('password routes', () => {
  it('lets an owner issue a link, then the person sets a password and logs in', async () => {
    const token = await link(testEmail('staff'))
    expect((await call(passwordPaths.set, { token, password: 'kata sandi panjang' })).status).toBe(204)
    const login = await call(passwordPaths.login, { email: testEmail('staff'), password: 'kata sandi panjang' })
    expect(login.status).toBe(204)
    const current = await call(SESSION_PATH, undefined, {
      'Cf-Access-Jwt-Assertion': await harness.assertion('staff'), Cookie: cookieOf(login),
    }, 'GET')
    expect(current.status).toBe(200)
  }, 30_000)

  it('refuses links without an owner session or for people outside the workspace', async () => {
    expect((await call(passwordPaths.link, { email: testEmail('staff') })).status).toBe(401)
    expect((await call(passwordPaths.link, { email: testEmail('outsider') }, ownerHeaders)).status).toBe(403)
  })

  it('changes the password only with the current one, then ends the session', async () => {
    const email = testEmail('staff')
    const login = await call(passwordPaths.login, { email, password: 'kata sandi panjang' })
    const headers = { 'Cf-Access-Jwt-Assertion': await harness.assertion('staff'), Cookie: cookieOf(login) }
    const change = (current: string) => call(passwordPaths.change, { current, password: 'kata sandi baru sekali' }, headers)
    expect((await change('bukan password lama')).status).toBe(403)
    expect((await change('kata sandi panjang')).status).toBe(204)
    expect((await call(SESSION_PATH, undefined, headers, 'GET')).status).not.toBe(200)
    expect((await call(passwordPaths.login, { email, password: 'kata sandi panjang' })).status).toBe(401)
  }, 30_000)

  it('limits one address across many emails', async () => {
    const codes: number[] = []
    for (let i = 0; i < 21; i++) {
      codes.push((await call(passwordPaths.login, { email: `x${i}@example.invalid`, password: 'salah' },
        { 'CF-Connecting-IP': '203.0.113.7' })).status)
    }
    expect(codes.filter((code) => code === 401)).toHaveLength(20)
    expect(codes[20]).toBe(429)
  }, 60_000)

  it('refuses another origin', async () => {
    const response = await call(passwordPaths.login, { email: 'a@example.invalid', password: 'x' }, { Origin: 'https://evil.example' })
    expect(response.status).toBe(403)
  })

  it('limits attempts, even parallel ones and for unknown emails', async () => {
    const attempts = await Promise.all(Array.from({ length: 8 }, () =>
      call(passwordPaths.login, { email: 'nobody@example.invalid', password: 'salah sama sekali' })))
    const codes = attempts.map((response) => response.status).sort()
    expect(codes).toEqual([401, 401, 401, 401, 401, 429, 429, 429])
  }, 30_000)
})
