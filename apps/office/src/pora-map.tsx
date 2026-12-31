/// <reference types="vite/client" />
import { poraLocations, poraRegions, poraStatus } from '@ayn/contracts'
import type { PoraLocationId, PoraStatus } from '@ayn/contracts'
import type { GeoJSONSource, GeoJSONSourceSpecification, Map } from 'maplibre-gl'
type Polygon = { type: 'Polygon'; coordinates: number[][][] }
type MultiPolygon = { type: 'MultiPolygon'; coordinates: number[][][][] }
type Feature<G, P> = { type: 'Feature'; geometry: G | null; properties: P | null; id?: string | number; bbox?: number[] }
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url'
import { useEffect, useMemo, useRef, useState } from 'react'
import { NativeSheet, NativeState } from './native-ui'
import { OfficeIcon } from './office-icon'
import { SchematicMap } from './premium-map-schematic'
import type { Region } from './premium-map-schematic'
import type { ReactNode } from 'react'
import './gis-polish.css'
import { pointInGeometry } from './gis-area'
import { outerBoundary } from './gis-dapil-outline'
import { MODES, PARTS, areaColor, areaScore, dapilOf } from './gis-readiness'
import type { Mode } from './gis-readiness'

type Event = { id: string; name: string; sourceLabel?:string; locationId?: PoraLocationId | null; status?: PoraStatus }
const statusLabels = { planned: 'Direncanakan', active: 'Berjalan', completed: 'Selesai', cancelled: 'Dibatalkan' } satisfies Record<PoraStatus, string>
type SourceData = Exclude<GeoJSONSourceSpecification['data'], string>

function geometryBounds(geometry: unknown): [[number, number], [number, number]] | null {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity
  const visit = (value: unknown) => {
    if (!Array.isArray(value)) return
    if (value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number'
      && Number.isFinite(value[0]) && Number.isFinite(value[1])) {
      const [longitude, latitude] = value as [number, number]
      if (longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) return
      west = Math.min(west, longitude); south = Math.min(south, latitude)
      east = Math.max(east, longitude); north = Math.max(north, latitude)
      return
    }
    value.forEach(visit)
  }
  if (geometry && typeof geometry === 'object' && 'coordinates' in geometry) visit((geometry as { coordinates?: unknown }).coordinates)
  if (![west, south, east, north].every(Number.isFinite)) return null
  if (west === east) { west -= 0.001; east += 0.001 }
  if (south === north) { south -= 0.001; north += 0.001 }
  return [[west, south], [east, north]]
}

type JakartaRtProperties={fid?:number;wilayah?:string;kecamatan?:string;kelurahan?:string;no_rt?:string;no_rw?:string;id_rt_ar?:string;id_rw_ar?:string;id_kel_ar?:string;id_kec_ar?:string;id_kab_ar?:string}
type JakartaRtCollection={type:'FeatureCollection';features:Feature<Polygon|MultiPolygon,JakartaRtProperties>[]}
const jakartaRtQuery='https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_RT/FeatureServer/0/query'

type JakartaKelurahanProperties={wadmkd?:string;wadmkc?:string;wadmkk?:string;kdepum?:string;kdcpum?:string;kdpkab?:string}
type JakartaKelurahanCollection={type:'FeatureCollection';features:Feature<Polygon|MultiPolygon,JakartaKelurahanProperties>[]}
const jakartaKelurahanQuery='https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/85/query'

