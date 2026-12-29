// @vitest-environment jsdom
// Paket B.2 — React lifecycle tests for GisGeometryViewer.
// Real react-dom/client + act; only `fetch` is replaced with a deferred-promise controller so that
// request ordering (race), cancellation and late responses are fully deterministic. Synthetic data only.
import {act,createElement,Fragment,useLayoutEffect} from 'react'
import {createRoot} from 'react-dom/client'
import type {Root} from 'react-dom/client'
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import type {MockInstance} from 'vitest'
import GisGeometryViewer from '../../apps/office/src/gis-geometry-viewer'

;(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true

const WS_A='workspace-a',WS_B='workspace-b',M1='mandate-1',M2='mandate-2'
const DS='dddddddd-dddd-4ddd-8ddd-000000000101',VER='dddddddd-dddd-4ddd-8ddd-000000000201'
const DS2='dddddddd-dddd-4ddd-8ddd-000000000102',VER2='dddddddd-dddd-4ddd-8ddd-000000000202'
const LEAK='SECRET-PAYLOAD-MARKER-106.123456'
const square=[[[106.8,-6.2],[106.85,-6.2],[106.85,-6.16],[106.8,-6.16],[106.8,-6.2]]]
const urlFor=(ws:string,mandate:string,ds=DS,ver=VER)=>
  `/api/v1/workspaces/${ws}/gis/${mandate}/datasets/${ds}/versions/${ver}/geometry`

type Opts={workspace?:string;dataset?:string;version?:string;label?:string;geometry?:unknown}
const body=(o:Opts={})=>({
  workspaceId:o.workspace??WS_A,datasetId:o.dataset??DS,versionId:o.version??VER,format:'GeoJSON',crs:'EPSG:4326',
  payload:{type:'FeatureCollection',features:[{type:'Feature',properties:{},geometry:'geometry' in o?o.geometry:{type:'Polygon',coordinates:square}}]},
  integrity:{verified:true,sha256:'ab'.repeat(32),canonicalBytes:300,featureCount:1,vertexCount:5,validatorVersion:'synthetic-v1'},
  provenance:{sourceRelease:`release-${o.label??'x'}`,producer:'Synthetic',steward:'Synthetic',sourcePortal:'Synthetic',
    sourceArtifactUrl:'https://example.invalid/a.geojson',licenseIdentifier:'SYNTHETIC',licenseUrl:'https://example.invalid/l',
    reuseStatus:'permission_granted',attribution:`attr-${o.label??'x'}`},
})
const json=(status:number,payload:unknown)=>new Response(JSON.stringify(payload),{status,headers:{'Content-Type':'application/json'}})

// ---- controllable fetch -------------------------------------------------------------------------
type Call={url:string;init:RequestInit;signal:AbortSignal;resolve:(r:Response)=>void;reject:(e:unknown)=>void}
let calls:Call[]=[]
let honorAbort=true   // false = worst case: a transport that ignores the AbortSignal and still delivers late
function installFetch() {
  calls=[]
  vi.stubGlobal('fetch',(input:string,init:RequestInit)=>new Promise<Response>((resolve,reject)=>{
    const signal=init.signal as AbortSignal
    calls.push({url:String(input),init,signal,resolve,reject})
    if(honorAbort)signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  }))
}
const call=(i:number)=>{const c=calls[i];if(!c)throw new Error(`no fetch call #${i} (have ${calls.length})`);return c}

// ---- mounting / interaction helpers -------------------------------------------------------------
type Props={workspace:string;mandate:string}
const mounted:{root:Root;container:HTMLElement}[]=[]
function Probe({container,snaps}:{container:HTMLElement;snaps:string[]}) {
  // layout effects run in the commit, after DOM mutation and BEFORE passive effects (useEffect):
  // this records exactly what the first committed render after a prop change puts on screen.
  useLayoutEffect(()=>{snaps.push(container.querySelector('.gis-geometry-viewer')?.textContent??'')})
  return null
}
async function mount(props:Props) {
  const container=document.createElement('div');document.body.append(container)
  const root=createRoot(container);mounted.push({root,container})
  const snaps:string[]=[]
  const tree=(p:Props)=>createElement(Fragment,null,createElement(GisGeometryViewer,p),createElement(Probe,{container,snaps}))
  await act(async()=>{root.render(tree(props))})
  return {container,snaps,
    rerender:async(p:Props)=>{await act(async()=>{root.render(tree(p))})},
    unmount:async()=>{await act(async()=>{root.unmount()})}}
}
const text=(c:HTMLElement)=>c.textContent??''
const settle=()=>act(async()=>{await new Promise(r=>setTimeout(r,0))})
async function typeInto(c:HTMLElement,label:string,value:string) {
  const lab=[...c.querySelectorAll('label')].find(l=>l.textContent?.startsWith(label))
  const input=lab?.querySelector('input');if(!input)throw new Error('missing field '+label)
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!
  await act(async()=>{set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}))})
}
async function click(c:HTMLElement,name:string) {
  const b=[...c.querySelectorAll('button')].find(x=>x.textContent===name);if(!b)throw new Error('missing button '+name)
  await act(async()=>{b.click()})
}
async function submit(c:HTMLElement,ds=DS,ver=VER) {
  await typeInto(c,'ID dataset',ds);await typeInto(c,'ID versi',ver);await click(c,'Tampilkan geometri')
}
async function respond(i:number,res:Response) {await act(async()=>{call(i).resolve(res)});await settle()}
const shapes=(c:HTMLElement)=>c.querySelectorAll('path.gis-geometry-shape').length

