import {buildPushPayload} from '@block65/webcrypto-web-push'
import type {PushSubscription,VapidKeys} from '@block65/webcrypto-web-push'
import {pushSimulationEnabled} from './repository'
import {stagingPushUatDeadline} from './uat-window'

const paths:Readonly<Record<string,RegExp>>={
  'https://fcm.googleapis.com':/^\/fcm\/send\/[A-Za-z0-9_:.-]{1,1500}$/,
  'https://updates.push.services.mozilla.com':/^\/wpush\/v2\/[A-Za-z0-9_.-]{1,1500}$/,
  'https://web.push.apple.com':/^\/[A-Za-z0-9_.-]{1,1500}$/,
}
export function approvedPushEndpoint(value:string) {
  if (value.length>1600) return false
  try {
    const url=new URL(value)
    return url.href===value&&!url.username&&!url.password&&!url.search&&!url.hash
      && (paths[url.origin]?.test(url.pathname)??false)
  } catch {return false}
}

import type { WorkerBindings } from '../env'

// Explicit dev/demo opt-in; absent configuration never makes a network request.
export function webPushKeys(env:WorkerBindings):VapidKeys|undefined {
  const {WEB_PUSH_VAPID_SUBJECT:subject,WEB_PUSH_VAPID_PUBLIC_KEY:publicKey,WEB_PUSH_VAPID_PRIVATE_KEY:privateKey}=env
  if (!pushSimulationEnabled(env)||env.ENABLE_WEB_PUSH_TRANSPORT!=='true'||!stagingPushUatDeadline(env)||!subject||!publicKey||!privateKey
    || !/^mailto:[^\s@]+@[^\s@]+$/.test(subject)||!/^[A-Za-z0-9_-]{87}$/.test(publicKey)
    || !/^[A-Za-z0-9_-]{43}$/.test(privateKey)) return undefined
  return {subject,publicKey,privateKey}
}

export function webPushTransport(env:WorkerBindings,send:typeof fetch) {
  const vapid=webPushKeys(env)
  if (!vapid) return undefined
  return async (subscription:PushSubscription,id:string) => {
    const now=Date.now()
    const deadline=stagingPushUatDeadline(env,now)
    if (!deadline) return 503
    if (!/^[a-f0-9]{32}$/.test(id)||!approvedPushEndpoint(subscription.endpoint)
      || !/^[A-Za-z0-9_-]{87}$/.test(subscription.keys.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(subscription.keys.auth)
      || (subscription.expirationTime!==null&&(!Number.isFinite(subscription.expirationTime)||subscription.expirationTime<=now))) return 400
    let payload:Awaited<ReturnType<typeof buildPushPayload>>
    try { payload=await buildPushPayload({data:{id},options:{ttl:Math.min(60,Math.floor((deadline-now)/1000)),topic:id,urgency:'normal'}},subscription,vapid) }
    catch {return 400}
    try {
      // Encryption can yield while the UAT window closes. Never start an
      // outbound request after its deadline, even if the transport was built earlier.
      const remaining=deadline-Date.now()
      if (remaining<=0) return 503
      const headers=new Headers(payload.headers)
      headers.set('ttl',String(Math.min(60,Math.floor(remaining/1000))))
      const response=await send(subscription.endpoint,{...payload,headers,
        redirect:'error',credentials:'omit',signal:AbortSignal.timeout(Math.min(8000,remaining))})
      return response.status
    } catch {return 503}
  }
}
