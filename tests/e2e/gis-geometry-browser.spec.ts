// Paket B.3 — browser acceptance for GisGeometryViewer in REAL Chromium (desktop + mobile projects).
//
// What is real:    Chromium layout/paint/fetch/AbortController, the React app and GIS panel, Access JWT verification
//                  (local JWKS, in-process Worker harness), mandates/workspaces from the synthetic D1 fixture.
// What is stubbed: ONLY the registered-geometry endpoint, held and released by the test (deterministic ordering).
//                  Its authorization semantics are proven separately against the real handler + PostgreSQL
//                  (tests/unit/gis-worker-http.integration.test.ts), not here.
// StrictMode:      the production app does not use it; scenario K uses a test-only host (support/gis-viewer-host.tsx).
// Synthetic data only. No staging, no production, no network beyond 127.0.0.1.
import {fileURLToPath} from 'node:url'
import {expect,test as base} from '@playwright/test'
import type {Page} from '@playwright/test'
import {startExecutiveFixture} from '../support/executive-fixture'
import {DS,DS2,GeometryApi,LEAK,VER,VER2,WS_A,WS_B,fetchProbeScript,geometryBody,geometryUrl} from './support/gis-geometry-api'

const hostFile=fileURLToPath(new URL('./support/gis-viewer-host.tsx',import.meta.url))
const hostHtml=`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body><div id="root"></div>
<script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>t=>t;window.__vite_plugin_react_preamble_installed__=true</script>
<script type="module" src="/@fs${hostFile}"></script></body></html>`

