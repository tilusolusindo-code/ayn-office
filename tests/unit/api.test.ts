import { describe, expect, it } from 'vitest'
import { createApp } from '../../apps/api/src/index'

const app = createApp()
import { HEALTH_PATH, healthResponse } from '../../packages/contracts/src/index'

const bindings = { APP_MODE: 'development', APP_NAME: 'Nama Uji' }

describe('integrasi Hono', () => {
  it('mengembalikan hanya data health yang diizinkan', async () => {
    const response = await app.request(HEALTH_PATH, undefined, bindings)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const body: unknown = await response.json()
    expect(body).toEqual({ status: 'ok', appName: 'Nama Uji' })
    expect(healthResponse.parse(body)).toEqual(body)
  })

  it('mengembalikan galat generik jika environment tidak valid', async () => {
    const response = await app.request(HEALTH_PATH, undefined, {
      APP_MODE: 'production',
      ENABLE_DEMO: 'true',
    })
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: { code: 'unavailable' } })
  })

  it.each(['/api/v1/workspaces', '/api/v1/events/synthetic-id', '/api/v1/public/snapshots'])(
    'menolak rute yang belum terdaftar %s',
    async (path) => {
      const response = await app.request(path, undefined, bindings)
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ error: { code: 'not_found' } })
    },
  )

  it('menolak mutasi pada endpoint health', async () => {
    const response = await app.request(HEALTH_PATH, { method: 'POST' }, bindings)
    expect(response.status).toBe(404)
  })
})
