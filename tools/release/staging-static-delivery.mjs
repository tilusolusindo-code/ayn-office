const extensionTypes=Object.freeze({
  html:'text/html; charset=utf-8', css:'text/css; charset=utf-8', js:'application/javascript; charset=utf-8',
  webmanifest:'application/manifest+json', webp:'image/webp', png:'image/png', svg:'image/svg+xml',
})

/** Optional staging-only transport for an already-verified Workers Assets manifest. */
export function wrapStagingAssets(worker,assetPaths,origin){
  if(new globalThis.URL(origin).origin!==origin||!origin.startsWith('https://')) throw new Error('Invalid staging origin')
  const expected=new Map()
  for(const key of assetPaths){
    const mime=extensionTypes[key.split('.').at(-1)]
    if(!/^\/(?:assets\/|brand\/|icons\/)?[a-zA-Z0-9_.-]+$/.test(key)||!mime||key.startsWith('/api')) throw new Error('Invalid staging asset')
    expected.set(key,mime)
  }
  if(!expected.has('/index.html')) throw new Error('Staging HTML asset not found')
  expected.set('/',expected.get('/index.html'))
  return {
    async fetch(request,env,ctx){
      const response=await worker.fetch(request,env,ctx)
      if(!['GET','HEAD'].includes(request.method)||response.status!==200||request.headers.has('range')) return response
      const url=new globalThis.URL(request.url)
      const mime=url.origin===origin?expected.get(url.pathname):undefined
      if(!mime) return response
      const given=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
      if(given&&given!=='application/octet-stream'&&given!=='binary/octet-stream'&&given!==mime.split(';')[0]) return response
      if(given===mime.split(';')[0]&&!response.headers.has('content-disposition')) return response
      const headers=new globalThis.Headers(response.headers)
      headers.set('Content-Type',mime)
      headers.delete('Content-Disposition')
      return new globalThis.Response(response.body,{status:response.status,statusText:response.statusText,headers})
    },
    scheduled(event,env,ctx){return worker.scheduled(event,env,ctx)},
  }
}
