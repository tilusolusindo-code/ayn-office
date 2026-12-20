/// <reference types="vite/client" />
import { poraLocations, poraRegions, poraStatus } from '@ayn/contracts'
import type { PoraLocationId, PoraStatus } from '@ayn/contracts'
import type { GeoJSONSource, GeoJSONSourceSpecification, Map } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url'
import { useEffect, useMemo, useRef, useState } from 'react'
import { NativeSheet, NativeState } from './native-ui'
import { OfficeIcon } from './office-icon'
import { SchematicMap } from './premium-map-schematic'
import type { Region } from './premium-map-schematic'
import type { ReactNode } from 'react'
import './gis-polish.css'

type Event = { id: string; name: string; sourceLabel?:string; locationId?: PoraLocationId | null; status?: PoraStatus }
const statusLabels = { planned: 'Direncanakan', active: 'Berjalan', completed: 'Selesai', cancelled: 'Dibatalkan' } satisfies Record<PoraStatus, string>
type SourceData = Exclude<GeoJSONSourceSpecification['data'], string>

const regions = Object.entries(poraRegions) as [Region, (typeof poraRegions)[Region]][]
const venues = Object.entries(poraLocations) as [PoraLocationId, (typeof poraLocations)[PoraLocationId]][]
const syntheticBounds: [[number, number], [number, number]] = [[107.49, -6.985], [107.59, -6.866]]

