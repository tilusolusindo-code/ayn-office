// @vitest-environment jsdom
// Regression (found by the Chromium acceptance suite, Paket B.3): GisPanel gave GisGeometryViewer and GisEvents the same
// `key` as siblings. React then no longer reliably unmounts the previous mandate's viewer, so after switching mandate the
// OLD map stayed on screen next to the new one. The browser suite is not part of CI, so this is the CI-level guard.
import {act,createElement} from 'react'
import {createRoot} from 'react-dom/client'
import type {Root} from 'react-dom/client'
import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import type {MockInstance} from 'vitest'
import GisPanel from '../../apps/office/src/gis-panel'
import type {AccessMandate} from '../../apps/office/src/access-labels'
import {DS,VER,geometryBody} from '../e2e/support/gis-geometry-api'

;(globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=true

const mandate=(id:string,workspaceId:string):AccessMandate=>({id,workspaceId,workspaceName:'Ruang '+workspaceId,eventId:null,eventName:null,
  divisionId:null,divisionName:null,role:'assistant',expiresAt:'2030-01-01T00:00:00.000Z'})

let geometry:{url:string;resolve:(r:Response)=>void}[]=[]
let errorSpy:MockInstance<typeof console.error>
let root:Root|undefined
let container:HTMLElement|undefined

beforeEach(()=>{
  geometry=[]
  // Geometry requests are held and released by the test; every other panel request stays pending (and honours abort).
  vi.stubGlobal('fetch',(input:string,init:RequestInit)=>new Promise<Response>((resolve,reject)=>{
    if(/\/geometry$/.test(String(input)))geometry.push({url:String(input),resolve})
    ;(init.signal as AbortSignal|undefined)?.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true})
  }))
  errorSpy=vi.spyOn(console,'error').mockImplementation(()=>{})
})
afterEach(async()=>{
  const logged=errorSpy.mock.calls.map(c=>String(c[0]))
  await act(async()=>{root?.unmount()});container?.remove();root=undefined;container=undefined
  vi.unstubAllGlobals();errorSpy.mockRestore()
  expect(logged.filter(m=>/same key|unique "key"/i.test(m))).toEqual([])   // duplicate sibling keys must never be logged
})

async function type(label:string,value:string) {
  const input=[...container!.querySelectorAll('label')].find(l=>l.textContent?.startsWith(label))?.querySelector('input')
  if(!input)throw new Error('missing field '+label)
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!
  await act(async()=>{set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}))})
}
const viewers=()=>[...container!.querySelectorAll('section.gis-geometry-viewer')]

describe('GisPanel mandate switching',()=>{
  it('unmounts the previous mandate viewer completely: one viewer, no old map, no old request surviving',async()=>{
    container=document.createElement('div');document.body.append(container)
    root=createRoot(container)
    const mandates=[mandate('mandate-a','workspace-a'),mandate('mandate-b','workspace-b')]
    await act(async()=>{root!.render(createElement(GisPanel,{mandates}))})
    expect(viewers()).toHaveLength(1)

    await type('ID dataset',DS);await type('ID versi',VER)
    await act(async()=>{[...container!.querySelectorAll('button')].find(b=>b.textContent==='Tampilkan geometri')!.click()})
    expect(geometry).toHaveLength(1)
    expect(geometry[0]!.url).toContain('/workspaces/workspace-a/gis/mandate-a/')
    await act(async()=>{geometry[0]!.resolve(new Response(JSON.stringify(geometryBody({workspace:'workspace-a',label:'mandateA'})),{status:200}))})
    await act(async()=>{await new Promise(r=>setTimeout(r,0))})
    expect(container.textContent).toContain('release-mandateA')

    const select=container.querySelector('select')!
    const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value')!.set!
    await act(async()=>{set.call(select,'mandate-b');select.dispatchEvent(new Event('change',{bubbles:true}))})

    expect(viewers()).toHaveLength(1)                                   // the old viewer is really gone
    expect(container.textContent).not.toContain('release-mandateA')
    expect(container.textContent).toContain('Belum ada dataset dipilih')
    expect(geometry).toHaveLength(1)                                    // nothing re-requested for either mandate
  })
})
