import { HEALTH_PATH } from '@ayn/contracts'
import type { ApiError, HealthResponse } from '@ayn/contracts'
import { resolveModule } from '@ayn/core'
import { Hono } from 'hono'
import { accessRoutes } from './access/routes'
import { passwordRoutes } from './access/password-routes'
import { delegationRoutes } from './access/delegation-routes'
import { notificationRoutes } from './access/notification-routes'
import { teamRoutes } from './team/routes'
import { pushDemoRoutes } from './push/routes'
import { runScheduledPushSimulation } from './push/service'
import { poraRoutes } from './pora/routes'
import {poraReportRoutes} from './pora/report-routes'
import { financeRoutes } from './finance/routes'
import { archiveRoutes } from './archive-routes'
import { secretariatRoutes } from './secretariat/routes'
import { cmsRoutes } from './cms/routes'
import { commerceDemoRoutes } from './commerce-demo/routes'
import { approvalRoutes } from './approvals/routes'
import { runScheduledTeamReminders } from './team/reminders'
import { agendaRoutes } from './agenda/routes'
import { googleRoutes } from './google/routes'
import { agendaSyncRoutes } from './sync/routes'
import { runScheduledAgendaSync } from './sync/service'
import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types'
import type { createAccessVerifier } from './access/identity'
import { validateEnv } from './env'
import type { WorkerBindings } from './env'

const unavailable = { error: { code: 'unavailable' } } satisfies ApiError
export function createApp(verifyAccess?: ReturnType<typeof createAccessVerifier>, googleFetch?: typeof fetch) {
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

  app.route('/', accessRoutes(verifyAccess))
  app.route('/', passwordRoutes(verifyAccess))
  app.route('/', delegationRoutes(verifyAccess))
  app.route('/', notificationRoutes(verifyAccess))
  app.route('/', teamRoutes(verifyAccess))
  app.route('/', pushDemoRoutes(verifyAccess))
  app.route('/', approvalRoutes(verifyAccess))
  app.route('/', poraRoutes(verifyAccess))
  app.route('/', poraReportRoutes(verifyAccess))
  app.route('/', financeRoutes(verifyAccess))
  app.route('/', secretariatRoutes(verifyAccess))
  app.route('/', cmsRoutes(verifyAccess))
  app.route('/', commerceDemoRoutes(verifyAccess))
  app.route('/', archiveRoutes(verifyAccess))
  app.route('/', agendaRoutes(verifyAccess))
  app.route('/', googleRoutes(verifyAccess, googleFetch))
  app.route('/', agendaSyncRoutes(verifyAccess, googleFetch))

  app.notFound((context) => {
    const body: ApiError = { error: { code: 'not_found' } }
    return context.json(body, 404)
  })

  app.onError((_error, context) => context.json(unavailable, 503))

  return app
}

export default {
  fetch: createApp().fetch,
  scheduled(_event: ScheduledController, env: WorkerBindings, context: ExecutionContext) {
    context.waitUntil(runScheduledAgendaSync(env))
    context.waitUntil(runScheduledTeamReminders(env).finally(()=>runScheduledPushSimulation(env)))
  },
}
