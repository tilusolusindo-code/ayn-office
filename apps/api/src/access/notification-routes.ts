import { ACCESS_NOTIFICATIONS_PATH, accessNotificationId, accessNotificationsQuery } from '@ayn/contracts'
import { Hono } from 'hono'
import { accessIdentityAuth, requireD1, sameOrigin } from './auth'
import type { AccessEnv, AccessVerifier } from './auth'
import { createAccessVerifier } from './identity'
import type { AccessIdentity } from './identity'
import { notificationRepository } from './notification-repository'

export function notificationRoutes(
  verify: AccessVerifier = createAccessVerifier(),
  repository: (env:AccessEnv['Bindings'],identity:AccessIdentity,idHash:string)=>ReturnType<typeof notificationRepository> =
    (env,identity,idHash)=>notificationRepository(requireD1(env),identity,idHash),
) {
  const router = new Hono<AccessEnv>()
  const { session } = accessIdentityAuth(verify)

  router.get(ACCESS_NOTIFICATIONS_PATH, async (context) => {
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const query = accessNotificationsQuery.safeParse(context.req.query())
    if (!query.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const page = await repository(context.env, access.identity, access.idHash).list(query.data)
    return page ? context.json(page) : context.json({ error: { code: 'unauthorized' } }, 401)
  })

  router.patch(ACCESS_NOTIFICATIONS_PATH + '/:id/read', async (context) => {
    if (!sameOrigin(context)) return context.json({ error: { code: 'forbidden' } }, 403)
    const access = await session(context)
    if (!access) return context.json({ error: { code: 'unauthorized' } }, 401)
    const id = accessNotificationId.safeParse(context.req.param('id'))
    if (!id.success) return context.json({ error: { code: 'invalid_request' } }, 400)
    const updated = await repository(context.env, access.identity, access.idHash).markRead(id.data)
    return updated ? context.json(updated) : context.json({ error: { code: 'not_found' } }, 404)
  })

  return router
}