// Any uncaught page error or console error fails the test (stubbed 4xx/5xx network logging is expected and ignored).
const test=base.extend<{problems:string[]}>({
  problems:[async({page},use)=>{
    const problems:string[]=[]
    page.on('pageerror',e=>problems.push('pageerror: '+e.message))
    // Ignored on purpose, and only these: stubbed 4xx/5xx network logging, and the Vite dev-server HMR socket that this
    // sandboxed Chromium blocks (ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS). Neither comes from application code.
    const devServerNoise=[/^Failed to load resource/,/^WebSocket connection to 'ws:\/\/127\.0\.0\.1:4173/,/^\[vite\] failed to connect to websocket/,/^Failed to send error to Vite server/]
    page.on('console',m=>{if(m.type()==='error'&&!devServerNoise.some(r=>r.test(m.text())))problems.push('console.error: '+m.text())})
    await use(problems)
    expect(problems).toEqual([])
  },{auto:true}],
})

type HostWindow={__host:{render:(p:{workspace:string;mandate:string}|null)=>void;strict:boolean};__ignoreAbort:boolean;
  __fetchLog:{url:string;signal:AbortSignal|null}[]}
const viewer=(page:Page)=>page.getByRole('region',{name:'Geometri terdaftar'})
const text=async(page:Page)=>(await viewer(page).textContent())??''

async function openHost(page:Page,strict=true) {
  const api=new GeometryApi(page);await api.install()
  await page.addInitScript({content:fetchProbeScript})
  await page.route(/\/__b3-host\.html/,route=>route.fulfill({status:200,contentType:'text/html',body:hostHtml}))
  await page.goto('/__b3-host.html?strict='+(strict?'1':'0'))
  await page.waitForFunction(()=>Boolean((window as unknown as HostWindow).__host))
  const render=(workspace:string,mandate:string)=>page.evaluate(p=>(window as unknown as HostWindow).__host.render(p),{workspace,mandate})
  const unmount=()=>page.evaluate(()=>(window as unknown as HostWindow).__host.render(null))
  await render(WS_A,'m-1')
  await expect(viewer(page)).toBeVisible()
  return {api,render,unmount}
}

/** Real app: Access-authenticated GIS panel from the synthetic fixture, with extra synthetic mandates for the same subject. */
async function openApp(page:Page,extra:{id:string;workspace:string}[]=[]) {
  const harness=await startExecutiveFixture()
  const assertion=await harness.assertion('ui-owner')
  for(const m of extra)await harness.database.prepare(`INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES (?,'ui-owner',?,'owner',NULL,unixepoch()-86400,unixepoch()+2592000)`).bind(m.id,m.workspace).run()
  const api=new GeometryApi(page,async route=>{
    const request=route.request()
    const headers=new Headers(await request.allHeaders());headers.set('Cf-Access-Jwt-Assertion',assertion)
    const body=request.postDataBuffer()
    const response=await harness.app.request(request.url(),{method:request.method(),headers,body:body?new Uint8Array(body):undefined},harness.bindings)
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
  })
  await api.install()
  // The real panel now mounts MapLibre. Serve basemap tiles locally so the run stays hermetic (no network beyond 127.0.0.1).
  const tile=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64')
  await page.route('https://tile.openstreetmap.org/**',route=>route.fulfill({status:200,contentType:'image/png',body:tile}))
  await page.addInitScript({content:fetchProbeScript})
  await page.goto('/#gis-title')
  await page.getByRole('button',{name:'Masuk',exact:true}).click()
  await expect(viewer(page)).toBeVisible()
  return {api,harness}
}

async function submit(page:Page,ds=DS,ver=VER) {
  const v=viewer(page)
  await v.getByLabel('ID dataset').fill(ds);await v.getByLabel('ID versi').fill(ver)
  await v.getByRole('button',{name:'Tampilkan geometri'}).click()
}
/** Measured in the browser: real SVG geometry, not attribute presence. */
const shapeBoxes=(page:Page)=>viewer(page).locator('.gis-geometry-canvas').evaluate(canvas=>
  [...canvas.querySelectorAll<SVGGraphicsElement>('path.gis-geometry-shape,circle.gis-geometry-point')].map(el=>{
    const b=el.getBBox(),r=el.getBoundingClientRect(),s=getComputedStyle(el)
    return {kind:el.tagName,x:b.x,y:b.y,w:b.width,h:b.height,onScreen:r.width>0&&r.height>0,paint:s.fill!=='none'&&s.visibility!=='hidden'&&s.display!=='none'}
  }))
const fetchLog=(page:Page)=>page.evaluate(()=>(window as unknown as HostWindow).__fetchLog
  .filter(r=>/\/geometry$/.test(r.url)).map(r=>({url:r.url,aborted:Boolean(r.signal?.aborted)})))
const setIgnoreAbort=(page:Page,on:boolean)=>page.evaluate(v=>{(window as unknown as HostWindow).__ignoreAbort=v},on)
/** A deterministic unrelated DOM commit inside the workspace, standing in for a late MapLibre update before the switch. */
const unrelatedMutation=(page:Page)=>page.evaluate(()=>{const el=document.createElement('i');document.querySelector('.gis-workspace')!.append(el);el.remove()})
/** Records whether `needle` is EVER present in the document across all DOM mutations triggered by `action` (every React commit). */
async function everVisible(page:Page,needle:string,action:()=>Promise<unknown>) {
  // Observe structural commits of the GIS workspace, not the entire document: mobile Chromium
  // may mutate its native select popup while opening it, before React receives the new value.
  // Such browser UI mutations are not a stale GIS render and must not count as one.
  await page.evaluate(n=>{
    // The production panel has a .gis-workspace wrapper; the isolated viewer host does not.
    // Fall back to its stable mount node so the same stale-render assertion covers both hosts.
    const root=document.querySelector('.gis-workspace')??document.querySelector('#root')
    if(!root)throw new Error('GIS observation root not found')
    const w=window as unknown as {__seen:boolean;__mo:MutationObserver}
    w.__seen=false
    // In the real app the old content is legitimately on screen until the mandate select changes, while MapLibre keeps
    // mutating the same workspace. Count only commits made once the selection differs. The isolated host has no select.
    const select=root.querySelector<HTMLSelectElement>('.gis-scope select'),initial=select?.value
    w.__mo=new MutationObserver(()=>{if((!select||select.value!==initial)&&root.innerHTML.includes(n))w.__seen=true})
    w.__mo.observe(root,{childList:true,subtree:true})
  },needle)
  await action()
  await page.waitForTimeout(150)   // let React flush; the observer is the assertion, not this delay
  return page.evaluate(()=>{const w=window as unknown as {__seen:boolean;__mo:MutationObserver};w.__mo.takeRecords();w.__mo.disconnect();return w.__seen})
}
const noHorizontalOverflow=(page:Page)=>page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)

