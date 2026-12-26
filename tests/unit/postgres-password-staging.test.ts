import { readdir, readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { expect, it } from 'vitest'
import { SESSION_PATH } from '../../packages/contracts/src/index'
import { createAccessVerifier } from '../../apps/api/src/access/identity'
import { passwordPaths } from '../../apps/api/src/access/password-routes'
import { createPostgresStaging } from '../../apps/api/src/postgres-staging'

const origin = 'https://office-preview.example.invalid'
const team = 'ayn-test.cloudflareaccess.com'
const audience = 'a'.repeat(64)
const env = { APP_MODE: 'development', ACCESS_TEAM_DOMAIN: team, ACCESS_AUDIENCE: audience,
  AYN_HYPERDRIVE: { connectionString: 'isolated-fixture' } }

it('runs link, password and login on staging with only the restricted role', async () => {
  const db = new PGlite({ extensions: { pgcrypto } })
  try {
    const folder = new URL('../../database/postgres/', import.meta.url)
    const wanted = /^(0001|0003|0004|0005|0006|0007|0008|0009|0010|0011|0022|0050|0051|0052|0053|0054|0055|0058)_/
    for (const name of (await readdir(folder)).filter((file) => wanted.test(file)).sort()) {
      await db.exec(await readFile(new URL(name, folder), 'utf8'))
    }
    await db.exec(`SET search_path TO ayn_office, public;
      INSERT INTO workspaces VALUES ('office','Sintetis');
      INSERT INTO identities VALUES ('owner','owner@example.invalid',epoch_seconds()),
        ('staff','staff@example.invalid',epoch_seconds());
      INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('root','owner','office','owner',NULL,epoch_seconds()-10,epoch_seconds()+900),
        ('pa','staff','office','assistant','root',epoch_seconds()-10,epoch_seconds()+800);
      RESET search_path; SET ROLE ayn_staging_iam_agenda;`)

    const pair = await generateKeyPair('RS256')
    const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'test', alg: 'RS256' }] })
    const connect = () => ({
      query: <Row>(sql: string, params?: unknown[]) => db.query<Row>(sql, params),
      transaction: <T>(run: (tx: unknown) => Promise<T>) => db.transaction((tx) => run(tx)),
      close: async () => {},
    })
    const worker = createPostgresStaging(createAccessVerifier(() => keys), connect as never)
    const assertion = (who: string) => new SignJWT({ email: who + '@example.invalid' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' }).setIssuer('https://' + team).setSubject(who)
      .setAudience(audience).setIssuedAt().setExpirationTime('5m').sign(pair.privateKey)
    const send = async (who: string, path: string, body?: object, cookie = '') => worker.fetch(new Request(origin + path, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json',
        'Cf-Access-Jwt-Assertion': await assertion(who), Cookie: cookie },
      body: body ? JSON.stringify(body) : undefined,
    }), env)
    const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0]!

    const session = await send('owner', SESSION_PATH)
    expect(session.status).toBeLessThan(300)
    const link = await send('owner', passwordPaths.link, { email: 'staff@example.invalid' }, cookieOf(session))
    expect(link.status).toBe(201)
    const { token } = await link.json() as { token: string }
    const password = 'kata sandi panjang'
    expect((await send('staff', passwordPaths.set, { token, password: 'z'.repeat(73) })).status).toBe(400)
    expect((await send('staff', passwordPaths.set, { token, password })).status).toBe(204)
    expect((await send('staff', passwordPaths.login, { email: 'staff@example.invalid', password })).status).toBe(204)
    // Another Access identity cannot read the hash, so it cannot sign in as this account.
    expect((await send('owner', passwordPaths.login, { email: 'staff@example.invalid', password })).status).toBe(401)
  } finally {
    await db.close()
  }
}, 60_000)