type JakartaKecamatanProperties={wadmkc?:string;wadmkk?:string;kdcpum?:string;kdpkab?:string}
type JakartaKecamatanCollection={type:'FeatureCollection';features:Feature<Polygon|MultiPolygon,JakartaKecamatanProperties>[]}
const jakartaKecamatanQuery='https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kecamatan_Jakarta/FeatureServer/0/query'
async function fetchJakartaPolygonLayer<T extends JakartaKecamatanProperties|JakartaKelurahanProperties>(
  query:string,
  outFields:string,
  expected:number,
  orderByFields:string,
  signal:AbortSignal,
  layerLabel:string,
):Promise<JakartaKecamatanCollection|JakartaKelurahanCollection> {
  const pageSize=2000
  const features:Feature<Polygon|MultiPolygon,T>[]=[]
  for(let offset=0;offset<expected;offset+=pageSize){
    const params=new URLSearchParams({where:'1=1',outFields,returnGeometry:'true',outSR:'4326',geometryPrecision:'5',f:'geojson',resultOffset:String(offset),resultRecordCount:String(Math.min(pageSize,expected-offset)),orderByFields})
    const response=await fetch(query+'?'+params,{signal,headers:{Accept:'application/geo+json, application/json'},cache:'no-store'})
    if(!response.ok)throw new Error('Batas '+layerLabel+' Jakarta gagal dimuat (HTTP '+response.status+')')
    const payload=await response.json() as {type?:string;features?:Feature<Polygon|MultiPolygon,T>[];error?:{message?:string}}
    if(payload.error)throw new Error(payload.error.message??'Layanan batas '+layerLabel+' menolak permintaan')
    if(payload.type!=='FeatureCollection'||!Array.isArray(payload.features)||!payload.features.length)throw new Error('Halaman '+layerLabel+' kosong pada offset '+offset)
    if(payload.features.length>pageSize)throw new Error('Layanan '+layerLabel+' melampaui batas halaman; layer ditolak')
    features.push(...payload.features)
  }
  if(features.length!==expected)throw new Error('Data '+layerLabel+' belum lengkap: '+features.length+' dari '+expected+' fitur')
  return {type:'FeatureCollection',features} as JakartaKecamatanCollection|JakartaKelurahanCollection
}
async function fetchJakartaKecamatan(signal:AbortSignal):Promise<JakartaKecamatanCollection>{
  const countResponse=await fetch(jakartaKecamatanQuery+'?'+new URLSearchParams({where:'1=1',returnCountOnly:'true',f:'json'}),{signal,headers:{Accept:'application/json'},cache:'no-store'})
  if(!countResponse.ok)throw new Error('Hitung fitur kecamatan gagal (HTTP '+countResponse.status+')')
  const countPayload=await countResponse.json() as {count?:number;error?:{message?:string}}
  if(countPayload.error)throw new Error(countPayload.error.message??'Hitung fitur kecamatan ditolak')
  const expected=countPayload.count??0
  if(!expected)throw new Error('Sumber tidak mengembalikan jumlah kecamatan')
  const payload=await fetchJakartaPolygonLayer<JakartaKecamatanProperties>(jakartaKecamatanQuery,'wadmkc,wadmkk,kdcpum,kdpkab',expected,'fid ASC',signal,'kecamatan') as JakartaKecamatanCollection
  if(payload.features.some(feature=>!feature.properties?.wadmkc||!feature.properties?.kdcpum||!feature.properties?.kdpkab||!feature.geometry||!['Polygon','MultiPolygon'].includes(feature.geometry.type)))throw new Error('Ada fitur kecamatan tanpa kode wilayah, nama, atau geometri poligon')
  const keys=payload.features.map(feature=>String(feature.properties?.kdpkab)+'/'+String(feature.properties?.kdcpum))
  if(new Set(keys).size!==expected)throw new Error('Kode kecamatan kosong atau duplikat; layer ditolak.')
  return payload
}
async function fetchJakartaKelurahan(signal:AbortSignal):Promise<JakartaKelurahanCollection>{
  const countResponse=await fetch(jakartaKelurahanQuery+'?'+new URLSearchParams({where:'1=1',returnCountOnly:'true',f:'json'}),{signal,headers:{Accept:'application/json'},cache:'no-store'})
  if(!countResponse.ok)throw new Error('Hitung fitur kelurahan gagal (HTTP '+countResponse.status+')')
  const countPayload=await countResponse.json() as {count?:number;error?:{message?:string}}
  if(countPayload.error)throw new Error(countPayload.error.message??'Hitung fitur kelurahan ditolak')
  const expected=countPayload.count??0
  if(!expected)throw new Error('Sumber tidak mengembalikan jumlah kelurahan')
  const payload=await fetchJakartaPolygonLayer<JakartaKelurahanProperties>(jakartaKelurahanQuery,'wadmkd,wadmkc,wadmkk,kdepum,kdcpum,kdpkab',expected,'fid ASC',signal,'kelurahan') as JakartaKelurahanCollection
  if(payload.features.some(feature=>!feature.properties?.wadmkd||!feature.properties?.kdepum||!feature.properties?.kdcpum||!feature.properties?.kdpkab||!feature.geometry||!['Polygon','MultiPolygon'].includes(feature.geometry.type)))throw new Error('Ada fitur kelurahan tanpa kode wilayah, nama, atau geometri poligon')
  const keys=payload.features.map(feature=>String(feature.properties?.kdepum))
  if(new Set(keys).size!==expected)throw new Error('Kode kelurahan kosong atau duplikat; layer ditolak.')
  return payload
}
async function fetchJakartaRt(signal:AbortSignal,onProgress:(done:number,total:number)=>void):Promise<JakartaRtCollection>{
  const idsUrl=jakartaRtQuery+'?'+new URLSearchParams({where:'1=1',returnIdsOnly:'true',returnGeometry:'false',f:'json'})
  const idsResponse=await fetch(idsUrl,{signal,headers:{Accept:'application/json'},cache:'no-store'})
  if(!idsResponse.ok)throw new Error('Indeks geometri RT Jakarta gagal dimuat (HTTP '+idsResponse.status+')')
  const idsPayload=await idsResponse.json() as {objectIds?:number[];error?:{message?:string}}
  if(idsPayload.error)throw new Error(idsPayload.error.message??'Indeks RT ditolak sumber')
  const ids=[...(idsPayload.objectIds??[])].sort((a,b)=>a-b)
  if(!ids.length)throw new Error('Sumber RT tidak mengembalikan fitur')
  if(new Set(ids).size!==ids.length)throw new Error('Indeks RT berisi object ID duplikat; pemuatan dibatalkan.')
  if(ids.length>50000)throw new Error('Layer RT berisi '+ids.length.toLocaleString('id-ID')+' fitur; melebihi batas aman pratinjau browser. Perlu tile/vector service atau cache server sebelum ditampilkan.')
  const chunks:number[][]=[]
  for(let i=0;i<ids.length;i+=200)chunks.push(ids.slice(i,i+200))
  const features:JakartaRtCollection['features']=[]
  let cursor=0,done=0
  const worker=async()=>{
    while(cursor<chunks.length){
      const index=cursor++
      const params=new URLSearchParams({objectIds:chunks[index]!.join(','),outFields:'fid,wilayah,kecamatan,kelurahan,no_rt,no_rw,id_rt_ar,id_rw_ar,id_kel_ar,id_kec_ar,id_kab_ar',returnGeometry:'true',outSR:'4326',geometryPrecision:'5',f:'geojson'})
      const response=await fetch(jakartaRtQuery+'?'+params,{signal,headers:{Accept:'application/geo+json, application/json'},cache:'no-store'})
      if(!response.ok)throw new Error('Batch geometri RT gagal (HTTP '+response.status+')')
      const payload=await response.json() as JakartaRtCollection|{error?:{message?:string}}
      if('error' in payload&&payload.error)throw new Error(payload.error.message??'GeoJSON RT ditolak')
      if(!('features' in payload)||!Array.isArray(payload.features))throw new Error('Respons GeoJSON RT tidak valid')
      if(payload.features.length!==chunks[index]!.length)throw new Error('Batch '+(index+1)+' tidak lengkap: '+payload.features.length+' dari '+chunks[index]!.length+' fitur')
      features.push(...payload.features)
      done+=chunks[index]!.length
      onProgress(Math.min(done,ids.length),ids.length)
    }
  }
  await Promise.all(Array.from({length:Math.min(4,chunks.length)},worker))
  if(features.length!==ids.length)throw new Error('Geometri RT belum lengkap: '+features.length+' dari '+ids.length)
  const featureIds=features.map(feature=>feature.properties?.fid)
  const administrativeIds=features.map(feature=>feature.properties?.id_rt_ar)
  if(featureIds.some(id=>typeof id!=='number')||new Set(featureIds).size!==ids.length)throw new Error('Identitas fitur RT kosong atau duplikat; layer ditolak agar tidak menampilkan geometri ganda.')
  if(administrativeIds.some(id=>typeof id!=='string'||!id.trim())||new Set(administrativeIds).size!==ids.length)throw new Error('Kode administratif RT kosong atau duplikat; layer ditolak.')
  const invalid=features.find(feature=>!feature.geometry||!['Polygon','MultiPolygon'].includes(feature.geometry.type)||!feature.properties?.no_rt||!feature.properties?.no_rw||!feature.properties?.kelurahan||!feature.properties?.kecamatan)
  if(invalid)throw new Error('Ada poligon RT tanpa geometri atau atribut hierarki RT/RW/kelurahan/kecamatan; layer ditolak.')
  return {type:'FeatureCollection',features}
}

const regions = Object.entries(poraRegions) as [Region, (typeof poraRegions)[Region]][]
const venues = Object.entries(poraLocations) as [PoraLocationId, (typeof poraLocations)[PoraLocationId]][]
const jakartaBounds: [[number, number], [number, number]] = [[106.35, -6.42], [107.15, -5.20]]