test('chromium is a real browser with real SVG layout',async({page,browser},info)=>{
  const {api}=await openHost(page,false)
  info.annotations.push({type:'chromium',description:`${browser.browserType().name()} ${browser.version()} · project ${info.project.name}`})
  expect(browser.browserType().name()).toBe('chromium')
  expect(await page.evaluate(()=>navigator.userAgent)).toMatch(/Chrome\/\d+/)
  await submit(page);await api.waitFor(1);await api.respond(0,200,geometryBody({label:'env'}))
  await expect(viewer(page).locator('path.gis-geometry-shape')).toHaveCount(2)
  const boxes=await shapeBoxes(page)
  expect(boxes.every(b=>b.w>0&&b.h>0&&b.onScreen)).toBe(true)   // jsdom has no layout engine; this needs a real one
})

test('A initial state, then loading while the request is in flight',async({page})=>{
  const {api}=await openHost(page,false)
  await expect(viewer(page).getByText('Belum ada dataset dipilih. Tidak ada data contoh yang ditampilkan.')).toBeVisible()
  await expect(viewer(page).locator('svg')).toHaveCount(0)
  expect(api.held).toHaveLength(0)
  await submit(page)
  await expect(viewer(page).getByRole('status')).toContainText('Memeriksa otorisasi dan memuat geometri')
  await expect(viewer(page).getByRole('button',{name:'Tampilkan geometri'})).toBeDisabled()
  await api.waitFor(1)
  const req=api.at(0).request
  expect(new URL(req.url()).pathname).toBe(geometryUrl('ui-visual','m-1'))
  expect(new URL(req.url()).search).toBe('')
  expect(req.method()).toBe('GET')
  expect(await req.headerValue('accept')).toBe('application/json')
  await expect(viewer(page).locator('svg')).toHaveCount(0)        // nothing drawn before the API answers
})

test('B valid geometry from the API is drawn at the right place with provenance',async({page},info)=>{
  const {api}=await openHost(page,false)
  await submit(page);await api.waitFor(1)
  await api.respond(0,200,geometryBody({label:'ok'}))
  await expect(viewer(page).getByRole('img',{name:'Pratinjau 3 fitur GeoJSON'})).toBeVisible()
  await expect(viewer(page).getByRole('status')).toHaveCount(0)
  const boxes=await shapeBoxes(page)
  const polys=boxes.filter(b=>b.kind==='path'),points=boxes.filter(b=>b.kind==='circle')
  expect(polys).toHaveLength(2);expect(points).toHaveLength(1)
  expect(boxes.every(b=>b.onScreen&&b.paint)).toBe(true)
  const [sw,ne]=[polys[0]!,polys[1]!]                       // feature order: south-west square, north-east square
  expect(ne.x).toBeGreaterThan(sw.x+sw.w)                   // east of it, no overlap
  expect(ne.y+ne.h).toBeLessThan(sw.y)                      // north of it (SVG y grows downward)
  expect(points[0]!.x).toBeGreaterThan(sw.x+sw.w);expect(points[0]!.x).toBeLessThan(ne.x)   // point lies between them
  for(const b of boxes){expect(b.x).toBeGreaterThanOrEqual(0);expect(b.x+b.w).toBeLessThanOrEqual(100);expect(b.y).toBeGreaterThanOrEqual(0);expect(b.y+b.h).toBeLessThanOrEqual(100)}
  expect(await text(page)).toContain('release-ok');expect(await text(page)).toContain('3 fitur · 11 vertex')
  expect(await text(page)).toContain('EPSG:4326 · GeoJSON');expect(await text(page)).toContain('attr-ok')
  expect(await text(page)).toContain('Checksum terverifikasi · abababababab…')
  await info.attach(`b-valid-${info.project.name}.png`,{body:await page.screenshot(),contentType:'image/png'})
})

test('C empty states: no drawable geometry, and an empty collection is refused',async({page})=>{
  const {api}=await openHost(page,false)
  await submit(page);await api.waitFor(1)
  await api.respond(0,200,geometryBody({label:'null',features:[{type:'Feature',properties:{},geometry:null}]}))
  await expect(viewer(page).getByText(/tidak ada geometri yang dapat divisualisasikan/)).toBeVisible()
  await expect(viewer(page).locator('.gis-geometry-canvas')).toHaveCount(0)
  await viewer(page).getByRole('button',{name:'Tampilkan geometri'}).click();await api.waitFor(2)
  await api.respond(1,200,{...geometryBody(),payload:{type:'FeatureCollection',features:[]}})
  await expect(viewer(page).getByRole('alert')).toBeVisible()
  await expect(viewer(page).locator('svg')).toHaveCount(0)
})

