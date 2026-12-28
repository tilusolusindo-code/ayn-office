/// <reference types="vite/client" />
import type {Feature,FeatureCollection,Polygon,MultiPolygon} from 'geojson'
import type {GeoJSONSource,Map as MapLibreMap} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url'
import {useEffect,useMemo,useRef,useState} from 'react'
import './gis-jakarta-boundary.css'

type BoundaryProperties={objectid?:number;fid?:number;wadmkd?:string;wadmkc?:string;wadmkk?:string;kdepum?:string;kdcpum?:string;kdpkab?:string}
type BoundaryFeature=Feature<Polygon|MultiPolygon,BoundaryProperties>
type BoundaryCollection=FeatureCollection<Polygon|MultiPolygon,BoundaryProperties>
const sourceUrl='https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/85/query?where=1%3D1&outFields=objectid,wadmkd,wadmkc,wadmkk,kdepum,kdcpum,kdpkab&returnGeometry=true&outSR=4326&f=geojson&resultRecordCount=2000'

export default function GisJakartaBoundaryMap() {
  const container=useRef<HTMLDivElement>(null)
  const map=useRef<MapLibreMap>()
  const [data,setData]=useState<BoundaryCollection>()
  const [state,setState]=useState<'loading'|'ready'|'error'>('loading')
  const [error,setError]=useState('')
  const [city,setCity]=useState('')
  const [selected,setSelected]=useState<BoundaryProperties>()
  const cities=useMemo(()=>Array.from(new Set((data?.features??[]).map(f=>f.properties?.wadmkk).filter((v):v is string=>Boolean(v)))).sort(),[data])

  useEffect(()=>{
    let disposed=false
    let instance:MapLibreMap|undefined
    void (async()=>{
      try {
        const [{Map,NavigationControl,setWorkerUrl}]=await Promise.all([import('maplibre-gl'),import('maplibre-gl/dist/maplibre-gl.css')])
        if(disposed||!container.current)return
        setWorkerUrl(workerUrl)
        instance=new Map({container:container.current,center:[106.8272,-6.2],zoom:9.2,
          attributionControl:{compact:true},style:{version:8,sources:{
            osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,attribution:'© OpenStreetMap contributors'},
          },layers:[
            {id:'background',type:'background',paint:{'background-color':'#edf0ed'}},
            {id:'osm',type:'raster',source:'osm'},
          ]}})
        map.current=instance
        instance.addControl(new NavigationControl({showCompass:false}),'top-right')
        instance.on('load',()=>{
          if(disposed||!instance)return
          setState('loading')
          void fetch(sourceUrl,{headers:{Accept:'application/geo+json, application/json'},cache:'no-store'})
            .then(async response=>{
              if(!response.ok)throw new Error('Layanan batas Jakarta merespons HTTP '+response.status)
              const json=await response.json() as BoundaryCollection
              if(json.type!=='FeatureCollection'||!Array.isArray(json.features)||json.features.some(f=>!f.geometry||!f.properties))
                throw new Error('Struktur GeoJSON batas Jakarta tidak valid')
              const valid=json.features.filter(f=>f.geometry?.type==='Polygon'||f.geometry?.type==='MultiPolygon')
              if(!valid.length)throw new Error('Sumber tidak mengembalikan poligon kelurahan')
              const collection={type:'FeatureCollection',features:valid} as BoundaryCollection
              if(disposed||!instance)return
              setData(collection)
              instance.addSource('jakarta-kelurahan',{type:'geojson',data:collection})
              instance.addLayer({id:'jakarta-kelurahan-fill',type:'fill',source:'jakarta-kelurahan',
                paint:{'fill-color':'#6e9b88','fill-opacity':0.22}})
              instance.addLayer({id:'jakarta-kelurahan-line',type:'line',source:'jakarta-kelurahan',
                paint:{'line-color':'#355e50','line-width':['interpolate',['linear'],['zoom'],8,0.45,13,1.3]}})
              instance.on('click','jakarta-kelurahan-fill',event=>{
                const props=event.features?.[0]?.properties as BoundaryProperties|undefined
                if(props)setSelected(props)
              })
              instance.on('mouseenter','jakarta-kelurahan-fill',()=>{if(instance)instance.getCanvas().style.cursor='pointer'})
              instance.on('mouseleave','jakarta-kelurahan-fill',()=>{if(instance)instance.getCanvas().style.cursor=''})
              instance.fitBounds([[106.35,-6.38],[106.98,-5.15]],{padding:28,duration:0})
              setState('ready')
            })
            .catch(reason=>{if(!disposed){setError(reason instanceof Error?reason.message:'Gagal mengambil GeoJSON');setState('error')}})
        })
        instance.on('error',event=>{if(!disposed&&event.error){setError('Peta dasar gagal dimuat. Periksa koneksi.')}})
      } catch(reason) {
        if(!disposed){setError(reason instanceof Error?reason.message:'MapLibre gagal diinisialisasi');setState('error')}
      }
    })()
    return ()=>{disposed=true;instance?.remove();map.current=undefined}
  },[])

  useEffect(()=>{
    const current=map.current
    if(!current?.getLayer('jakarta-kelurahan-fill'))return
    const filter=city?['==',['get','wadmkk'],city]:null
    current.setFilter('jakarta-kelurahan-fill',filter as never)
    current.setFilter('jakarta-kelurahan-line',filter as never)
  },[city,data])

  return <section className="gis-jakarta-boundary" aria-labelledby="gis-jakarta-boundary-title">
    <header><div><p className="desk-label">GIS V3 · DKI Jakarta</p><h3 id="gis-jakarta-boundary-title">Peta batas kelurahan</h3>
      <p>Poligon dari layanan GIS DPMPTSP Jakarta. Pilih kota administrasi atau ketuk poligon untuk melihat identitas wilayah.</p></div>
      <span className={'gis-jakarta-state is-'+state}>{state==='ready'?'GeoJSON dimuat':state==='loading'?'Memuat data':'Gagal dimuat'}</span></header>
    <div className="gis-jakarta-tools">
      <label>Kota administrasi<select value={city} onChange={event=>{setCity(event.target.value);setSelected(undefined)}}>
        <option value="">Seluruh DKI Jakarta</option>{cities.map(name=><option key={name} value={name}>{name}</option>)}
      </select></label>
      <div className="gis-jakarta-count"><strong>{data?.features.length.toLocaleString('id-ID')??'—'}</strong><span>fitur poligon kelurahan</span></div>
    </div>
    <div className="gis-jakarta-map" ref={container} role="region" aria-label="Peta poligon kelurahan DKI Jakarta"/>
    {state==='loading'&&<p role="status" className="gis-jakarta-message">Mengambil geometri langsung dari layanan GIS Jakarta…</p>}
    {state==='error'&&<p role="alert" className="gis-jakarta-message is-error">{error} Peta tidak akan mengganti data gagal dengan poligon sintetis.</p>}
    {selected&&<div className="gis-jakarta-detail"><div><strong>{selected.wadmkd??'Kelurahan tidak bernama'}</strong><span>{[selected.wadmkc,selected.wadmkk].filter(Boolean).join(' · ')}</span></div>
      <dl><div><dt>Kode kelurahan</dt><dd>{selected.kdepum??'—'}</dd></div><div><dt>Kode kecamatan</dt><dd>{selected.kdcpum??'—'}</dd></div><div><dt>Kode kota/kabupaten</dt><dd>{selected.kdpkab??'—'}</dd></div></dl>
      <button type="button" onClick={()=>setSelected(undefined)}>Tutup detail</button></div>}
    <p className="gis-jakarta-attribution">Sumber: DPMPTSP Provinsi DKI Jakarta · FeatureServer batas administrasi kelurahan. Koordinat dikonversi oleh layanan ke EPSG:4326. Data ditampilkan sebagai batas administrasi, bukan batas RT/RW.</p>
  </section>
}