export default function PoraMap({ events, mini = false, agenda = false, native = false, layerControls, linkedOnly=false, layerStatus, onRegionChange }: { events: Event[]; mini?: boolean; agenda?: boolean; native?: boolean; layerControls?:ReactNode; linkedOnly?:boolean; layerStatus?:ReactNode; onRegionChange?:(region:Region|'')=>void }) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map>(null)
  const [mode, setMode] = useState<'loading' | 'ready' | 'fallback'>(native?'fallback':'loading')
  const [region, setRegion] = useState<Region | ''>(() => mini && events[0]?.locationId ? poraLocations[events[0].locationId].region : '')
  const [showRegions, setShowRegions] = useState(true)
  const [showVenues, setShowVenues] = useState(true)
  const [selected,setSelected]=useState<PoraLocationId>()
  const [mapRevision,setMapRevision]=useState(0)
  const [drawer,setDrawer]=useState<'filters'|'locations'|'detail'>()
  const [status, setStatus] = useState<PoraStatus | ''>('')
  const visibleEvents = useMemo(() => !agenda&&status ? events.filter((event) => event.status === status) : events, [events, status,agenda])
  const onlyLinked = mini || agenda || linkedOnly || Boolean(status)
  const visibleVenues = useMemo(() => venues.filter(([id, item]) => (!region || item.region === region) &&
    (!onlyLinked || visibleEvents.some((event) => event.locationId === id))), [onlyLinked, region, visibleEvents])

  useEffect(() => {
    if (native || !container.current) return
    let map: Map | undefined
    let failed = false
    let disposed = false
    const fail=()=>{failed=true;if(!disposed)setMode('fallback')}
    const timer=window.setTimeout(fail,3500)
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
        container: container.current, bounds: syntheticBounds, fitBoundsOptions: { padding: 20 },
        attributionControl: false, scrollZoom:false,
        style: {
          version: 8,
          sources: { regions: { type: 'geojson', data: empty }, venues: { type: 'geojson', data: empty } },
          layers: [
            { id: 'background', type: 'background', paint: { 'background-color': color('--office-base') } },
            { id: 'region-area', type: 'fill', source: 'regions', paint: { 'fill-color': color('--office-map-fill'), 'fill-opacity': 0.3 } },
            { id: 'region-border', type: 'line', source: 'regions', paint: { 'line-color': color('--office-map-line'), 'line-width': 2 } },
            { id: 'venue-dot', type: 'circle', source: 'venues',
              paint: { 'circle-color': color('--office-map-marker'), 'circle-radius': 7, 'circle-stroke-color': color('--office-surface'), 'circle-stroke-width': 2 } },
          ],
        },
      })
      mapRef.current = map
      map.addControl(new NavigationControl({ showCompass: false }))
      map.once('load', () => { window.clearTimeout(timer); if(!failed) setMode('ready') })
      map.on('click','venue-dot',event=>{
        const id=event.features?.[0]?.properties.id
        if (typeof id==='string'&&Object.hasOwn(poraLocations,id)) {
          setSelected(id as PoraLocationId)
          if(native) setDrawer('detail')
        }
      })
      map.on('mouseenter','venue-dot',()=>{ if (map) map.getCanvas().style.cursor='pointer' })
      map.on('mouseleave','venue-dot',()=>{ if (map) map.getCanvas().style.cursor='' })
      map.on('error', fail)
      map.on('webglcontextlost', fail)
    } catch {
      fail()
    }
    })()
    const colors=()=>{
      if (!map?.isStyleLoaded()) return
      map.setPaintProperty('background','background-color',color('--office-base'))
      map.setPaintProperty('region-area','fill-color',color('--office-map-fill'))
      map.setPaintProperty('region-border','line-color',color('--office-map-line'))
      map.setPaintProperty('venue-dot','circle-color',color('--office-map-marker'))
      map.setPaintProperty('venue-dot','circle-stroke-color',color('--office-surface'))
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
    map.fitBounds(region ? poraRegions[region].bounds : syntheticBounds, { padding: 24, duration: 0 })
  }, [mode, region, showRegions, showVenues, visibleVenues])

  const focused=visibleVenues.find(([id])=>id===selected)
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
      <label>Wilayah sintetis<select value={region} onChange={(event) => {const value=event.target.value as Region|'';setRegion(value);onRegionChange?.(value)}}>
        <option value="">Semua wilayah</option>
        {regions.map(([id, item]) => <option key={id} value={id}>{item.name}</option>)}
      </select></label>
      {!agenda && <label>Status kegiatan<select value={status} onChange={(event) => {
        const value = poraStatus.safeParse(event.target.value)
        setStatus(value.success ? value.data : '')
      }}>
        <option value="">Semua status</option>
        {poraStatus.options.map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}
      </select></label>}
      <div className="agenda-actions">
        <button type="button" aria-pressed={showRegions} onClick={() => setShowRegions(!showRegions)}>Batas wilayah</button>
        <button type="button" aria-pressed={showVenues} onClick={() => setShowVenues(!showVenues)}>Titik lokasi</button>
        {native&&(region||status||!showRegions||!showVenues)&&<button type="button" onClick={()=>{
          setRegion('');onRegionChange?.('');setStatus('');setSelected(undefined);setShowRegions(true);setShowVenues(true);setMapRevision(n=>n+1)
        }}>Hapus pilihan wilayah dan lapisan</button>}
      </div>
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
    return <section className="mandate-panel gis-map gis-native-map" aria-label="Peta administratif sintetis">
      <div className="gis-map-viewport" role="region" aria-label="Peta wilayah dan lokasi sintetis" data-map-state="schematic">
        {schematic}
        <div className="gis-map-actions" aria-label="Alat peta">
          <button type="button" aria-label={region||status?'Filter peta aktif':'Filter peta'} aria-haspopup="dialog" onClick={() => setDrawer('filters')}><OfficeIcon name="menu"/></button>
          <button type="button" aria-label="Pusatkan peta" onClick={()=>{setRegion('');setSelected(undefined);setMapRevision(n=>n+1)}}>⌖</button>
        </div>
      </div>
      <button className="gis-location-tray" type="button" aria-haspopup="dialog" onClick={()=>setDrawer('locations')}>
        <OfficeIcon name="pin"/><span><strong>Daftar lokasi · {visibleVenues.length}</strong><small>{region?poraRegions[region].name:'Semua wilayah sintetis'}</small></span><OfficeIcon name="arrow"/>
      </button>
      {layerStatus}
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

  return <section className="mandate-panel gis-map" aria-label={agenda ? 'Peta agenda sintetis' : mini ? 'Peta lokasi event' : 'Peta administratif sintetis'}>
    <h4 className="font-semibold">{agenda ? 'Peta agenda (sintetis)' : mini ? 'Lokasi event (sintetis)' : 'Peta administratif (sintetis)'}</h4>
    {!mini && <p>Peta mencakup {agenda ? 'agenda terjadwal' : 'kegiatan PORA'} yang sudah dimuat dan memiliki lokasi katalog. Ini bukan peta navigasi.</p>}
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
