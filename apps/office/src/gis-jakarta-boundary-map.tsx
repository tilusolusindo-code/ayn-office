/// <reference types="vite/client" />
import type {Feature,FeatureCollection,MultiPolygon,Polygon} from 'geojson'
import type {Map as MapLibreMap} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url'
import {useEffect,useMemo,useRef,useState} from 'react'
import './gis-jakarta-boundary.css'

type Props={fid?:number;wilayah?:string;kecamatan?:string;kelurahan?:string;no_rt?:string;no_rw?:string;no_kel?:string;no_kec?:string;no_kab?:string;id_rt_ar?:string;id_rw_ar?:string;id_kel_ar?:string;id_kec_ar?:string;id_kab_ar?:string}
type RTFeature=Feature<Polygon|MultiPolygon,Props>
type RTCollection=FeatureCollection<Polygon|MultiPolygon,Props>
const layerUrl='https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_RT/FeatureServer/0/query'
const outFields='fid,wilayah,kecamatan,kelurahan,no_rt,no_rw,no_kel,no_kec,no_kab,id_rt_ar,id_rw_ar,id_kel_ar,id_kec_ar,id_kab_ar'
async function loadAllRT(signal:AbortSignal,onProgress:(done:number,total:number)=>void):Promise<RTCollection>{
  const idsUrl=new URL(layerUrl)
  idsUrl.search=new URLSearchParams({where:'1=1',returnIdsOnly:'true',f:'json'}).toString()
  const idsResponse=await fetch(idsUrl,{signal,headers:{Accept:'application/json'},cache:'no-store'})
  if(!idsResponse.ok)throw new Error('Layanan RT Jakarta merespons HTTP '+idsResponse.status)
  const idPayload=await idsResponse.json() as {objectIds?:number[];error?:{message?:string}}
  if(idPayload.error)throw new Error(idPayload.error.message??'Gagal membaca indeks RT')
  const ids=[...(idPayload.objectIds??[])].sort((a,b)=>a-b)
  if(!ids.length)throw new Error('Layanan tidak mengembalikan ID poligon RT')
  const chunks:number[][]=[]
  for(let i=0;i<ids.length;i+=250)chunks.push(ids.slice(i,i+250))
  const features:RTFeature[]=[]
  let cursor=0,done=0
  const worker=async()=>{
    while(cursor<chunks.length){
      const index=cursor++
      const query=new URLSearchParams({objectIds:chunks[index]!.join(','),outFields,returnGeometry:'true',outSR:'4326',geometryPrecision:'5',maxAllowableOffset:'0.00005',f:'geojson'})
      const response=await fetch(layerUrl+'?'+query,{signal,headers:{Accept:'application/geo+json, application/json'},cache:'no-store'})
      if(!response.ok)throw new Error('Gagal memuat batch geometri RT ('+response.status+')')
      const payload=await response.json() as RTCollection|{error?:{message?:string}}
      if('error' in payload&&payload.error)throw new Error(payload.error.message??'Respons geometri RT ditolak')
      if(!('features' in payload)||!Array.isArray(payload.features))throw new Error('Format GeoJSON RT tidak valid')
      features.push(...payload.features as RTFeature[])
      done+=chunks[index]!.length
      onProgress(Math.min(done,ids.length),ids.length)
    }
  }
  await Promise.all(Array.from({length:Math.min(4,chunks.length)},worker))
  if(features.length!==ids.length)throw new Error('Geometri belum lengkap: '+features.length+' dari '+ids.length+' fitur')
  return {type:'FeatureCollection',features}
}

