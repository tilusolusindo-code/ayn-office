import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { expect, it } from 'vitest'
import { postgresPasswords } from '../../apps/api/src/access/postgres-password'

const migration = (name: string) => readFile(new URL('../../database/postgres/' + name, import.meta.url), 'utf8')

it('matches the D1 password rules on PostgreSQL', async () => {
  const pg = new PGlite({ extensions: { pgcrypto } })
  try {
    await pg.exec(await migration('0001_iam_foundation.sql'))
    await pg.exec(await migration('0050_password_credentials.sql'))
    await pg.exec("DO $$ BEGIN CREATE ROLE ayn_staging_iam_agenda NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$")
    await pg.exec(await migration('0052_password_hash_in_database.sql'))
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
    // The hash is bcrypt and the plain text is never stored.
    const stored = (await pg.query<{ password_hash: string }>('SELECT password_hash FROM ayn_office.password_credentials')).rows[0]!.password_hash
    expect(stored).toMatch(/^\$2a\$10\$/)
    expect(stored).not.toContain('kata sandi')
    // Unknown account, wrong password and an over-long password are all plain rejections.
    expect((await store.login('nobody@example.invalid', 'kata sandi pertama')).status).toBe('rejected')
    expect((await store.login(email, 'x'.repeat(73))).status).toBe('rejected')
    // Composed and decomposed forms of the same letters are the same password.
    const accent = await store.issueSetupToken('owner', 'owner')
    expect(await store.redeemSetupToken(accent, 'kata sandi caf\u00e9!')).toBe(true)
    expect((await store.login(email, 'kata sandi cafe\u0301!')).status).toBe('ok')
    expect(await store.redeemSetupToken(await store.issueSetupToken('owner', 'owner'), 'y'.repeat(73))).toBe(false)
    expect((await store.login(email, 'kata sandi pertama')).status).toBe('rejected')
    await store.redeemSetupToken(await store.issueSetupToken('owner', 'owner'), 'kata sandi pertama')
    expect((await store.login(email, 'kata sandi pertama')).status).toBe('ok')
    await pg.exec('DELETE FROM ayn_office.login_throttle')
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await store.login(email, 'salah sama sekali')).status).toBe('rejected')
    }
    expect((await store.login(email, 'kata sandi pertama')).status).toBe('limited')
  } finally {
    await pg.close()
  }
}, 30_000)