export default function PoraMap({ events, mini = false, agenda = false, native = false, layerControls, linkedOnly=false, layerStatus, onRegionChange }: { events: Event[]; mini?: boolean; agenda?: boolean; native?: boolean; layerControls?:ReactNode; linkedOnly?:boolean; layerStatus?:ReactNode; onRegionChange?:(region:Region|'')=>void }) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map>(null)
  const [mode, setMode] = useState<'loading' | 'ready' | 'fallback'>('loading')
  const [region, setRegion] = useState<Region | ''>(() => mini && events[0]?.locationId ? poraLocations[events[0].locationId].region : '')
  const [showRegions, setShowRegions] = useState(() => !native)
  const [showVenues, setShowVenues] = useState(() => !native)
  const [showJakartaRt,setShowJakartaRt]=useState(false)
  const [showJakartaKelurahan,setShowJakartaKelurahan]=useState(false)
  const [showJakartaKecamatan,setShowJakartaKecamatan]=useState(false)
  const [kecamatanState,setKecamatanState]=useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [kecamatanError,setKecamatanError]=useState('')
  const [kecamatanCount,setKecamatanCount]=useState(0)
  const [selectedKecamatan,setSelectedKecamatan]=useState<JakartaKecamatanProperties>()
  const [kelurahanState,setKelurahanState]=useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [kelurahanError,setKelurahanError]=useState('')
  const [kelurahanCount,setKelurahanCount]=useState(0)
  const [selectedKelurahan,setSelectedKelurahan]=useState<JakartaKelurahanProperties>()
  const [rtState,setRtState]=useState<'idle'|'loading'|'ready'|'error'>('idle')
  const [rtProgress,setRtProgress]=useState({done:0,total:0})
  const [rtError,setRtError]=useState('')
  const [selectedRt,setSelectedRt]=useState<JakartaRtProperties>()
  const [selected,setSelected]=useState<PoraLocationId>()
  const [mapRevision,setMapRevision]=useState(0)
  const kecamatanRef=useRef<JakartaKecamatanCollection>(undefined)
  const kelurahanRef=useRef<JakartaKelurahanCollection>(undefined)
  const [drawer,setDrawer]=useState<'filters'|'locations'|'detail'>()
  const [full,setFull]=useState(false)
  const sectionRef=useRef<HTMLElement>(null)
  const [view,setView]=useState<Mode>('kesiapan')
  const [sample,setSample]=useState(false)
  const [query,setQuery]=useState('')
  const [dapil,setDapil]=useState(0)
  useEffect(()=>{
    const section=sectionRef.current
    if(!full||!section)return
    // The top layer escapes ancestors that would otherwise clip a fixed element, and keeps the same map instance.
    section.setAttribute('popover','manual');section.showPopover?.()
    const close=(event:KeyboardEvent)=>{if(event.key==='Escape')setFull(false)}
    window.addEventListener('keydown',close)
    return()=>{window.removeEventListener('keydown',close);section.removeAttribute('popover')}
  },[full])
  function toggleFull(){
    // Opening full screen shows the kecamatan preview, so the map is not an empty basemap.
    if(!full)setShowJakartaKecamatan(true)
    setFull(!full)
  }
  const [status, setStatus] = useState<PoraStatus | ''>('')
  const visibleEvents = useMemo(() => !agenda&&status ? events.filter((event) => event.status === status) : events, [events, status,agenda])
  const onlyLinked = mini || agenda || linkedOnly || Boolean(status)
  const visibleVenues = useMemo(() => venues.filter(([id, item]) => (!region || item.region === region) &&
    (!onlyLinked || visibleEvents.some((event) => event.locationId === id))), [onlyLinked, region, visibleEvents])

  useEffect(() => {
    if (!container.current) return
    let map: Map | undefined
    let failed = false
    let disposed = false
    const fail=()=>{failed=true;if(!disposed)setMode('fallback')}
    const timer=window.setTimeout(fail,15000)
    const theme=()=>getComputedStyle(document.documentElement)
    const color=(name:string)=>theme().getPropertyValue(name).trim()
    const empty: SourceData = { type: 'FeatureCollection', features: [] }
    void (async()=>{
    try {
      const [{Map:GlMap,NavigationControl,setWorkerUrl}]=await Promise.all([
        import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css'),
      ])
      if(disposed||failed||!container.current) return
      setWorkerUrl(workerUrl)
      map = new GlMap({
        // OSM refuses tile requests without a Referer; send the origin only, for tiles only (the site default is no-referrer).
        transformRequest: url => url.startsWith('https://tile.openstreetmap.org/') ? { url, referrerPolicy: 'strict-origin-when-cross-origin' } : { url },
        container: container.current, bounds: jakartaBounds, fitBoundsOptions: { padding: 20 },
        attributionControl: { compact: true }, scrollZoom:true,

        style: {
          version: 8,
          sources: {
            osm: { type: 'raster', tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors' },
            regions: { type: 'geojson', data: empty }, venues: { type: 'geojson', data: empty },
          },
          layers: [
            { id: 'background', type: 'background', paint: { 'background-color': color('--office-base') } },
            { id: 'osm-basemap', type: 'raster', source: 'osm', paint: { 'raster-opacity': 1 } },
          ],
        },
      })
      mapRef.current = map
      map.addControl(new NavigationControl({ showCompass: false }))
      map.once('load', () => { window.clearTimeout(timer); if(!failed) setMode('ready') })
      // Raster tile/network errors must not tear down the entire map; the basemap can still render partial tiles.
      map.on('webglcontextlost', fail)
    } catch {
      fail()
    }
    })()
    const colors=()=>{
      if (!map?.isStyleLoaded()) return
      map.setPaintProperty('background','background-color',color('--office-base'))
    }
    window.addEventListener('ayn-theme-change',colors)
    return () => {
      disposed=true
      window.clearTimeout(timer)
      window.removeEventListener('ayn-theme-change',colors)
      map?.remove()
      mapRef.current = null
    }
  }, [native])

  useEffect(() => {
    const map = mapRef.current
    if (mode !== 'ready' || !map) return
    const boundaryData: SourceData = {
      type: 'FeatureCollection',
      features: showRegions ? regions.filter(([id]) => !region || id === region).map(([id, item]) => {
        const [[west, south], [east, north]] = item.bounds
        return { type: 'Feature', properties: { id }, geometry: { type: 'Polygon',
          coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] } }
      }) : [],
    }
    const venueData: SourceData = {
      type: 'FeatureCollection',
      features: showVenues ? visibleVenues.map(([id, item]) => ({
        type: 'Feature', properties: { id }, geometry: { type: 'Point', coordinates: item.coordinates },
      })) : [],
    }
    map.getSource<GeoJSONSource>('regions')?.setData(boundaryData)
    map.getSource<GeoJSONSource>('venues')?.setData(venueData)
    map.fitBounds(jakartaBounds, { padding: 24, duration: 0 })
  }, [mode, region, showRegions, showVenues, visibleVenues])


  // Jakarta RT polygons are a lazy thematic layer on this same MapLibre instance.
  useEffect(()=>{
    const current=mapRef.current
    if(!current||mode!=='ready')return
    if(!showJakartaRt){
      if(current.getLayer('jakarta-rt-fill'))current.setLayoutProperty('jakarta-rt-fill','visibility','none')
      if(current.getLayer('jakarta-rt-line'))current.setLayoutProperty('jakarta-rt-line','visibility','none')
      return
    }
    if(current.getSource('jakarta-rt')) {
      if(current.getLayer('jakarta-rt-fill'))current.setLayoutProperty('jakarta-rt-fill','visibility','visible')
      if(current.getLayer('jakarta-rt-line'))current.setLayoutProperty('jakarta-rt-line','visibility','visible')
      return
    }
    let disposed=false
    const controller=new AbortController()
    setRtState('loading');setRtError('');setRtProgress({done:0,total:0})
    void fetchJakartaRt(controller.signal,(done,total)=>{if(!disposed)setRtProgress({done,total})})
      .then(collection=>{
        if(disposed||!mapRef.current)return
        current.addSource('jakarta-rt',{type:'geojson',data:collection})
        current.addLayer({id:'jakarta-rt-fill',type:'fill',source:'jakarta-rt',paint:{'fill-color':'#4c8a70','fill-opacity':0.13}})
        current.addLayer({id:'jakarta-rt-line',type:'line',source:'jakarta-rt',paint:{'line-color':'#39715a','line-opacity':0.65,'line-width':['interpolate',['linear'],['zoom'],9,0.12,13,0.55,16,1]}})
        current.on('click','jakarta-rt-fill',event=>{const hits=current.queryRenderedFeatures(event.point,{layers:['jakarta-rt-fill','jakarta-kelurahan-fill','jakarta-kecamatan-fill']});const priority=['jakarta-rt-fill','jakarta-kelurahan-fill','jakarta-kecamatan-fill'].find(id=>hits.some(hit=>hit.layer.id===id));if(priority!=='jakarta-rt-fill')return;const properties=event.features?.[0]?.properties as JakartaRtProperties|undefined;if(properties){setSelectedRt(properties);setSelectedKelurahan(undefined);setSelectedKecamatan(undefined);const bounds=geometryBounds(event.features?.[0]?.geometry);if(bounds)current.fitBounds(bounds,{padding:72,maxZoom:16,duration:350})}})
        current.on('mouseenter','jakarta-rt-fill',()=>{current.getCanvas().style.cursor='pointer'})
        current.on('mouseleave','jakarta-rt-fill',()=>{current.getCanvas().style.cursor=''})
        setRtState('ready')
      })
      .catch(reason=>{if(!disposed&&!controller.signal.aborted){setRtError(reason instanceof Error?reason.message:'Gagal memuat layer RT Jakarta');setRtState('error')}})
    return()=>{disposed=true;controller.abort()}
  },[mode,showJakartaRt])


  // Administrative kelurahan polygons share the same MapLibre instance and basemap.
  useEffect(()=>{
    const current=mapRef.current
    if(!current||mode!=='ready')return
    if(!showJakartaKelurahan){
      if(current.getLayer('jakarta-kelurahan-fill'))current.setLayoutProperty('jakarta-kelurahan-fill','visibility','none')
      if(current.getLayer('jakarta-kelurahan-line'))current.setLayoutProperty('jakarta-kelurahan-line','visibility','none')
      return
    }
    if(current.getSource('jakarta-kelurahan')){
      if(current.getLayer('jakarta-kelurahan-fill'))current.setLayoutProperty('jakarta-kelurahan-fill','visibility','visible')
      if(current.getLayer('jakarta-kelurahan-line'))current.setLayoutProperty('jakarta-kelurahan-line','visibility','visible')
      return
    }
    let disposed=false
    const controller=new AbortController()
    setKelurahanState('loading');setKelurahanError('')
    void fetchJakartaKelurahan(controller.signal).then(collection=>{
      if(disposed||!mapRef.current)return
      current.addSource('jakarta-kelurahan',{type:'geojson',data:collection})
      current.addLayer({id:'jakarta-kelurahan-fill',type:'fill',source:'jakarta-kelurahan',paint:{'fill-color':['match',['get','kdpkab'],'01','#2a9d8f','71','#e9a23b','72','#4f7cac','73','#8a6fb3','74','#5aa469','75','#d1665a','#7b8794'],'fill-opacity':0.3}})
      current.addLayer({id:'jakarta-kelurahan-line',type:'line',source:'jakarta-kelurahan',paint:{'line-color':'#33415c','line-opacity':0.9,'line-width':['interpolate',['linear'],['zoom'],8,0.7,12,1.2,15,1.8]}})
      current.on('click','jakarta-kelurahan-fill',event=>{const hits=current.queryRenderedFeatures(event.point,{layers:['jakarta-rt-fill','jakarta-kelurahan-fill','jakarta-kecamatan-fill']});const priority=['jakarta-rt-fill','jakarta-kelurahan-fill','jakarta-kecamatan-fill'].find(id=>hits.some(hit=>hit.layer.id===id));if(priority!=='jakarta-kelurahan-fill')return;const properties=event.features?.[0]?.properties as JakartaKelurahanProperties|undefined;if(properties){setSelectedKelurahan(properties);setSelectedRt(undefined);setSelectedKecamatan(undefined);const bounds=geometryBounds(event.features?.[0]?.geometry);if(bounds)current.fitBounds(bounds,{padding:72,maxZoom:14,duration:350})}})
      current.on('mouseenter','jakarta-kelurahan-fill',()=>{current.getCanvas().style.cursor='pointer'})
      current.on('mouseleave','jakarta-kelurahan-fill',()=>{current.getCanvas().style.cursor=''})
      kelurahanRef.current=collection
      for(const id of ['jakarta-dapil-casing','jakarta-dapil-line','jakarta-picked-line'])if(current.getLayer(id))current.moveLayer(id)
      setKelurahanCount(collection.features.length)
      setKelurahanState('ready')
    }).catch(reason=>{if(!disposed&&!controller.signal.aborted){setKelurahanError(reason instanceof Error?reason.message:'Gagal memuat batas kelurahan');setKelurahanState('error')}})
    return()=>{disposed=true;controller.abort()}
  },[mode,showJakartaKelurahan])


  // Kecamatan administrative boundaries are a separate layer on the same map.
  useEffect(()=>{
    const current=mapRef.current
    if(!current||mode!=='ready')return
    if(!showJakartaKecamatan){
      if(current.getLayer('jakarta-kecamatan-fill'))current.setLayoutProperty('jakarta-kecamatan-fill','visibility','none')
      if(current.getLayer('jakarta-kecamatan-line'))current.setLayoutProperty('jakarta-kecamatan-line','visibility','none')
      return
    }
    if(current.getSource('jakarta-kecamatan')){
      if(current.getLayer('jakarta-kecamatan-fill'))current.setLayoutProperty('jakarta-kecamatan-fill','visibility','visible')
      if(current.getLayer('jakarta-kecamatan-line'))current.setLayoutProperty('jakarta-kecamatan-line','visibility','visible')
      return
    }
    let disposed=false
    const controller=new AbortController()
    setKecamatanState('loading');setKecamatanError('')
    void fetchJakartaKecamatan(controller.signal).then(collection=>{
      if(disposed||!mapRef.current)return
      current.addSource('jakarta-kecamatan',{type:'geojson',data:collection})
      current.addLayer({id:'jakarta-kecamatan-fill',type:'fill',source:'jakarta-kecamatan',paint:{'fill-color':['match',['get','kdpkab'],'01','#2a9d8f','71','#e9a23b','72','#4f7cac','73','#8a6fb3','74','#5aa469','75','#d1665a','#7b8794'],'fill-opacity':0.4}})
      current.addLayer({id:'jakarta-kecamatan-line',type:'line',source:'jakarta-kecamatan',paint:{'line-color':'#334155','line-opacity':0.85,'line-width':['interpolate',['linear'],['zoom'],7,0.9,11,1.6,14,2.2]}})
      current.addSource('jakarta-dapil',{type:'geojson',data:{type:'FeatureCollection',features:[]}})
      current.addLayer({id:'jakarta-dapil-casing',type:'line',source:'jakarta-dapil',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#ffffff','line-opacity':0.9,'line-width':['interpolate',['linear'],['zoom'],8,6,13,9]}})
      current.addLayer({id:'jakarta-dapil-line',type:'line',source:'jakarta-dapil',layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':'#7f1d1d','line-width':['interpolate',['linear'],['zoom'],8,3,13,5]}})
      current.addSource('jakarta-picked',{type:'geojson',data:{type:'FeatureCollection',features:[]}})
      current.addLayer({id:'jakarta-picked-line',type:'line',source:'jakarta-picked',layout:{'line-join':'round'},paint:{'line-color':'#111827','line-width':['interpolate',['linear'],['zoom'],8,2.5,14,4]}})
      current.on('click','jakarta-kecamatan-fill',event=>{const hits=current.queryRenderedFeatures(event.point,{layers:['jakarta-rt-fill','jakarta-kelurahan-fill','jakarta-kecamatan-fill']});const priority=['jakarta-rt-fill','jakarta-kelurahan-fill','jakarta-kecamatan-fill'].find(id=>hits.some(hit=>hit.layer.id===id));if(priority!=='jakarta-kecamatan-fill')return;const properties=event.features?.[0]?.properties as JakartaKecamatanProperties|undefined;if(properties){setSelectedKecamatan(properties);setSelectedRt(undefined);setSelectedKelurahan(undefined);const bounds=geometryBounds(event.features?.[0]?.geometry);if(bounds)current.fitBounds(bounds,{padding:72,maxZoom:12,duration:350})}})
      current.on('mouseenter','jakarta-kecamatan-fill',()=>{current.getCanvas().style.cursor='pointer'})
      current.on('mouseleave','jakarta-kecamatan-fill',()=>{current.getCanvas().style.cursor=''})
      kecamatanRef.current=collection
      setKecamatanCount(collection.features.length)
      setKecamatanState('ready')
    }).catch(reason=>{if(!disposed&&!controller.signal.aborted){setKecamatanError(reason instanceof Error?reason.message:'Gagal memuat batas kecamatan');setKecamatanState('error')}})
    return()=>{disposed=true;controller.abort()}
  },[mode,showJakartaKecamatan])

  const focused=visibleVenues.find(([id])=>id===selected)
  const eventsIn=(geometry:Polygon|MultiPolygon|null|undefined)=>visibleEvents.filter(event=>event.locationId&&pointInGeometry(poraLocations[event.locationId].coordinates as [number,number],geometry))
  const areaActivity=(geometry:Polygon|MultiPolygon|null|undefined)=>{
    const found=eventsIn(geometry)
    return <div className="gis-area-activity">
      <h5>Data sumber terpilih di wilayah ini · {found.length}</h5>
      {found.length?<ul>{found.map(event=><li key={event.id}>{event.sourceLabel&&<strong>{event.sourceLabel} · </strong>}{event.name}{event.status&&<small> · {statusLabels[event.status]}</small>}</li>)}</ul>:<p>Belum ada data untuk sumber dan rentang tanggal ini.</p>}
      <p>Penempatan memakai titik lokasi katalog (sintetis) pada batas kandidat. Alat peraga dan canvasing belum tersambung.</p>
    </div>
  }
  const areaKey=(p:{kdpkab?:unknown;kdcpum?:unknown}|null|undefined)=>String(p?.kdpkab)+'/'+String(p?.kdcpum)
  const kecamatanList=(kecamatanState==='ready'?kecamatanRef.current?.features??[]:[])
    .filter(f=>String(f.properties?.wadmkc).toLowerCase().includes(query.trim().toLowerCase())&&(!dapil||dapilOf(f.properties?.wadmkc)===dapil))
    .sort((a,b)=>String(a.properties?.wadmkc).localeCompare(String(b.properties?.wadmkc)))
  const colorExpression=()=>{
    const features=kecamatanRef.current?.features??[]
    if(!features.length)return undefined
    const pairs=features.flatMap(f=>[areaKey(f.properties),areaColor(view,areaKey(f.properties),f.properties?.wadmkc,sample,eventsIn(f.geometry).length)])
    return ['match',['concat',['get','kdpkab'],'/',['get','kdcpum']],...pairs,'#b8bec6']
  }
  useEffect(()=>{
    const map=mapRef.current
    if(!full||kecamatanState!=='ready'||!map?.getLayer?.('jakarta-kecamatan-fill'))return
    const expression=colorExpression()
    if(!expression)return
    map.setPaintProperty('jakarta-kecamatan-fill','fill-color',expression as never)
    map.setPaintProperty('jakarta-kecamatan-fill','fill-opacity',0.6)
  })
  // Dapil / kecamatan / kelurahan focus: only the chosen area is drawn, with the Dapil outline, the kecamatan outline and its kelurahan.
  const pickedKey=selectedKecamatan?areaKey(selectedKecamatan):undefined
  const pickedKelurahanKey=selectedKelurahan?areaKey(selectedKelurahan):undefined
  const focusDapil=dapil||dapilOf(selectedKecamatan?.wadmkc??selectedKelurahan?.wadmkc)||0
  const keysOfDapil=(n:number)=>(kecamatanRef.current?.features??[]).filter(f=>dapilOf(f.properties?.wadmkc)===n).map(f=>areaKey(f.properties))
  const keyFilter=(keys:string[]|undefined):never=>(keys?['match',['concat',['get','kdpkab'],'/',['get','kdcpum']],keys.length?keys:['-'],true,false]:null) as never
  useEffect(()=>{
    const map=mapRef.current
    if(!full||kecamatanState!=='ready'||!map?.getLayer?.('jakarta-kecamatan-fill'))return
    const dapilKeys=dapil?keysOfDapil(dapil):undefined
    map.setFilter('jakarta-kecamatan-fill',keyFilter(dapilKeys))
    map.setFilter('jakarta-kecamatan-line',keyFilter(dapilKeys))
    const kelurahanKeys=pickedKelurahanKey?[pickedKelurahanKey]:pickedKey?[pickedKey]:dapilKeys
    for(const id of ['jakarta-kelurahan-fill','jakarta-kelurahan-line'])if(map.getLayer(id))map.setFilter(id,keyFilter(kelurahanKeys))
    const members=focusDapil?(kecamatanRef.current?.features??[]).filter(f=>dapilOf(f.properties?.wadmkc)===focusDapil):[]
    const lines=members.length?outerBoundary(members.map(f=>f.geometry)):[]
    map.getSource<GeoJSONSource>('jakarta-dapil')?.setData({type:'FeatureCollection',features:lines.length?[{type:'Feature',properties:{},geometry:{type:'MultiLineString',coordinates:lines}}]:[]} as SourceData)
    const picked=selectedKelurahan?kelurahanRef.current?.features.find(f=>f.properties?.kdepum===selectedKelurahan.kdepum):selectedKecamatan?kecamatanRef.current?.features.find(f=>areaKey(f.properties)===pickedKey):undefined
    map.getSource<GeoJSONSource>('jakarta-picked')?.setData({type:'FeatureCollection',features:picked?[{type:'Feature',properties:{},geometry:picked.geometry}]:[]} as SourceData)
  },[full,kecamatanState,kelurahanState,dapil,focusDapil,pickedKey,pickedKelurahanKey])
  // A chosen kecamatan or kelurahan needs the kelurahan outlines, so that layer is switched on for it.
  useEffect(()=>{if(full&&(selectedKecamatan||selectedKelurahan))setShowJakartaKelurahan(true)},[full,selectedKecamatan,selectedKelurahan])
  function chooseDapil(n:number){
    setDapil(n);setSelectedKecamatan(undefined);setSelectedKelurahan(undefined);setQuery('')
    const map=mapRef.current
    if(!map)return
    if(!n){map.fitBounds(jakartaBounds,{padding:40,duration:350});return}
    const boxes=(kecamatanRef.current?.features??[]).filter(f=>dapilOf(f.properties?.wadmkc)===n).map(f=>geometryBounds(f.geometry)).filter((b):b is [[number,number],[number,number]]=>Boolean(b))
    if(!boxes.length)return
    map.fitBounds([[Math.min(...boxes.map(b=>b[0][0])),Math.min(...boxes.map(b=>b[0][1]))],[Math.max(...boxes.map(b=>b[1][0])),Math.max(...boxes.map(b=>b[1][1]))]],{padding:60,duration:450})
  }
  const scoreRow=(label:string,score:number|undefined)=><div className="gis-score" key={label}><span>{label}</span><strong>{score===undefined?'belum ada data':score+'%'}</strong>{score!==undefined&&<progress max={100} value={score} aria-label={label} style={{accentColor:score>=75?'#16a34a':score>=50?'#eab308':'#dc2626'}}/>}</div>
  const modeDetail=(feature:JakartaKecamatanCollection['features'][number]|undefined)=>{
    if(!full)return areaActivity(feature?.geometry)
    const key=areaKey(feature?.properties)
    return <div className="gis-area-activity">
      <p>Dapil {dapilOf(feature?.properties?.wadmkc)??'belum diketahui'} (belum diverifikasi)</p>
      {view==='kesiapan'&&<>{scoreRow('Kesiapan Operasional',areaScore('kesiapan',key,sample))}{PARTS.map(([part,label])=>scoreRow(label,areaScore(part,key,sample)))}</>}
      {(view==='canvasing'||view==='apk'||view==='saksi')&&scoreRow(MODES.find(m=>m[0]===view)![1],areaScore(view,key,sample))}
      {(view==='kesiapan'||view==='kegiatan')&&areaActivity(feature?.geometry)}
      {sample&&view!=='kegiatan'&&view!=='dapil'&&<p><strong>Angka contoh, bukan data asli.</strong></p>}
    </div>
  }
  function openKecamatan(feature:JakartaKecamatanCollection['features'][number]){
    setSelectedKecamatan(feature.properties??undefined);setSelectedKelurahan(undefined);setSelectedRt(undefined)
    const bounds=geometryBounds(feature.geometry)
    if(bounds)mapRef.current?.fitBounds(bounds,{padding:72,maxZoom:12,duration:350})
  }
  function focusVenue(id:PoraLocationId) {
    setSelected(id)
    if(native) setDrawer('detail')
    const map=mapRef.current
    if (mode==='ready'&&map) map.easeTo({center:poraLocations[id].coordinates,zoom:Math.max(map.getZoom(),13),duration:0})
  }

  const schematic = <SchematicMap key={region+mapRevision} interactive={native} region={region} markers={showVenues?visibleVenues.map(([id])=>id):[]} showRegions={showRegions}
    selected={selected} onSelect={focusVenue}/>
  const filters = <div className="agenda-fields">
      {layerControls}
      {!native&&<label>Wilayah katalog sintetis<select value={region} onChange={(event) => {const value=event.target.value as Region|'';setRegion(value);onRegionChange?.(value)}}>
        <option value="">Semua wilayah</option>
        {regions.map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}
      </select></label>}
      {!native&&!agenda && <label>Status kegiatan<select value={status} onChange={(event) => {
        const value = poraStatus.safeParse(event.target.value)
        setStatus(value.success ? value.data : '')
      }}>
        <option value="">Semua status</option>
        {poraStatus.options.map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}
      </select></label>}
      <div className="agenda-actions">
        {!native&&<button type="button" aria-pressed={showRegions} onClick={() => setShowRegions(!showRegions)}>Batas wilayah katalog (sintetis)</button>}
        {!native&&<button type="button" aria-pressed={showVenues} onClick={() => setShowVenues(!showVenues)}>Titik kegiatan katalog (sintetis)</button>}
        <button type="button" disabled aria-describedby="gis-rt-rights-review">Batas RT Jakarta · ditahan</button>
        <button type="button" aria-pressed={showJakartaKelurahan} onClick={()=>{setShowJakartaKelurahan(v=>!v);setSelectedKelurahan(undefined)}}>Pratinjau kandidat kelurahan</button>
        <button type="button" aria-pressed={showJakartaKecamatan} onClick={()=>{setShowJakartaKecamatan(v=>!v);setSelectedKecamatan(undefined)}}>Pratinjau kandidat kecamatan</button>
        {native&&(showJakartaRt||showJakartaKelurahan||showJakartaKecamatan)&&<button type="button" onClick={()=>{
          setSelectedRt(undefined);setSelectedKelurahan(undefined);setSelectedKecamatan(undefined);setShowJakartaRt(false);setShowJakartaKelurahan(false);setShowJakartaKecamatan(false)
        }}>Hapus pilihan wilayah dan lapisan</button>}
      </div>
      <p id="gis-rt-rights-review" className="gis-map-status">Layer RT ditahan: metadata sumber menyatakan data arsip (23 Oktober 2024), sedangkan edisi, cakupan, topologi, dan hak penggunaannya belum tervalidasi.</p>
    </div>

  if (native) {
    const locationList = visibleVenues.length ? <ul className="gis-location-index">
      {visibleVenues.map(([id, item]) => <li key={id}>
        <button type="button" aria-haspopup="dialog" onClick={() => focusVenue(id)}>
          <OfficeIcon name="pin" />
          <span><strong>{item.name}</strong><small>{poraRegions[item.region].name}</small></span>
          <OfficeIcon name="arrow" />
        </button>
      </li>)}
    </ul> : <NativeState kind="empty" title="Tidak ada lokasi pada filter ini" description="Pilih wilayah atau status lain." />
    return <section ref={sectionRef} className={'mandate-panel gis-map gis-native-map'+(full?' gis-map-full':'')} aria-label="Basemap Jakarta dengan layer tematik">
      {full&&<aside className="gis-full-panel" aria-label="Panel peta"><button type="button" onClick={toggleFull}>Keluar layar penuh</button>{filters}</aside>}
      <div className="gis-map-viewport" role="region" aria-label="Peta Jakarta" data-map-state={mode}>
        <div ref={container} className={'gis-canvas'+(mode==='ready'?'':' gis-gl-pending')} />
        {mode!=='ready' && <div className="gis-map-legacy-fallback">{native ? <p role="status">{mode==='loading'?'Memuat basemap Jakarta…':'Basemap Jakarta belum dapat dimuat. Periksa koneksi lalu muat ulang.'}</p> : schematic}</div>}
        <div className="gis-map-actions" aria-label="Alat peta">
          <button type="button" aria-label={region||status||showJakartaRt||showJakartaKelurahan||showJakartaKecamatan?'Filter peta aktif':'Filter peta'} aria-haspopup="dialog" onClick={() => setDrawer('filters')}><OfficeIcon name="menu"/></button>
          <button type="button" aria-label={full?'Keluar layar penuh':'Layar penuh'} aria-pressed={full} onClick={toggleFull}>⛶</button>
          <button type="button" aria-label="Pusatkan peta" onClick={()=>{setRegion('');setSelected(undefined);setMapRevision(n=>n+1);const map=mapRef.current;if(map)map.fitBounds(jakartaBounds,{padding:24,duration:250})}}>⌖</button>
        </div>
      </div>
      <button className="gis-location-tray" type="button" aria-haspopup="dialog" onClick={()=>setDrawer('locations')}>
        <OfficeIcon name="pin"/><span><strong>Lokasi katalog · {visibleVenues.length}</strong><small>{region?poraRegions[region].name:'Data sintetis; bukan batas Jakarta'}</small></span><OfficeIcon name="arrow"/>
      </button>
      {layerStatus}
      {(rtState==='ready'||kelurahanState==='ready'||kecamatanState==='ready')&&<div className="gis-layer-legend" aria-label="Legenda layer administrasi"><strong>Layer administrasi aktif</strong><div>{kecamatanState==='ready'&&<span><i className="gis-legend-swatch gis-legend-kecamatan"/>Kecamatan · {kecamatanCount.toLocaleString('id-ID')}</span>}{kelurahanState==='ready'&&<span><i className="gis-legend-swatch gis-legend-kelurahan"/>Kelurahan · {kelurahanCount.toLocaleString('id-ID')}</span>}{rtState==='ready'&&<span><i className="gis-legend-swatch gis-legend-rt"/>RT/RW · {rtProgress.total.toLocaleString('id-ID')}</span>}</div></div>}
      {showJakartaRt&&<p className="gis-map-status" role={rtState==='error'?'alert':'status'}>{rtState==='loading'?'Memuat geometri RT Jakarta '+(rtProgress.total?rtProgress.done.toLocaleString('id-ID')+' / '+rtProgress.total.toLocaleString('id-ID'):'') :rtState==='ready'?'Pratinjau poligon RT dari layanan DPMPTSP Jakarta. Edisi dan kelengkapan belum diverifikasi; klik poligon untuk detail. Data belum disahkan sebagai batas operasional AYN.':rtState==='error'?'Layer RT gagal dimuat: '+rtError:'Menyiapkan layer RT…'}</p>}
      {showJakartaKelurahan&&<p className="gis-map-status" role={kelurahanState==='error'?'alert':'status'}>{kelurahanState==='loading'?'Memuat poligon kelurahan Jakarta…':kelurahanState==='ready'?'Layer kandidat DPMPTSP · '+kelurahanCount.toLocaleString('id-ID')+' poligon · EPSG:32748→4326 · edisi/hak penggunaan belum terkonfirmasi. Klik untuk fokus wilayah.':kelurahanState==='error'?'Layer kelurahan gagal dimuat: '+kelurahanError:'Menyiapkan layer kelurahan…'}</p>}
      {showJakartaKecamatan&&<p className="gis-map-status" role={kecamatanState==='error'?'alert':'status'}>{kecamatanState==='loading'?'Memuat poligon kecamatan Jakarta…':kecamatanState==='ready'?'Layer kandidat DPMPTSP · '+kecamatanCount.toLocaleString('id-ID')+' poligon · EPSG:32748→4326 · metadata edit 12 Sep 2024; bukan pengesahan batas terbaru. Klik untuk fokus wilayah.':kecamatanState==='error'?'Layer kecamatan gagal dimuat: '+kecamatanError:'Menyiapkan layer kecamatan…'}</p>}
      {selectedKecamatan&&<div className="gis-location-detail"><strong>{selectedKecamatan.wadmkc??'Kecamatan'}</strong><p>{selectedKecamatan.wadmkk??'DKI Jakarta'}</p><small>Kode kecamatan {selectedKecamatan.kdcpum??'—'} · Kota {selectedKecamatan.kdpkab??'—'}</small>{modeDetail(kecamatanRef.current?.features.find(f=>f.properties?.kdpkab===selectedKecamatan.kdpkab&&f.properties?.kdcpum===selectedKecamatan.kdcpum))}<button type="button" onClick={()=>setSelectedKecamatan(undefined)}>Tutup detail kecamatan</button></div>}
      {full&&<div className="gis-source-card" aria-label="Sumber batas wilayah">
        <strong>Sumber batas wilayah</strong>
        <p>Kecamatan: {kecamatanState==='ready'?kecamatanCount+' dari 44'+(kecamatanCount===44?'':' · tidak sama dengan acuan'):'belum dimuat'}</p>
        <p>Kelurahan: {kelurahanState==='ready'?kelurahanCount+' dari 267'+(kelurahanCount===267?'':' · tidak sama dengan acuan'):'belum dimuat'}</p>
        {focusDapil>0&&<p><strong>Garis tebal merah marun: batas Dapil {focusDapil}</strong> · gabungan kecamatan menurut daftar contoh, belum diverifikasi KPU, bukan batas resmi.</p>}
        <p><a href="https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted" target="_blank" rel="noreferrer">DPMPTSP DKI Jakarta</a> · diambil langsung saat dibuka · edisi dan hak pakai belum diverifikasi · bukan batas resmi</p>
      </div>}
      {full&&<div className="gis-modes" role="group" aria-label="Mode tampilan peta">{MODES.map(([id,label])=><button key={id} type="button" aria-pressed={view===id} onClick={()=>setView(id)}>{label}</button>)}</div>}
      {full&&<label className="gis-sample"><input type="checkbox" checked={sample} onChange={event=>setSample(event.target.checked)}/> Pratinjau warna dengan data contoh</label>}
      {full&&view!=='dapil'&&<p>{view==='kegiatan'?'Merah muda: ada kegiatan · abu-abu: tidak ada':'Hijau ≥75% · kuning 50–74% · merah di bawah 50% · abu-abu: belum ada data'}</p>}
      {full&&sample&&<p className="gis-sample-banner" role="status">DATA CONTOH · warna dan persentase bukan data asli</p>}
      {full&&<dl className="gis-kpi"><div><dt>Kecamatan</dt><dd>{kecamatanState==='ready'?kecamatanList.length:'—'}</dd></div><div><dt>Kegiatan</dt><dd>{visibleEvents.length}</dd></div><div><dt>Canvasing</dt><dd>belum ada data</dd></div><div><dt>Saksi</dt><dd>belum ada data</dd></div></dl>}
      {full&&<div className="gis-find"><input type="search" aria-label="Cari kecamatan" placeholder="Cari kecamatan" value={query} onChange={event=>setQuery(event.target.value)}/><select aria-label="Filter Dapil" value={dapil} onChange={event=>chooseDapil(Number(event.target.value))}><option value={0}>Semua Dapil</option>{Array.from({length:10},(_,i)=><option key={i} value={i+1}>Dapil {i+1}</option>)}</select></div>}
      {full&&kecamatanState==='ready'&&<ul className="gis-area-list" aria-label="Daftar kecamatan">{kecamatanList.map(feature=>{
        const key=areaKey(feature.properties),score=areaScore(view,key,sample),events=eventsIn(feature.geometry).length
        return <li key={key}><button type="button" onClick={()=>openKecamatan(feature)}><span><strong>{feature.properties?.wadmkc}</strong><small>{feature.properties?.wadmkk}</small></span><span>{view==='dapil'?'Dapil '+(dapilOf(feature.properties?.wadmkc)??'?'):view==='kegiatan'?events||'—':score===undefined?'—':score+'%'}</span></button></li>})}</ul>}
      {selectedKelurahan&&<div className="gis-location-detail"><strong>{selectedKelurahan.wadmkd??'Kelurahan'}</strong><p>{[selectedKelurahan.wadmkc,selectedKelurahan.wadmkk].filter(Boolean).join(' · ')}</p><small>Kode PUM {selectedKelurahan.kdepum??'—'} · Kecamatan {selectedKelurahan.kdcpum??'—'} · Kota {selectedKelurahan.kdpkab??'—'}</small>{areaActivity(kelurahanRef.current?.features.find(f=>f.properties?.kdepum===selectedKelurahan.kdepum)?.geometry)}<button type="button" onClick={()=>setSelectedKelurahan(undefined)}>Tutup detail kelurahan</button></div>}
      {selectedRt&&<div className="gis-location-detail"><strong>RT {selectedRt.no_rt??'—'} / RW {selectedRt.no_rw??'—'}</strong><p>{[selectedRt.kelurahan,selectedRt.kecamatan,selectedRt.wilayah].filter(Boolean).join(' · ')}</p><small>ID RT {selectedRt.id_rt_ar??'—'} · ID RW {selectedRt.id_rw_ar??'—'}</small><button type="button" onClick={()=>setSelectedRt(undefined)}>Tutup detail RT</button></div>}
      <NativeSheet key={drawer} open={Boolean(drawer)} onClose={() => setDrawer(undefined)} eyebrow="Peta wilayah"
        title={drawer==='filters'?'Filter peta':drawer==='detail'?(focused?.[1].name ?? 'Detail lokasi'):'Daftar lokasi'}
        description={drawer==='detail'&&focused ? poraRegions[focused[1].region].name : undefined}>
        {drawer==='filters' && <div className="gis-sheet-filters">{filters}</div>}
        {drawer==='locations' && <>{layerStatus}{locationList}</>}
        {drawer==='detail' && focused && <div className="gis-location-detail">
          <p><strong>Koordinat katalog</strong><br />{focused[1].coordinates[1]}, {focused[1].coordinates[0]}</p>
          <h3>Kegiatan di lokasi ini</h3>
          {visibleEvents.some(event=>event.locationId===focused[0]) ?
            <ul>{visibleEvents.filter(event=>event.locationId===focused[0]).map(event=><li key={event.id}>{event.sourceLabel&&<strong>{event.sourceLabel} · </strong>}{event.name}</li>)}</ul> :
            <NativeState kind="empty" title="Tidak ada kegiatan terkait" description="Tidak ada kegiatan yang dimuat untuk lokasi dan filter ini." />}
          <button type="button" onClick={() => setDrawer('locations')}>Kembali ke daftar lokasi</button>
        </div>}
      </NativeSheet>
    </section>
  }

  return <section ref={sectionRef} className={'mandate-panel gis-map'+(full?' gis-map-full':'')} aria-label={agenda ? 'Peta agenda dengan basemap Jakarta' : mini ? 'Peta lokasi event' : 'Peta Jakarta'}>
    <h4 className="font-semibold">{agenda ? 'Peta agenda · basemap Jakarta' : mini ? 'Lokasi event · basemap Jakarta' : 'Peta Jakarta'}</h4>
    {!mini && <p>Basemap Jakarta untuk staging. Batas administrasi, RT/RW, TPS, dan Dapil belum diaktifkan sebelum data sumber lolos validasi.</p>}
    {!mini && <button type="button" aria-pressed={full} onClick={toggleFull}>{full?'Keluar layar penuh':'Layar penuh'}</button>}
    {!mini && filters}
    <div className="gis-legacy-viewport" role="region" aria-label="Peta wilayah dan lokasi sintetis" data-map-state={mode}>
      <div ref={container} className={'gis-canvas'+(mode==='ready'?'':' gis-gl-pending')} />
      {mode!=='ready' && <div className="gis-map-legacy-fallback">{schematic}</div>}
    </div>
    {focused&&<div className="gis-location" aria-live="polite">
      <strong>{focused[1].name}</strong>
      <p>{poraRegions[focused[1].region].name} · {focused[1].coordinates[1]}, {focused[1].coordinates[0]}</p>
      {visibleEvents.filter(event=>event.locationId===focused[0]).map(event=><p key={event.id}>{event.name}</p>)}
    </div>}
    {!visibleVenues.length && <p>Tidak ada lokasi pada filter ini.</p>}
    <ul className="agenda-list mt-3">
      {visibleVenues.map(([id, item]) => <li key={id} className="agenda-item"><div>
        <button type="button" aria-pressed={selected===id} onClick={()=>focusVenue(id)}>{item.name}</button>
        <p>{poraRegions[item.region].name} · {item.coordinates[1]}, {item.coordinates[0]}</p>
        {visibleEvents.filter((event) => event.locationId === id).map((event) => <p key={event.id}>{event.name}</p>)}
      </div></li>)}
    </ul>
  </section>
}
