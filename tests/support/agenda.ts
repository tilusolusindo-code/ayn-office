import { hashToken, opaqueToken } from '../../apps/api/src/access/repository'
import { startAccessHarness, testEmail } from './access'

const identities = ['principal', 'assistant', 'other-owner', 'other-office', 'treasurer', 'event-lead'] as const
type Subject = typeof identities[number]
const origin = 'https://ayn-office.example.invalid'

export async function startAgendaHarness(googleFetch?: typeof fetch) {
  const harness = await startAccessHarness(googleFetch)
  try {
    const { database } = harness
    await database.batch([
      database.prepare("INSERT INTO workspaces VALUES ('office', 'Kantor Sintetis'), ('other', 'Kantor Lain')"),
      database.prepare("INSERT INTO access_events VALUES ('office', 'event-a', 'Event Sintetis')"),
      ...identities.map((subject) => database.prepare(`
        INSERT INTO identities VALUES (?, ?, unixepoch())
      `).bind(subject, testEmail(subject))),
      database.prepare(`
        INSERT INTO mandates(id, subject, workspace_id, event_id, role, parent_id, starts_at, expires_at)
        VALUES
          ('principal-root', 'principal', 'office', NULL, 'owner', NULL, unixepoch(), unixepoch() + 3600),
          ('other-root', 'other-owner', 'office', NULL, 'owner', NULL, unixepoch(), unixepoch() + 3600),
          ('other-office-root', 'other-office', 'other', NULL, 'owner', NULL, unixepoch(), unixepoch() + 3600),
          ('assistant-mandate', 'assistant', 'office', NULL, 'assistant', 'principal-root', unixepoch(), unixepoch() + 3500),
          ('treasurer-mandate', 'treasurer', 'office', NULL, 'treasurer', 'principal-root', unixepoch(), unixepoch() + 3500),
          ('event-mandate', 'event-lead', 'office', 'event-a', 'event_lead', 'assistant-mandate', unixepoch(), unixepoch() + 3400)
      `),
    ])

    async function credentials(subject: Subject) {
      const token = opaqueToken()
      await database.prepare(`
        INSERT INTO sessions(id_hash, subject, started_at, expires_at)
        VALUES (?, ?, unixepoch(), unixepoch() + 1800)
      `).bind(await hashToken(token), subject).run()
      return { token, jwt: await harness.assertion(subject) }
    }

    async function request(
      subject: Subject, path: string,
      { method = 'GET', body, from = origin }: { method?: string; body?: unknown; from?: string } = {},
    ) {
      const { token, jwt } = await credentials(subject)
      const headers = new Headers({
        'Cf-Access-Jwt-Assertion': jwt, Cookie: `__Host-ayn_session=${token}`, Origin: from,
      })
      if (body !== undefined) headers.set('Content-Type', 'application/json')
      return harness.app.request(origin + path, { method, headers, body: JSON.stringify(body) }, harness.bindings)
    }

    return { ...harness, credentials, request }
  } catch (error) {
    await harness.runtime.dispose()
    throw error
  }
}
