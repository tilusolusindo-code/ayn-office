import { HEALTH_PATH } from '@ayn/contracts'
import type { ApiError, HealthResponse } from '@ayn/contracts'
import { resolveModule } from '@ayn/core'
import { Hono } from 'hono'
import { validateEnv } from './env'
import type { WorkerBindings } from './env'

const unavailable = { error: { code: 'unavailable' } } satisfies ApiError
const app = new Hono<{ Bindings: WorkerBindings }>()

app.use('*', async (context, next) => {
  context.header('Cache-Control', 'no-store')
  context.header('X-Content-Type-Options', 'nosniff')
  context.header('X-Robots-Tag', 'noindex, nofollow')
  await next()
})

app.get(HEALTH_PATH, (context) => {
  const config = validateEnv(context.env)
  if (resolveModule('system')?.state !== 'foundation') {
    return context.json(unavailable, 503)
  }

  const body: HealthResponse = { status: 'ok', appName: config.appName }
  return context.json(body)
})

app.notFound((context) => {
  const body: ApiError = { error: { code: 'not_found' } }
  return context.json(body, 404)
})

app.onError((_error, context) => context.json(unavailable, 503))

export default app
