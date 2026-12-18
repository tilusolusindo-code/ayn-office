import { readdir, readFile } from 'node:fs/promises'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { createApp } from '../../apps/api/src/index'
import { createAccessVerifier } from '../../apps/api/src/access/identity'

export const testAudience = 'a'.repeat(64)
export const testEmail = (subject: string) => `${subject}@example.invalid`
const team = 'ayn-test.cloudflareaccess.com'

export async function startAccessHarness(googleFetch?: typeof fetch, migrationLimit = Infinity) {
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: 'export default { fetch() { return new Response(null, { status: 404 }) } }',
    d1Databases: ['DB'],
    r2Buckets: ['TASK_ATTACHMENTS'],
    cf: false,
  }))

  try {
    const database = await runtime.getD1Database('DB')
    const migrations = new URL('../../database/migrations/', import.meta.url)
    const files = (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort().slice(0, migrationLimit)
    for (const name of files) {
      const migration = await readFile(new URL(name, migrations), 'utf8')
      await database.batch(migration.trim().split(';\n\n').map((sql) => database.prepare(sql)))
    }
    const pair = await generateKeyPair('RS256')
    const keySet = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'test', alg: 'RS256' }] })
    const app = createApp(createAccessVerifier(() => keySet), googleFetch)
    return {
      runtime,
      database,
      app,
      bindings: { APP_MODE: 'development', ACCESS_TEAM_DOMAIN: team, ACCESS_AUDIENCE: testAudience, DB: database, TASK_ATTACHMENTS: await runtime.getR2Bucket('TASK_ATTACHMENTS') },
      assertion(subject: string, audience = testAudience, expiration = '5m') {
        return new SignJWT({ email: testEmail(subject) }).setProtectedHeader({ alg: 'RS256', kid: 'test' })
          .setSubject(subject).setIssuer(`https://${team}`).setAudience(audience).setIssuedAt().setExpirationTime(expiration)
          .sign(pair.privateKey)
      },
    }
  } catch (error) {
    await runtime.dispose()
    throw error
  }
}