test('D API error shows a generic message without the body, and Retry re-requests and recovers',async({page})=>{
  const {api}=await openHost(page,false)
  await submit(page);await api.waitFor(1)
  await api.respond(0,503,{error:{code:'unavailable'},detail:LEAK,payload:LEAK})
  await expect(viewer(page).getByRole('alert')).toContainText('Geometri belum dapat dimuat. Coba lagi.')
  expect(await page.content()).not.toContain(LEAK)
  await expect(viewer(page).locator('svg')).toHaveCount(0)
  await viewer(page).getByRole('button',{name:'Coba lagi'}).click();await api.waitFor(2)
  expect(api.at(1).path).toBe(api.at(0).path)
  await expect(viewer(page).getByRole('status')).toBeVisible()
  await expect(viewer(page).getByRole('alert')).toHaveCount(0)
  await api.respond(1,200,geometryBody({label:'recovered'}))
  await expect(viewer(page).getByText(/release-recovered/)).toBeVisible()
  await expect(viewer(page).getByRole('alert')).toHaveCount(0)
})

for(const [status,message] of [[401,'Sesi berakhir'],[403,'Mandat tidak diizinkan'],[404,'tidak tersedia pada workspace dan mandat aktif'],[413,'melampaui batas']] as const)
  test(`D HTTP ${status} (session/denied/missing/too large) is generic and leaks no payload`,async({page})=>{
    const {api}=await openHost(page,false)
    await submit(page);await api.waitFor(1)
    await api.respond(0,status,{payload:LEAK,message:LEAK,features:[{geometry:LEAK}]})
    await expect(viewer(page).getByRole('alert')).toContainText(message)
    expect(await page.content()).not.toContain(LEAK)
    await expect(viewer(page).locator('svg')).toHaveCount(0)
  })

/** The panel preselects the first mandate it is given; discover it instead of assuming an order. */
async function currentAndOther(page:Page,workspaces:Record<string,string>) {
  const select=page.getByLabel('Mandat peta')
  const current=await select.inputValue()
  const other=Object.keys(workspaces).find(id=>id!==current)!
  return {select,current,other,ws:(id:string)=>workspaces[id]!}
}

test('E workspace change (real app): old map and in-flight request are gone, new workspace is requested',async({page})=>{
  const {api}=await openApp(page,[{id:'ui-owner-b',workspace:WS_B}])
  const {select,current,other,ws}=await currentAndOther(page,{'ui-owner':WS_A,'ui-owner-b':WS_B})
  await submit(page);await api.waitFor(1)
  expect(api.at(0).path).toBe(geometryUrl(ws(current),current))
  await api.respond(0,200,geometryBody({workspace:ws(current),label:'wsOld'}))
  await expect(viewer(page).getByText(/release-wsOld/)).toBeVisible()
  const stale=await everVisible(page,'release-wsOld',async()=>{await unrelatedMutation(page);await select.selectOption(other)})
  expect(stale).toBe(false)                                         // never present in ANY commit after the switch
  await expect(page.getByRole('region',{name:'Geometri terdaftar'})).toHaveCount(1)   // the old viewer is really gone
  await expect(viewer(page).getByText('Belum ada dataset dipilih')).toBeVisible()
  expect(await page.content()).not.toContain('release-wsOld')
  await submit(page);await api.waitFor(2)
  expect(api.at(1).path).toBe(geometryUrl(ws(other),other))
  await api.respond(1,200,geometryBody({workspace:ws(other),label:'wsNew'}))
  await expect(viewer(page).getByText(/release-wsNew/)).toBeVisible()
  expect(await text(page)).not.toContain('wsOld')
  expect(api.held).toHaveLength(2)
})

test('E in-flight request is cancelled when the workspace changes and its late response is not shown (real app)',async({page})=>{
  const {api}=await openApp(page,[{id:'ui-owner-b',workspace:WS_B}])
  const {select,current,other}=await currentAndOther(page,{'ui-owner':WS_A,'ui-owner-b':WS_B})
  await submit(page);await api.waitFor(1)
  await select.selectOption(other)
  await expect.poll(()=>api.aborted.length,{timeout:5000}).toBe(1)
  expect(api.aborted[0]).toContain(`/gis/${current}/`)
  expect(await api.respond(0,200,geometryBody({label:'late'}))).toBe(false)
  await expect(page.getByRole('region',{name:'Geometri terdaftar'})).toHaveCount(1)
  expect(await page.content()).not.toContain('release-late')
})