let errorSpy:MockInstance<typeof console.error>
beforeEach(()=>{honorAbort=true;installFetch();errorSpy=vi.spyOn(console,'error').mockImplementation(()=>{})})
afterEach(async()=>{
  const errors=errorSpy.mock.calls.map(c=>String(c[0])) // React act()/unmounted-update warnings land here
  for(const m of mounted.splice(0)){await act(async()=>{m.root.unmount()});m.container.remove()}
  vi.unstubAllGlobals();errorSpy.mockRestore()
  expect(errors).toEqual([])
})

describe('GisGeometryViewer React lifecycle (real react-dom + act, controlled fetch)',()=>{
  it('S1 shows the loading state while the request is in flight and sends one exact, credentialed, no-store GET',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    expect(text(v.container)).toContain('Belum ada dataset dipilih')
    expect(calls).toHaveLength(0)
    await submit(v.container)
    expect(calls).toHaveLength(1)
    expect(call(0).url).toBe(urlFor(WS_A,M1))
    expect(call(0).init).toMatchObject({method:'GET',credentials:'same-origin',cache:'no-store'})
    expect(text(v.container)).toContain('Memeriksa otorisasi dan memuat geometri')
    expect(v.container.querySelector('[role=status]')).not.toBeNull()
    expect(v.container.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true)
    expect(shapes(v.container)).toBe(0)
  })

  it('S2 renders validated geometry from the API response and clears loading',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await respond(0,json(200,body({label:'ok'})))
    expect(shapes(v.container)).toBe(1)
    expect(v.container.querySelector('path.gis-geometry-shape')!.getAttribute('d')).toMatch(/^M[\d. ]+ L.* Z$/)
    expect(text(v.container)).toContain('release-ok')
    expect(text(v.container)).toContain('1 fitur · 5 vertex')
    expect(text(v.container)).toContain('attr-ok')
    expect(text(v.container)).not.toContain('Memeriksa otorisasi')
    expect(v.container.querySelector('[role=alert]')).toBeNull()
  })

  it('S3 shows empty states: nothing selected, no drawable geometry, and an empty collection is refused',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    expect(text(v.container)).toContain('Belum ada dataset dipilih. Tidak ada data contoh yang ditampilkan.')
    expect(v.container.querySelector('svg')).toBeNull()
    await submit(v.container)
    await respond(0,json(200,body({geometry:null,label:'null-geom'})))
    expect(text(v.container)).toContain('tidak ada geometri yang dapat divisualisasikan')
    expect(shapes(v.container)).toBe(0)
    // zero features violates the contract (min 1): must be an error, never a silently blank "success"
    await click(v.container,'Tampilkan geometri')
    await respond(1,json(200,{...body(),payload:{type:'FeatureCollection',features:[]}}))
    expect(v.container.querySelector('[role=alert]')).not.toBeNull()
    expect(v.container.querySelector('svg')).toBeNull()
  })

  it('S4 shows a generic error (no body leak) and Retry issues a new identical request that can recover',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await respond(0,json(503,{error:{code:'unavailable'},detail:LEAK,payload:LEAK}))
    const alert=v.container.querySelector('[role=alert]')
    expect(alert?.textContent).toContain('Geometri belum dapat dimuat. Coba lagi.')
    expect(text(v.container)).not.toContain(LEAK)
    expect(shapes(v.container)).toBe(0)
    await click(v.container,'Coba lagi')
    expect(calls).toHaveLength(2)
    expect(call(1).url).toBe(call(0).url)
    expect(text(v.container)).toContain('Memeriksa otorisasi')
    expect(v.container.querySelector('[role=alert]')).toBeNull()
    await respond(1,json(200,body({label:'recovered'})))
    expect(text(v.container)).toContain('release-recovered')
    expect(v.container.querySelector('[role=alert]')).toBeNull()
  })

  it.each([[401,'Sesi berakhir'],[403,'Mandat tidak diizinkan'],[404,'tidak tersedia pada workspace dan mandat aktif'],[413,'melampaui batas']])(
    'S4b HTTP %i maps to a fixed message and never renders the response body',async(status,expected)=>{
      const v=await mount({workspace:WS_A,mandate:M1})
      await submit(v.container)
      await respond(0,json(status,{payload:LEAK,message:LEAK}))
      expect(v.container.querySelector('[role=alert]')?.textContent).toContain(expected)
      expect(text(v.container)).not.toContain(LEAK)
      expect(shapes(v.container)).toBe(0)
    })

  it('S5 switching workspace never shows the previous workspace data — including on the first committed render',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await respond(0,json(200,body({label:'wsA'})))
    expect(text(v.container)).toContain('attr-wsA')
    v.snaps.length=0
    await v.rerender({workspace:WS_B,mandate:M1})
    expect(v.snaps.length).toBeGreaterThan(0)
    for(const snap of v.snaps){expect(snap).not.toContain('attr-wsA');expect(snap).not.toContain('release-wsA')}   // every commit, not only the settled one
    expect(text(v.container)).not.toContain('attr-wsA')
    expect(shapes(v.container)).toBe(0)
    expect(text(v.container)).toContain('Belum ada dataset dipilih')
  })

  it('S6 switching mandate never shows the previous mandate data — including on the first committed render',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await respond(0,json(200,body({label:'m1'})))
    expect(text(v.container)).toContain('attr-m1')
    v.snaps.length=0
    await v.rerender({workspace:WS_A,mandate:M2})
    expect(v.snaps.length).toBeGreaterThan(0)
    for(const snap of v.snaps){expect(snap).not.toContain('attr-m1');expect(snap).not.toContain('release-m1')}
    expect(shapes(v.container)).toBe(0)
  })

  it('S6b a context change never fires a request for the old workspace/mandate (no stale effect re-run)',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await respond(0,json(200,body({label:'m1'})))
    expect(calls).toHaveLength(1)
    await v.rerender({workspace:WS_A,mandate:M2})
    await settle()
    expect(calls).toHaveLength(1)                                   // nothing new was requested
    await v.rerender({workspace:WS_B,mandate:M2})
    await settle()
    expect(calls).toHaveLength(1)
  })

  it('S6c an error from the old context is not shown after the context changes',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await respond(0,json(403,{payload:LEAK}))
    expect(v.container.querySelector('[role=alert]')).not.toBeNull()
    v.snaps.length=0
    await v.rerender({workspace:WS_A,mandate:M2})
    for(const snap of v.snaps)expect(snap).not.toContain('Mandat tidak diizinkan')
    expect(v.container.querySelector('[role=alert]')).toBeNull()
  })

  it('S7 race: an older response that arrives AFTER the newer one never overwrites it (transport ignores abort)',async()=>{
    honorAbort=false
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)                                        // call 0: context A/M1, pending
    await v.rerender({workspace:WS_A,mandate:M2})
    await submit(v.container,DS2,VER2)                               // call 1: context A/M2, pending
    expect(calls.map(c=>c.url)).toEqual([urlFor(WS_A,M1),urlFor(WS_A,M2,DS2,VER2)])
    await respond(1,json(200,body({dataset:DS2,version:VER2,label:'new'})))
    expect(text(v.container)).toContain('attr-new')
    await respond(0,json(200,body({label:'old'})))                  // late, stale
    expect(text(v.container)).toContain('attr-new')
    expect(text(v.container)).not.toContain('attr-old')
    await respond(0,json(503,{}))                                    // late stale failure must not surface either
    expect(v.container.querySelector('[role=alert]')).toBeNull()
    expect(shapes(v.container)).toBe(1)
  })

  it('S7b race: the older response arriving BEFORE the newer one is also ignored',async()=>{
    honorAbort=false
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await v.rerender({workspace:WS_B,mandate:M1})
    await submit(v.container,DS2,VER2)
    await respond(0,json(200,body({label:'old'})))
    expect(text(v.container)).not.toContain('attr-old')
    expect(shapes(v.container)).toBe(0)
    expect(text(v.container)).toContain('Memeriksa otorisasi')      // still waiting for the active request only
    await respond(1,json(200,body({workspace:WS_B,dataset:DS2,version:VER2,label:'new'})))
    expect(text(v.container)).toContain('attr-new')
    expect(text(v.container)).not.toContain('attr-old')
  })

  it('S8 aborts the in-flight request when the context changes and when the component unmounts',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    expect(call(0).signal.aborted).toBe(false)
    await v.rerender({workspace:WS_B,mandate:M1})
    expect(call(0).signal.aborted).toBe(true)
    await submit(v.container,DS2,VER2)
    expect(call(1).signal.aborted).toBe(false)
    await v.unmount()
    expect(call(1).signal.aborted).toBe(true)
    expect(v.container.innerHTML).toBe('')
  })

  it.each([
    ['workspace',{workspace:WS_B}],['dataset',{dataset:DS2}],['version',{version:VER2}],
  ] as const)('S9 rejects a response whose %s identity does not match the request, and draws nothing',async(_k,wrong)=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await respond(0,json(200,body({label:'wrong',...wrong})))
    expect(v.container.querySelector('[role=alert]')?.textContent).toContain('Respons API tidak cocok')
    expect(shapes(v.container)).toBe(0)
    expect(text(v.container)).not.toContain('attr-wrong')
    expect(text(v.container)).not.toContain('release-wrong')
  })

  it('S9b rejects a malformed or contract-violating 200 (unverified integrity, extra fields) without drawing it',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await respond(0,json(200,{...body({label:'bad'}),integrity:{...body().integrity,verified:false}}))
    expect(v.container.querySelector('[role=alert]')).not.toBeNull()
    expect(v.container.querySelector('[role=alert]')?.textContent).toContain('Respons geometri tidak valid atau tidak sesuai kontrak.')
    expect(v.container.querySelector('[role=alert]')?.textContent).not.toMatch(/ZodError|expected|received|invalid_type/)
    expect(shapes(v.container)).toBe(0)
    await click(v.container,'Coba lagi')
    await respond(1,json(200,{...body({label:'extra'}),leak:LEAK}))
    expect(shapes(v.container)).toBe(0)
    expect(text(v.container)).not.toContain(LEAK)
  })

  it('S10 an inactive (aborted or unmounted) request can never update the UI, whether it succeeds or fails',async()=>{
    honorAbort=false
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await v.rerender({workspace:WS_A,mandate:M2})
    await respond(0,json(200,body({label:'late-ok'})))
    expect(text(v.container)).not.toContain('late-ok')
    await submit(v.container,DS2,VER2)                               // call 1
    await v.unmount()
    const html=v.container.innerHTML
    await respond(1,json(200,body({dataset:DS2,version:VER2,label:'after-unmount'})))
    await act(async()=>{call(1).reject(new Error('late failure'))})
    await settle()
    expect(v.container.innerHTML).toBe(html)                         // still empty; afterEach asserts no React warnings
  })

  it('editing dataset/version after a load does not re-fire the previous request; submit uses the new identity',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container)
    await respond(0,json(200,body({label:'loaded'})))
    expect(text(v.container)).toContain('attr-loaded')
    await typeInto(v.container,'ID dataset',DS2)
    await typeInto(v.container,'ID versi',VER2)
    await settle()
    expect(calls).toHaveLength(1)
    expect(text(v.container)).toContain('attr-loaded')
    expect(shapes(v.container)).toBe(1)
    await click(v.container,'Tampilkan geometri')
    expect(calls).toHaveLength(2)
    expect(call(1).url).toBe(urlFor(WS_A,M1,DS2,VER2))
    await respond(1,json(200,body({dataset:DS2,version:VER2,label:'new-selection'})))
    expect(text(v.container)).toContain('attr-new-selection')
    expect(text(v.container)).not.toContain('attr-loaded')
  })

  it('malformed UUID input is refused locally without any request',async()=>{
    const v=await mount({workspace:WS_A,mandate:M1})
    await submit(v.container,'not-a-uuid',VER)
    expect(calls).toHaveLength(0)
    expect(v.container.querySelector('[role=alert]')?.textContent).toContain('format UUID')
  })
})
