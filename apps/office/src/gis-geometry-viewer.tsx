import {gisGeometryResponse} from '../../../packages/contracts/src/gis-geometry'
import {useEffect,useMemo,useState} from 'react'
import type {FormEvent} from 'react'

type Position=[number,number]
export type Geometry={type:string;coordinates?:unknown;geometries?:Geometry[]}
type Feature={type:'Feature';geometry:Geometry|null;properties?:unknown}
type ViewResponse=ReturnType<typeof gisGeometryResponse.parse>

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const readError=(status:number)=>status===401?'Sesi berakhir. Masuk kembali untuk membaca geometri.'
  :status===403?'Mandat tidak diizinkan membaca geometri ini.'
  :status===404?'Dataset atau versi tidak tersedia pada workspace dan mandat aktif.'
  :status===413?'Geometri melampaui batas respons.'
  :'Geometri belum dapat dimuat. Coba lagi.'

function positions(value:unknown,out:Position[]=[]):Position[] {
  if(Array.isArray(value)) {
    if(value.length>=2&&typeof value[0]==='number'&&typeof value[1]==='number'
      &&Number.isFinite(value[0])&&Number.isFinite(value[1])) out.push([value[0],value[1]])
    else for(const item of value)positions(item,out)
  }
  return out
}
function allGeometryPositions(geometry:Geometry):Position[] {
  if(geometry.type==='GeometryCollection')return (geometry.geometries??[]).flatMap(allGeometryPositions)
  return positions(geometry.coordinates)
}
export function geometryPath(geometry:Geometry,project:(p:Position)=>string):string[] {
  const paths:string[]=[]
  const line=(coords:unknown,close=false)=>{
    const pts=positions(coords)
    if(pts.length)paths.push(pts.map((p,i)=>(i?'L':'M')+project(p)).join(' ')+(close?' Z':''))
  }
  switch(geometry.type) {
    case 'Point': positions(geometry.coordinates).forEach(p=>paths.push('POINT:'+project(p)));break
    case 'MultiPoint': positions(geometry.coordinates).forEach(p=>paths.push('POINT:'+project(p)));break
    case 'LineString': line(geometry.coordinates);break
    case 'MultiLineString': if(Array.isArray(geometry.coordinates))geometry.coordinates.forEach(item=>line(item));break
    case 'Polygon': if(Array.isArray(geometry.coordinates))geometry.coordinates.forEach(item=>line(item,true));break
    case 'MultiPolygon': if(Array.isArray(geometry.coordinates))geometry.coordinates.forEach(poly=>Array.isArray(poly)&&poly.forEach(item=>line(item,true)));break
    case 'GeometryCollection': geometry.geometries?.forEach(item=>paths.push(...geometryPath(item,project)));break
  }
  return paths
}

function GeometryPreview({features}:{features:Feature[]}) {
  const points=useMemo(()=>features.flatMap(feature=>feature.geometry?allGeometryPositions(feature.geometry):[]),[features])
  const bounds=useMemo(()=>{
    if(!points.length)return {west:0,east:1,south:0,north:1}
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
    const west=Math.min(...xs),east=Math.max(...xs),south=Math.min(...ys),north=Math.max(...ys)
    const dx=east-west||0.001,dy=north-south||0.001
    return {west:west-dx*.06,east:east+dx*.06,south:south-dy*.06,north:north+dy*.06}
  },[points])
  const project=(p:Position)=>`${(8+(p[0]-bounds.west)/(bounds.east-bounds.west)*84).toFixed(2)} ${(92-(p[1]-bounds.south)/(bounds.north-bounds.south)*84).toFixed(2)}`
  const shapes=features.flatMap((feature,index)=>feature.geometry?geometryPath(feature.geometry,project).map((d,j)=>({d,key:index+'-'+j})):[])
  if(!shapes.length)return <p className="gis-geometry-empty">Respons valid, tetapi tidak ada geometri yang dapat divisualisasikan.</p>
  return <div className="gis-geometry-canvas" role="img" aria-label={`Pratinjau ${features.length} fitur GeoJSON`}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
      <path className="gis-geometry-grid" d="M8 8H92V92H8Z M8 50H92 M50 8V92"/>
      {shapes.map(({d,key})=>d.startsWith('POINT:')?<circle key={key} cx={d.slice(6).split(' ')[0]} cy={d.slice(6).split(' ')[1]} r="1.65" className="gis-geometry-point"/>:
        <path key={key} d={d} className="gis-geometry-shape"/> )}
    </svg>
  </div>
}