test('F mandate change (real app, same workspace): previous mandate data and requests never survive',async({page})=>{
  const {api}=await openApp(page,[{id:'ui-owner-2',workspace:WS_A}])
  const {select,current,other}=await currentAndOther(page,{'ui-owner':WS_A,'ui-owner-2':WS_A})
  await submit(page);await api.waitFor(1)
  expect(api.at(0).path).toBe(geometryUrl(WS_A,current))
  await api.respond(0,200,geometryBody({label:'m1'}))
  await expect(viewer(page).getByText(/release-m1/)).toBeVisible()
  const stale=await everVisible(page,'release-m1',async()=>{await unrelatedMutation(page);await select.selectOption(other)})
  expect(stale).toBe(false)
  await expect(page.getByRole('region',{name:'Geometri terdaftar'})).toHaveCount(1)   // regression: duplicate React keys used to leave the old viewer mounted
  await expect(viewer(page).getByText('Belum ada dataset dipilih')).toBeVisible()
  expect(await page.content()).not.toContain('release-m1')
  await submit(page);await api.waitFor(2)
  expect(api.at(1).path).toBe(geometryUrl(WS_A,other))
  expect(api.held).toHaveLength(2)                                  // no stray request for the old mandate
})

test('E/F isolated prop change (host): no stale first paint for workspace-only and mandate-only changes',async({page})=>{
  const {api,render}=await openHost(page,false)
  await submit(page);await api.waitFor(1);await api.respond(0,200,geometryBody({label:'first'}))
  await expect(viewer(page).getByText(/release-first/)).toBeVisible()
  expect(await everVisible(page,'release-first',()=>render('other-workspace','m-1'))).toBe(false)
  await submit(page);await api.waitFor(2);await api.respond(1,200,geometryBody({workspace:'other-workspace',label:'second'}))
  await expect(viewer(page).getByText(/release-second/)).toBeVisible()
  expect(await everVisible(page,'release-second',()=>render('other-workspace','m-2'))).toBe(false)
  expect(api.held).toHaveLength(2)
})

test('G race (real browser abort): a response for the superseded request cannot reach the UI',async({page})=>{
  const {api,render}=await openHost(page,false)
  await submit(page);await api.waitFor(1)                                   // #0 context m-1, in flight
  await render(WS_A,'m-2');await submit(page,DS2,VER2);await api.waitFor(2)   // #1 context m-2, in flight
  await expect.poll(()=>api.aborted.length).toBe(1)                          // Chromium cancelled #0 when the context changed
  await api.respond(1,200,geometryBody({dataset:DS2,version:VER2,label:'new'}))
  await expect(viewer(page).getByText(/release-new/)).toBeVisible()
  expect(await api.respond(0,200,geometryBody({label:'old'}))).toBe(false)  // cancelled request: the page cannot receive it
  await page.waitForTimeout(150)
  expect(await text(page)).toContain('release-new');expect(await text(page)).not.toContain('release-old')
})

test('G race (transport ignores AbortSignal): late old response never overwrites the newer one, both arrival orders',async({page})=>{
  const {api,render}=await openHost(page,false)
  await setIgnoreAbort(page,true)
  for(const order of ['old-last','old-first'] as const) {
    const base=api.held.length
    await render(WS_A,'m-'+order);await submit(page);await api.waitFor(base+1)          // old request
    await render(WS_A,'n-'+order);await submit(page,DS2,VER2);await api.waitFor(base+2)  // new request
    if(order==='old-last') {
      await api.respond(base+1,200,geometryBody({dataset:DS2,version:VER2,label:'new1'}))
      await expect(viewer(page).getByText(/release-new1/)).toBeVisible()
      expect(await api.respond(base,200,geometryBody({label:'old1'}))).toBe(true)     // really delivered to the page
      await page.waitForTimeout(150)
      expect(await text(page)).toContain('release-new1');expect(await text(page)).not.toContain('release-old1')
    } else {
      expect(await api.respond(base,200,geometryBody({label:'old2'}))).toBe(true)
      await page.waitForTimeout(150)
      expect(await text(page)).not.toContain('release-old2')
      await expect(viewer(page).getByRole('status')).toBeVisible()                    // still waiting for the active request
      await api.respond(base+1,200,geometryBody({dataset:DS2,version:VER2,label:'new2'}))
      await expect(viewer(page).getByText(/release-new2/)).toBeVisible()
      expect(await text(page)).not.toContain('release-old2')
    }
  }
})

