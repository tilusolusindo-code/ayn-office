import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hashPassword, verifyPassword } from '../../apps/api/src/access/password'
import { issueSetupToken, redeemSetupToken } from '../../apps/api/src/access/password-setup'
import { startAccessHarness, testEmail } from '../support/access'

let harness: Awaited<ReturnType<typeof startAccessHarness>>
beforeAll(async () => {
  harness = await startAccessHarness()
  await harness.database.prepare('INSERT INTO identities(subject,email,created_at) VALUES (?,?,unixepoch())')
    .bind('person', testEmail('person')).run()
}, 60_000)
afterAll(async () => { await harness.runtime.dispose() })

const stored = () => harness.database.prepare('SELECT password_hash FROM password_credentials WHERE subject = ?')
  .bind('person').first<{ password_hash: string }>()

describe('password', () => {
  it('verifies only the right password', async () => {
    const hash = await hashPassword('kata sandi panjang 1')
    expect(await verifyPassword('kata sandi panjang 1', hash)).toBe(true)
    expect(await verifyPassword('kata sandi panjang 2', hash)).toBe(false)
  })
  it('rejects a short password', async () => {
    await expect(hashPassword('pendek')).rejects.toThrow(RangeError)
  })
})

describe('setup link', () => {
  it('works once', async () => {
    const token = await issueSetupToken(harness.database, 'person', 'person')
    expect(await redeemSetupToken(harness.database, token, 'kata sandi pertama')).toBe(true)
    expect(await redeemSetupToken(harness.database, token, 'kata sandi kedua!!')).toBe(false)
    expect(await verifyPassword('kata sandi pertama', (await stored())!.password_hash)).toBe(true)
  })
  it('is cancelled by a newer link', async () => {
    const old = await issueSetupToken(harness.database, 'person', 'person')
    const fresh = await issueSetupToken(harness.database, 'person', 'person')
    expect(await redeemSetupToken(harness.database, old, 'kata sandi ketiga')).toBe(false)
    expect(await redeemSetupToken(harness.database, fresh, 'kata sandi keempat')).toBe(true)
  })
  it('expires', async () => {
    const token = await issueSetupToken(harness.database, 'person', 'person')
    await harness.database.prepare('UPDATE password_setup_tokens SET issued_at = 1, expires_at = 2 WHERE used_at IS NULL').run()
    expect(await redeemSetupToken(harness.database, token, 'kata sandi kelima!')).toBe(false)
  })
})