function GisGeometryViewerContent({workspace,mandate,initialDatasetId,initialVersionId,registrySelection=false}:{
  workspace:string;mandate:string;initialDatasetId?:string;initialVersionId?:string;registrySelection?:boolean
}) {
  const [dataset,setDataset]=useState(initialDatasetId??'')
  const [version,setVersion]=useState(initialVersionId??'')
  const geometryUrl=(datasetId:string,versionId:string)=>
    `/api/v1/workspaces/${encodeURIComponent(workspace)}/gis/${encodeURIComponent(mandate)}/datasets/${encodeURIComponent(datasetId)}/versions/${encodeURIComponent(versionId)}/geometry`
  const [request,setRequest]=useState<{url:string;dataset:string;version:string}|undefined>(()=>
    initialDatasetId&&initialVersionId?{url:geometryUrl(initialDatasetId,initialVersionId),dataset:initialDatasetId,version:initialVersionId}:undefined
  )
  const [result,setResult]=useState<ViewResponse>()
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')
  const [attempt,setAttempt]=useState(0)
  useEffect(()=>{
    if(!request)return
    const controller=new AbortController()
    let active=true
    setLoading(true);setError('');setResult(undefined)
    void (async()=>{
      try {
        const response=await fetch(request.url,{method:'GET',credentials:'same-origin',cache:'no-store',signal:controller.signal,
          headers:{Accept:'application/json'}})
        if(!response.ok)throw Object.assign(new Error(readError(response.status)),{status:response.status})
        const parsed=gisGeometryResponse.parse(await response.json())
        if(parsed.workspaceId!==workspace||parsed.datasetId!==request.dataset||parsed.versionId!==request.version)
          throw new Error('Respons API tidak cocok dengan workspace, dataset, atau versi yang dipilih.')
        if(active)setResult(parsed)
      } catch(e) {
        if(active&&!controller.signal.aborted) {
          const status=e&&typeof e==='object'&&'status' in e&&typeof e.status==='number'?e.status:undefined
          const identityMismatch=e instanceof Error&&e.message==='Respons API tidak cocok dengan workspace, dataset, atau versi yang dipilih.'
          setError(status?readError(status):identityMismatch
            ?'Respons API tidak cocok dengan workspace, dataset, atau versi yang dipilih.'
            :'Respons geometri tidak valid atau tidak sesuai kontrak.')
        }
      } finally {if(active)setLoading(false)}
    })()
    return ()=>{active=false;controller.abort()}
  },[request,attempt,workspace,mandate])
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(!uuid.test(dataset)||!uuid.test(version)){setError('Masukkan ID dataset dan versi dalam format UUID.');setResult(undefined);return}
    const url=geometryUrl(dataset,version)
    setRequest({url,dataset,version});setAttempt(n=>n+1)
  }
  const features=(result?.payload.features??[]) as Feature[]
  return <section className="gis-geometry-viewer" aria-labelledby="gis-geometry-title">
    <div className="gis-geometry-heading"><div><p className="desk-label">GIS Registry V3</p><h3 id="gis-geometry-title">Geometri terdaftar</h3>
      <p>Memuat GeoJSON melalui mandat aktif. ID dataset dan versi harus berasal dari register yang berwenang.</p></div></div>
    {registrySelection
      ? <div className="gis-geometry-form">
          <p>Dataset dan versi dipilih melalui Registry. Pembacaan memeriksa izin mandat aktif.</p>
          <button type="button" onClick={()=>{if(initialDatasetId&&initialVersionId){setDataset(initialDatasetId);setVersion(initialVersionId);setRequest({url:geometryUrl(initialDatasetId,initialVersionId),dataset:initialDatasetId,version:initialVersionId});setAttempt(n=>n+1)}}} disabled={loading||!initialDatasetId||!initialVersionId}>Muat ulang geometri</button>
        </div>
      : <form className="gis-geometry-form" onSubmit={submit}>
          <label>ID dataset<input value={dataset} onChange={e=>setDataset(e.target.value.trim())} autoComplete="off" spellCheck={false} placeholder="UUID dataset" required/></label>
          <label>ID versi<input value={version} onChange={e=>setVersion(e.target.value.trim())} autoComplete="off" spellCheck={false} placeholder="UUID versi" required/></label>
          <button type="submit" disabled={loading||!workspace||!mandate}>Tampilkan geometri</button>
        </form>}
    {loading&&<p className="gis-geometry-state" role="status">Memeriksa otorisasi dan memuat geometri…</p>}
    {error&&<div className="gis-geometry-state is-error" role="alert"><p>{error}</p><button type="button" onClick={()=>{setAttempt(n=>n+1)}} disabled={!request}>Coba lagi</button></div>}
    {result&&<div className="gis-geometry-result">
      <div className="gis-geometry-meta"><strong>{result.provenance.sourceRelease}</strong><span>{result.integrity.featureCount} fitur · {result.integrity.vertexCount} vertex</span>
        <span>{result.crs} · {result.format}</span><span>Checksum terverifikasi · {result.integrity.sha256.slice(0,12)}…</span></div>
      <GeometryPreview features={features}/>
      <p className="gis-geometry-attribution">{result.provenance.attribution}</p>
    </div>}
    {!loading&&!error&&!result&&<p className="gis-geometry-state">Belum ada dataset dipilih. Tidak ada data contoh yang ditampilkan.</p>}
  </section>
}

// State is scoped to one workspace + mandate. Remounting on a context change discards result/error/request
// synchronously in the same render (no stale first paint) and runs the fetch cleanup that aborts the old request.
export default function GisGeometryViewer(props:{
  workspace:string;mandate:string;initialDatasetId?:string;initialVersionId?:string;registrySelection?:boolean
}) {
  return <GisGeometryViewerContent key={`${props.workspace}\u0000${props.mandate}\u0000${props.initialDatasetId??''}\u0000${props.initialVersionId??''}`} {...props}/>
}