test('H in-flight request is cancelled by the browser on context change and on unmount',async({page})=>{
  const {api,render,unmount}=await openHost(page,false)
  await submit(page);await api.waitFor(1)
  await render(WS_B,'m-1')
  await expect.poll(()=>api.aborted.length,{timeout:5000}).toBe(1)          // Chromium reported net::ERR_ABORTED
  expect(api.aborted[0]).toBe(geometryUrl(WS_A,'m-1'))
  await submit(page,DS2,VER2);await api.waitFor(2)
  await unmount()
  await expect(viewer(page)).toHaveCount(0)
  await expect.poll(()=>api.aborted.length,{timeout:5000}).toBe(2)
  expect(api.aborted[1]).toBe(geometryUrl(WS_B,'m-1',DS2,VER2))
  expect((await fetchLog(page)).map(r=>r.aborted)).toEqual([true,true])     // AbortSignal state observed inside the page
  expect(await api.respond(1,200,geometryBody({workspace:WS_B,dataset:DS2,version:VER2,label:'late'}))).toBe(false)
  expect(await page.content()).not.toContain('release-late')
})

test('H completed request is not aborted and nothing extra is requested after unmount',async({page})=>{
  const {api,unmount}=await openHost(page,false)
  await submit(page);await api.waitFor(1);await api.respond(0,200,geometryBody({label:'done'}))
  await expect(viewer(page).getByText(/release-done/)).toBeVisible()
  await unmount()
  await page.waitForTimeout(150)
  expect(api.aborted).toEqual([]);expect(api.held).toHaveLength(1)
})

for(const [name,wrong] of [['workspace',{workspace:'someone-elses-workspace'}],['dataset',{dataset:DS2}],['version',{version:VER2}]] as const)
  test(`I a response whose ${name} identity differs from the request is rejected and never drawn`,async({page})=>{
    const {api}=await openHost(page,false)
    await submit(page);await api.waitFor(1)
    await api.respond(0,200,geometryBody({label:'wrong',...wrong}))
    await expect(viewer(page).getByRole('alert')).toContainText('Respons API tidak cocok')
    await expect(viewer(page).locator('svg')).toHaveCount(0)
    expect(await page.content()).not.toContain('release-wrong');expect(await page.content()).not.toContain('attr-wrong')
  })

test('I a contract-violating 200 (unverified integrity / extra field) is rejected and never drawn',async({page})=>{
  const {api}=await openHost(page,false)
  await submit(page);await api.waitFor(1)
  await api.respond(0,200,{...geometryBody({label:'bad'}),integrity:{...geometryBody().integrity,verified:false}})
  await expect(viewer(page).getByRole('alert')).toBeVisible()
  await expect(viewer(page).locator('svg')).toHaveCount(0)
  await viewer(page).getByRole('button',{name:'Coba lagi'}).click();await api.waitFor(2)
  await api.respond(1,200,{...geometryBody({label:'extra'}),leak:LEAK})
  await expect(viewer(page).locator('svg')).toHaveCount(0)
  expect(await page.content()).not.toContain(LEAK)
})

