import { expect,it,vi } from 'vitest'
import { approvedPushEndpoint,webPushTransport } from '../../apps/api/src/push/web-transport'
import { Buffer } from 'node:buffer'
import { POSTGRES_STAGING_ORIGIN } from '../../apps/api/src/postgres-staging-origin'
import { validStagingPushBuildWindow } from '../../apps/api/src/push/uat-window'

const utc=(time:number)=>new Date(time).toISOString().replace(/\.\d+Z$/,'Z')

const b64=(value:ArrayBuffer)=>Buffer.from(value).toString('base64url')
it('uses only canonical, provider-specific HTTPS delivery endpoints',()=>{
  expect(approvedPushEndpoint('https://fcm.googleapis.com/fcm/send/test:device-1')).toBe(true)
  expect(approvedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/synthetic')).toBe(true)
  expect(approvedPushEndpoint('https://web.push.apple.com/synthetic')).toBe(true)
  for(const url of ['http://fcm.googleapis.com/fcm/send/a','https://fcm.googleapis.com.example.invalid/fcm/send/a',
    'https://fcm.googleapis.com@localhost/fcm/send/a','https://fcm.googleapis.com:444/fcm/send/a',
    'https://fcm.googleapis.com/fcm/send/a?url=https://example.invalid','https://fcm.googleapis.com/fcm/send/a#fragment',
    'https://fcm.googleapis.com/fcm/send/%2Fa','https://fcm.googleapis.com/other','https://127.0.0.1/fcm/send/a']) {
    expect(approvedPushEndpoint(url)).toBe(false)
  }
})

it('encodes only an opaque notification through the library and uses an injected HTTP fixture',async()=>{
  const server=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const browser=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits'])
  const now=Date.now()
  const end=Math.floor((now+600_000)/1000)*1000
  const env={APP_MODE:'development',ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true',ENABLE_WEB_PUSH_TRANSPORT:'true',
    AYN_PUSH_UAT_ORIGIN:POSTGRES_STAGING_ORIGIN,AYN_PUSH_UAT_START_AT:utc(now-60_000),AYN_PUSH_UAT_END_AT:utc(end),
    WEB_PUSH_VAPID_SUBJECT:'mailto:push@example.invalid',
    WEB_PUSH_VAPID_PUBLIC_KEY:b64(await crypto.subtle.exportKey('raw',server.publicKey)),
    WEB_PUSH_VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',server.privateKey)).d}
  const send=vi.fn<typeof fetch>(async()=>new Response(null,{status:201}))
  expect(webPushTransport({...env,APP_MODE:'production'},send)).toBeUndefined()
  expect(webPushTransport({...env,ENABLE_WEB_PUSH_TRANSPORT:'false'},send)).toBeUndefined()
  expect(webPushTransport({...env,WEB_PUSH_VAPID_PRIVATE_KEY:undefined},send)).toBeUndefined()
  for(const invalid of [
    {...env,AYN_PUSH_UAT_END_AT:undefined},
    {...env,AYN_PUSH_UAT_END_AT:utc(now-1000)},
    {...env,AYN_PUSH_UAT_START_AT:utc(now+60_000)},
    {...env,AYN_PUSH_UAT_END_AT:utc(now+3_600_000)},
    {...env,AYN_PUSH_UAT_ORIGIN:'https://foreign.invalid'},
    {...env,AYN_PUSH_UAT_START_AT:'2026-02-30T01:00:00Z'},
  ]) expect(webPushTransport(invalid,send)).toBeUndefined()
  expect(send).not.toHaveBeenCalled()
  const transport=webPushTransport(env,send)!
  const id='a'.repeat(32)
  const browserSub={endpoint:'https://fcm.googleapis.com/fcm/send/synthetic',expirationTime:null,
    keys:{p256dh:b64(await crypto.subtle.exportKey('raw',browser.publicKey)),auth:b64(crypto.getRandomValues(new Uint8Array(16)).buffer)}}
  expect(await transport({...browserSub,endpoint:'https://example.invalid/'},id)).toBe(400)
  expect(await transport({...browserSub,expirationTime:1},id)).toBe(400)
  expect(await transport(browserSub,'judul pribadi')).toBe(400)
  expect(send).not.toHaveBeenCalled()
  expect(await transport(browserSub,id)).toBe(201)
  const [url,request]=send.mock.calls[0]!
  expect(url).toBe(browserSub.endpoint)
  expect(request).toMatchObject({method:'post',redirect:'error',credentials:'omit'})
  const headers=new Headers(request!.headers)
  expect(headers.get('content-encoding')).toBe('aes128gcm')
  expect(headers.get('authorization')).toMatch(/^vapid /)
  expect(headers.get('topic')).toBe(id)
  expect(request!.body).toBeInstanceOf(Uint8Array)
  send.mockRejectedValueOnce(new Error('fixture transient error'))
  expect(await transport(browserSub,id)).toBe(503)
  send.mockClear()
  const clock=vi.spyOn(Date,'now').mockReturnValue(end)
  try {
    expect(await transport(browserSub,id)).toBe(503)
    expect(send).not.toHaveBeenCalled()
  } finally {clock.mockRestore()}
})

it('validates build time and bounds a staging Push test to one hour',()=>{
  const start=Date.UTC(2026,11,20,1)
  const end=start+3_600_000
  expect(validStagingPushBuildWindow(utc(start),utc(end),start)).toBe(true)
  expect(validStagingPushBuildWindow(utc(start),utc(end+1000),start)).toBe(false)
  expect(validStagingPushBuildWindow(utc(start),utc(end),end)).toBe(false)
  expect(validStagingPushBuildWindow(utc(start),utc(end),start-86_401_000)).toBe(false)
})
