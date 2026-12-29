// Controlled synthetic geometry API for browser acceptance tests.
// Requests to the registered-geometry endpoint are HELD in Node until the test fulfils them, so ordering, races and
// aborts are deterministic. Everything else under /api/v1 is forwarded to the in-process Worker harness (real Access
// verification with a local JWKS). No network, no staging, no production, no official data.
import type {Page,Route,Request} from '@playwright/test'

export const WS_A='ui-visual',WS_B='ui-empty'
export const DS='dddddddd-dddd-4ddd-8ddd-000000000101',VER='dddddddd-dddd-4ddd-8ddd-000000000201'
export const DS2='dddddddd-dddd-4ddd-8ddd-000000000102',VER2='dddddddd-dddd-4ddd-8ddd-000000000202'
export const LEAK='SECRET-PAYLOAD-MARKER-LON-106.123456'

export const geometryUrl=(ws:string,mandate:string,ds=DS,ver=VER)=>
  `/api/v1/workspaces/${ws}/gis/${mandate}/datasets/${ds}/versions/${ver}/geometry`
const geometryPath=/^\/api\/v1\/workspaces\/[^/]+\/gis\/[^/]+\/datasets\/[^/]+\/versions\/[^/]+\/geometry$/

const ring=(w:number,s:number,e:number,n:number)=>[[[w,s],[e,s],[e,n],[w,n],[w,s]]]
type Opts={workspace?:string;dataset?:string;version?:string;label?:string;features?:unknown[]}
/** Valid contract response. Default: south-west square, north-east square, one point (3 features, 11 vertices). */
export function geometryBody(o:Opts={}) {
  const label=o.label??'x'
  const features=o.features??[
    {type:'Feature',id:'sw',properties:{},geometry:{type:'Polygon',coordinates:ring(106.80,-6.20,106.85,-6.16)}},
    {type:'Feature',id:'ne',properties:{},geometry:{type:'Polygon',coordinates:ring(106.90,-6.12,106.95,-6.08)}},
    {type:'Feature',id:'pt',properties:{},geometry:{type:'Point',coordinates:[106.875,-6.14]}},
  ]
  return {
    workspaceId:o.workspace??WS_A,datasetId:o.dataset??DS,versionId:o.version??VER,format:'GeoJSON',crs:'EPSG:4326',
    payload:{type:'FeatureCollection',features},
    integrity:{verified:true,sha256:'ab'.repeat(32),canonicalBytes:600,featureCount:features.length,vertexCount:11,validatorVersion:'synthetic-v1'},
    provenance:{sourceRelease:`release-${label}`,producer:'Synthetic',steward:'Synthetic',sourcePortal:'Synthetic',
      sourceArtifactUrl:'https://example.invalid/a.geojson',licenseIdentifier:'SYNTHETIC',licenseUrl:'https://example.invalid/l',
      reuseStatus:'permission_granted',attribution:`attr-${label}`},
  }
}

export type Held={url:string;path:string;request:Request;route:Route;done:boolean;aborted:boolean}
export class GeometryApi {
  readonly held:Held[]=[]
  readonly aborted:string[]=[]       // request URLs the browser itself cancelled (net::ERR_ABORTED)
  constructor(private page:Page,private forward?:(route:Route)=>Promise<void>) {}
  async install() {
    this.page.on('requestfailed',r=>{
      if(!geometryPath.test(new URL(r.url()).pathname)||!/ERR_ABORTED/.test(r.failure()?.errorText??''))return
      this.aborted.push(new URL(r.url()).pathname)
      const h=this.held.find(x=>x.request===r);if(h)h.aborted=true
    })
    await this.page.route('**/api/v1/**',async route=>{
      const url=new URL(route.request().url())
      if(geometryPath.test(url.pathname)){this.held.push({url:route.request().url(),path:url.pathname+url.search,request:route.request(),route,done:false,aborted:false});return}
      if(this.forward)return this.forward(route)
      await route.fulfill({status:404,body:'unexpected request in browser acceptance test'})
    })
  }
  /** Resolves once at least `n` geometry requests have reached the network layer. */
  async waitFor(n:number) {
    const deadline=Date.now()+10_000
    while(this.held.length<n){if(Date.now()>deadline)throw new Error(`expected ${n} geometry requests, saw ${this.held.length}`);await new Promise(r=>setTimeout(r,25))}
  }
  at(i:number){const h=this.held[i];if(!h)throw new Error(`no geometry request #${i}`);return h}
  /**
   * Sends a response. Playwright does not throw when the browser already cancelled the request, so the return value is
   * Chromium's own verdict: false = it reported net::ERR_ABORTED for this request (the page can never receive the answer).
   */
  async respond(i:number,status:number,body:unknown) {
    const h=this.at(i)
    await h.route.fulfill({status,contentType:'application/json',headers:{'Cache-Control':'no-store'},body:JSON.stringify(body)}).catch(()=>undefined)
    h.done=true
    return !h.aborted
  }
}

/** Mirrors every fetch() in the page and (optionally) simulates a transport that ignores AbortSignal. */
export const fetchProbeScript=`(()=>{
  const original=window.fetch.bind(window)
  window.__fetchLog=[]
  window.__ignoreAbort=false
  window.fetch=(input,init)=>{
    const url=typeof input==='string'?input:input.url
    window.__fetchLog.push({url,signal:init&&init.signal||null})
    if(window.__ignoreAbort&&init&&init.signal)init={...init,signal:undefined}
    return original(input,init)
  }
})()`