test('J viewport: map and metadata stay readable with no horizontal overflow (project size and 320px)',async({page},info)=>{
  const {api}=await openApp(page)
  await submit(page);await api.waitFor(1)
  await api.respond(0,200,geometryBody({label:'viewport-with-a-deliberately-long-release-identifier-0123456789abcdef'}))
  await expect(viewer(page).getByRole('img',{name:/Pratinjau/})).toBeVisible()
  for(const width of [0,320]) {
    if(width)await page.setViewportSize({width,height:720})
    const w=page.viewportSize()!.width
    expect(await noHorizontalOverflow(page)).toBe(true)
    const m=await viewer(page).evaluate(section=>{
      const box=(el:Element)=>{const r=el.getBoundingClientRect();return {l:r.left,r:r.right,w:r.width,h:r.height}}
      const canvas=section.querySelector('.gis-geometry-canvas')!,meta=section.querySelector('.gis-geometry-meta')!
      return {section:box(section),canvas:box(canvas),metaItems:[...meta.children].map(box),
        metaFont:parseFloat(getComputedStyle(meta).fontSize),metaClipped:meta.scrollWidth>meta.clientWidth+1,
        inputs:[...section.querySelectorAll('input,button')].map(box),
        shapes:[...canvas.querySelectorAll('path.gis-geometry-shape')].map(p=>{const r=p.getBoundingClientRect();return {l:r.left,r:r.right,w:r.width}})}
    })
    expect(m.section.l).toBeGreaterThanOrEqual(0);expect(m.section.r).toBeLessThanOrEqual(w+1)
    expect(m.canvas.w).toBeGreaterThan(w*0.6);expect(m.canvas.h).toBeGreaterThanOrEqual(150)
    expect(m.shapes.length).toBe(2)
    for(const s of m.shapes){expect(s.w).toBeGreaterThan(8);expect(s.l).toBeGreaterThanOrEqual(m.canvas.l-1);expect(s.r).toBeLessThanOrEqual(m.canvas.r+1)}
    for(const item of m.metaItems){expect(item.l).toBeGreaterThanOrEqual(-1);expect(item.r).toBeLessThanOrEqual(w+1)}
    expect(m.metaClipped).toBe(false);expect(m.metaFont).toBeGreaterThanOrEqual(11)
    for(const c of m.inputs){expect(c.h).toBeGreaterThanOrEqual(40);expect(c.r).toBeLessThanOrEqual(w+1)}   // touch-sized controls inside the screen
    await info.attach(`j-${info.project.name}-${w}px.png`,{body:await page.screenshot(),contentType:'image/png'})
  }
})

test('K StrictMode: one request per submit, no stale first paint, no leaked or duplicated effects',async({page})=>{
  const {api,render,unmount}=await openHost(page,true)
  expect(await page.evaluate(()=>(window as unknown as HostWindow).__host.strict)).toBe(true)
  await submit(page);await api.waitFor(1)
  await page.waitForTimeout(200)
  expect(api.held).toHaveLength(1)                                           // StrictMode's double effect run must not double-fetch
  await api.respond(0,200,geometryBody({label:'s1'}))
  await expect(viewer(page).getByText(/release-s1/)).toBeVisible()
  expect(await shapeBoxes(page)).toHaveLength(3)                             // each feature exactly once
  expect(await everVisible(page,'release-s1',()=>render(WS_B,'m-1'))).toBe(false)
  await expect(viewer(page).getByText('Belum ada dataset dipilih')).toBeVisible()
  await submit(page,DS2,VER2);await api.waitFor(2)
  await render(WS_B,'m-2')                                                   // switch while in flight
  await expect.poll(()=>api.aborted.length).toBe(1)
  expect(await api.respond(1,200,geometryBody({workspace:WS_B,dataset:DS2,version:VER2,label:'s-stale'}))).toBe(false)
  await submit(page,DS2,VER2);await api.waitFor(3)
  await api.respond(2,200,geometryBody({workspace:WS_B,dataset:DS2,version:VER2,label:'s2'}))
  await expect(viewer(page).getByText(/release-s2/)).toBeVisible()
  await page.waitForTimeout(150)
  expect(await text(page)).not.toContain('s-stale');expect(await text(page)).not.toContain('release-s1')
  expect(api.held).toHaveLength(3)                                           // exactly one request per user submit
  await unmount()
  await expect(viewer(page)).toHaveCount(0)
  expect(api.held).toHaveLength(3)
})

test('K StrictMode: error → retry → recovery behaves like production mode',async({page})=>{
  const {api}=await openHost(page,true)
  await submit(page);await api.waitFor(1)
  await api.respond(0,503,{payload:LEAK})
  await expect(viewer(page).getByRole('alert')).toBeVisible()
  await viewer(page).getByRole('button',{name:'Coba lagi'}).click();await api.waitFor(2)
  await page.waitForTimeout(150)
  expect(api.held).toHaveLength(2)
  await api.respond(1,200,geometryBody({label:'again'}))
  await expect(viewer(page).getByText(/release-again/)).toBeVisible()
  await expect(viewer(page).getByRole('alert')).toHaveCount(0)
  expect(await page.content()).not.toContain(LEAK)
})
