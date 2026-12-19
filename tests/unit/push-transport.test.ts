import { expect,it,vi } from 'vitest'
import { approvedPushEndpoint,webPushTransport } from '../../apps/api/src/push/web-transport'
import { Buffer } from 'node:buffer'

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
  const env={APP_MODE:'development',ENABLE_DEMO:'true',ENABLE_PUSH_SIMULATION:'true',ENABLE_WEB_PUSH_TRANSPORT:'true',
    WEB_PUSH_VAPID_SUBJECT:'mailto:push@example.invalid',
    WEB_PUSH_VAPID_PUBLIC_KEY:b64(await crypto.subtle.exportKey('raw',server.publicKey)),
    WEB_PUSH_VAPID_PRIVATE_KEY:(await crypto.subtle.exportKey('jwk',server.privateKey)).d}
  const send=vi.fn<typeof fetch>(async()=>new Response(null,{status:201}))
  expect(webPushTransport({...env,APP_MODE:'production'},send)).toBeUndefined()
  expect(webPushTransport({...env,ENABLE_WEB_PUSH_TRANSPORT:'false'},send)).toBeUndefined()
  expect(webPushTransport({...env,WEB_PUSH_VAPID_PRIVATE_KEY:undefined},send)).toBeUndefined()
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
})
