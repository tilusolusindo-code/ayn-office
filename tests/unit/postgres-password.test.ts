import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'
import { postgresPasswords } from '../../apps/api/src/access/postgres-password'

const migration = (name: string) => readFile(new URL('../../database/postgres/' + name, import.meta.url), 'utf8')

it('matches the D1 password rules on PostgreSQL', async () => {
  const pg = new PGlite()
  try {
    await pg.exec(await migration('0001_iam_foundation.sql'))
    await pg.exec(await migration('0050_password_credentials.sql'))
    await pg.exec(`SET search_path TO ayn_office, public;
      INSERT INTO workspaces VALUES ('office','Kantor sintetis');
      INSERT INTO identities VALUES ('owner','owner@example.invalid',epoch_seconds());
      INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES ('root','owner','office','owner',NULL,epoch_seconds()-10,epoch_seconds()+900);`)
    const store = postgresPasswords(pg)
    const email = 'owner@example.invalid'
    const token = await store.issueSetupToken('owner', 'owner')
    expect(await store.redeemSetupToken(token, 'kata sandi pertama')).toBe(true)
    expect(await store.redeemSetupToken(token, 'kata sandi kedua!!')).toBe(false)
    expect((await store.login(email, 'kata sandi pertama')).status).toBe('ok')
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await store.login(email, 'salah sama sekali')).status).toBe('rejected')
    }
    expect((await store.login(email, 'kata sandi pertama')).status).toBe('limited')
  } finally {
    await pg.close()
  }
}, 30_000)