export default function GisJakartaBoundaryMap(){
  const container=useRef<HTMLDivElement>(null)
  const map=useRef<MapLibreMap|null>(null)
  const [data,setData]=useState<RTCollection>()
  const [state,setState]=useState<'loading'|'ready'|'error'>('loading')
  const [progress,setProgress]=useState({done:0,total:0})
  const [error,setError]=useState('')
  const [kelurahan,setKelurahan]=useState('')
  const [selected,setSelected]=useState<Props>()
  const kelurahanOptions=useMemo(()=>Array.from(new Set((data?.features??[]).map(f=>f.properties?.kelurahan).filter((v):v is string=>Boolean(v)))).sort((a,b)=>a.localeCompare(b,'id')),[data])

  useEffect(()=>{
    let disposed=false
    let instance:MapLibreMap|undefined
    const controller=new AbortController()
    void (async()=>{
      try{
        const [{Map,NavigationControl,setWorkerUrl}]=await Promise.all([import('maplibre-gl'),import('maplibre-gl/dist/maplibre-gl.css')])
        if(disposed||!container.current)return
        setWorkerUrl(workerUrl)
        instance=new Map({container:container.current,center:[106.8272,-6.2],zoom:9.2,attributionControl:{compact:true},
          style:{version:8,sources:{osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,attribution:'© OpenStreetMap contributors'}},
            layers:[{id:'background',type:'background',paint:{'background-color':'#edf0ed'}},{id:'osm',type:'raster',source:'osm'}]}})
        map.current=instance
        instance.addControl(new NavigationControl({showCompass:false}),'top-right')
        instance.once('load',()=>{
          void loadAllRT(controller.signal,setProgress).then(collection=>{
            if(disposed||!instance)return
            setData(collection)
            instance.addSource('jakarta-rt',{type:'geojson',data:collection})
            instance.addLayer({id:'jakarta-rt-fill',type:'fill',source:'jakarta-rt',paint:{'fill-color':'#6e9b88','fill-opacity':0.12}})
            instance.addLayer({id:'jakarta-rt-line',type:'line',source:'jakarta-rt',paint:{'line-color':'#355e50','line-width':['interpolate',['linear'],['zoom'],8,0.25,13,0.8,16,1.2]}})
            instance.on('click','jakarta-rt-fill',event=>{const props=event.features?.[0]?.properties as Props|undefined;if(props)setSelected(props)})
            instance.on('mouseenter','jakarta-rt-fill',()=>{if(instance)instance.getCanvas().style.cursor='pointer'})
            instance.on('mouseleave','jakarta-rt-fill',()=>{if(instance)instance.getCanvas().style.cursor=''})
            instance.fitBounds([[106.35,-6.38],[106.98,-5.15]],{padding:28,duration:0})
            setState('ready')
          }).catch(reason=>{if(!disposed&&!controller.signal.aborted){setError(reason instanceof Error?reason.message:'Gagal mengambil GeoJSON RT');setState('error')}})
        })
      }catch(reason){if(!disposed){setError(reason instanceof Error?reason.message:'MapLibre gagal diinisialisasi');setState('error')}}
    })()
    return()=>{disposed=true;controller.abort();instance?.remove();map.current=null}
  },[])

  useEffect(()=>{
    const current=map.current
    if(!current?.getLayer('jakarta-rt-fill'))return
    const filter=kelurahan?['==',['get','kelurahan'],kelurahan]:null
    current.setFilter('jakarta-rt-fill',filter as never)
    current.setFilter('jakarta-rt-line',filter as never)
  },[kelurahan,data])

  return <section className="gis-jakarta-boundary" aria-labelledby="gis-jakarta-boundary-title">
    <header><div><p className="desk-label">GIS V3 · DKI Jakarta</p><h3 id="gis-jakarta-boundary-title">Peta wilayah RT/RW</h3>
      <p>Poligon RT dari layanan GIS DPMPTSP Jakarta. Filter kelurahan dan ketuk poligon untuk melihat RT, RW, serta kode administrasi.</p></div>
      <span className={'gis-jakarta-state is-'+state}>{state==='ready'?'GeoJSON lengkap':state==='loading'?'Memuat geometri':'Gagal dimuat'}</span></header>
    <div className="gis-jakarta-tools">
      <label>Kelurahan<select value={kelurahan} onChange={event=>{setKelurahan(event.target.value);setSelected(undefined)}}>
        <option value="">Seluruh DKI Jakarta</option>{kelurahanOptions.map(name=><option key={name} value={name}>{name}</option>)}
      </select></label>
      <div className="gis-jakarta-count"><strong>{data?.features.length.toLocaleString('id-ID')??(progress.total?progress.total.toLocaleString('id-ID'):'—')}</strong><span>poligon RT {progress.total?'teridentifikasi':''}</span></div>
    </div>
    <div className="gis-jakarta-map" ref={container} role="region" aria-label="Peta poligon RT DKI Jakarta"/>
    {state==='loading'&&<p role="status" className="gis-jakarta-message">Mengambil ID dan geometri RT DKI Jakarta… {progress.total?progress.done.toLocaleString('id-ID')+' / '+progress.total.toLocaleString('id-ID')+' fitur':''}</p>}
    {state==='error'&&<p role="alert" className="gis-jakarta-message is-error">{error} Data tidak diganti dengan geometri sintetis.</p>}
    {selected&&<div className="gis-jakarta-detail"><div><strong>RT {selected.no_rt??'—'} / RW {selected.no_rw??'—'}</strong><span>{[selected.kelurahan,selected.kecamatan,selected.wilayah].filter(Boolean).join(' · ')}</span></div>
      <dl><div><dt>ID RT</dt><dd>{selected.id_rt_ar??'—'}</dd></div><div><dt>ID RW</dt><dd>{selected.id_rw_ar??'—'}</dd></div><div><dt>ID kelurahan</dt><dd>{selected.id_kel_ar??'—'}</dd></div></dl>
      <button type="button" onClick={()=>setSelected(undefined)}>Tutup detail</button></div>}
    <p className="gis-jakarta-attribution">Sumber: DPMPTSP Provinsi DKI Jakarta · Batas Administrasi RT, FeatureServer/0. Layanan asal EPSG:3857; GeoJSON diminta dalam EPSG:4326. Jumlah fitur harus lengkap sebelum peta dinyatakan siap. Batas administrasi tidak menyatakan dukungan atau preferensi politik.</p>
  </section>
}
