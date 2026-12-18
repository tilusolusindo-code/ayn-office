import { HEALTH_PATH, healthResponse } from '../../packages/contracts/src/index'
import { resolveModule } from '../../packages/core/src/index'
import { validateEnv } from '../../apps/api/src/env'
import { describe, expect, it } from 'vitest'

describe('validasi konfigurasi', () => {
  it('mengizinkan mode pengembangan dengan demo nonaktif secara default', () => {
    expect(validateEnv({ APP_MODE: 'development' })).toEqual({
      mode: 'development',
      appName: 'AYN Office',
      demoEnabled: false,
    })
  })

  it('mengaktifkan demo secara eksplisit di mode pengembangan', () => {
    expect(validateEnv({ APP_MODE: 'development', ENABLE_DEMO: 'true' }).demoEnabled).toBe(true)
  })

  it.each([
    {},
    { APP_MODE: 'preview' },
    { APP_MODE: 'development', APP_NAME: ' ' },
    { APP_MODE: 'development', ENABLE_DEMO: 'yes' },
    { APP_MODE: 'production', ENABLE_DEMO: 'true' },
  ])('menolak konfigurasi %j', (bindings) => {
    expect(() => validateEnv(bindings)).toThrow()
  })
})

it('menyelesaikan modul sendiri dan menolak identifier di luar registry', () => {
  expect(resolveModule('system')?.state).toBe('foundation')
  expect(resolveModule('finance')?.state).toBe('foundation')
  expect(resolveModule('wilayah')?.state).toBe('planned')
  expect(resolveModule('not-a-module')).toBeUndefined()
  expect(resolveModule('constructor')).toBeUndefined()
})

it('menetapkan kontrak health yang terversi dan dapat divalidasi', () => {
  expect(HEALTH_PATH).toBe('/api/v1/health')
  expect(healthResponse.safeParse({ status: 'ok', appName: 'AYN Office' }).success).toBe(true)
  expect(healthResponse.safeParse({ status: 'up', appName: 'AYN Office' }).success).toBe(false)
})
