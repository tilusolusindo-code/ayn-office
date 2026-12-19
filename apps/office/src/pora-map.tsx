/// <reference types="vite/client" />
import { poraLocations, poraRegions, poraStatus } from '@ayn/contracts'
import type { PoraLocationId, PoraStatus } from '@ayn/contracts'
import { Map, NavigationControl, setWorkerUrl } from 'maplibre-gl'
import type { GeoJSONSource, GeoJSONSourceSpecification } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url'
import { useEffect, useMemo, useRef, useState } from 'react'
import 'maplibre-gl/dist/maplibre-gl.css'

type Event = { id: string; name: string; locationId?: PoraLocationId | null; status?: PoraStatus }
const statusLabels = { planned: 'Direncanakan', active: 'Berjalan', completed: 'Selesai', cancelled: 'Dibatalkan' } satisfies Record<PoraStatus, string>
type Region = keyof typeof poraRegions
type SourceData = Exclude<GeoJSONSourceSpecification['data'], string>

const regions = Object.entries(poraRegions) as [Region, (typeof poraRegions)[Region]][]
const venues = Object.entries(poraLocations) as [PoraLocationId, (typeof poraLocations)[PoraLocationId]][]
const syntheticBounds: [[number, number], [number, number]] = [[107.49, -6.985], [107.59, -6.866]]

export default function PoraMap({ events, mini = false, agenda = false }: { events: Event[]; mini?: boolean; agenda?: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map>(null)
  const [mode, setMode] = useState<'loading' | 'ready' | 'fallback'>('loading')
  const [region, setRegion] = useState<Region | ''>(() => mini && events[0]?.locationId ? poraLocations[events[0].locationId].region : '')
  const [showRegions, setShowRegions] = useState(true)
  const [showVenues, setShowVenues] = useState(true)
  const [selected,setSelected]=useState<PoraLocationId>()
  const [status, setStatus] = useState<PoraStatus | ''>('')
  const visibleEvents = useMemo(() => status ? events.filter((event) => event.status === status) : events, [events, status])
  const onlyLinked = mini || agenda || Boolean(status)
  const visibleVenues = useMemo(() => venues.filter(([id, item]) => (!region || item.region === region) &&
    (!onlyLinked || visibleEvents.some((event) => event.locationId === id))), [onlyLinked, region, visibleEvents])

  useEffect(() => {
    if (!container.current) return
    let map: Map | undefined
    const theme=()=>getComputedStyle(document.documentElement)
    const color=(name:string)=>theme().getPropertyValue(name).trim()
    const empty: SourceData = { type: 'FeatureCollection', features: [] }
    try {
      setWorkerUrl(workerUrl)
      map = new Map({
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
      map.once('load', () => setMode('ready'))
      map.on('click','venue-dot',event=>{
        const id=event.features?.[0]?.properties.id
        if (typeof id==='string'&&Object.hasOwn(poraLocations,id)) setSelected(id as PoraLocationId)
      })
      map.on('mouseenter','venue-dot',()=>{ if (map) map.getCanvas().style.cursor='pointer' })
      map.on('mouseleave','venue-dot',()=>{ if (map) map.getCanvas().style.cursor='' })
      map.on('error', () => setMode('fallback'))
    } catch {
      setMode('fallback')
    }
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
      window.removeEventListener('ayn-theme-change',colors)
      map?.remove()
      mapRef.current = null
    }
  }, [])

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
    const map=mapRef.current
    if (mode==='ready'&&map) map.easeTo({center:poraLocations[id].coordinates,zoom:Math.max(map.getZoom(),13),duration:0})
  }

  return <section className="mandate-panel gis-map" aria-label={agenda ? 'Peta agenda sintetis' : mini ? 'Peta lokasi event' : 'Peta administratif sintetis'}>
    <h4 className="font-semibold">{agenda ? 'Peta agenda (sintetis)' : mini ? 'Lokasi event (sintetis)' : 'Peta administratif (sintetis)'}</h4>
    {!mini && <p>Peta mencakup {agenda ? 'agenda terjadwal' : 'kegiatan PORA'} yang sudah dimuat dan memiliki lokasi katalog. Ini bukan peta navigasi.</p>}
    {!mini && <div className="agenda-fields">
      <label>Wilayah sintetis<select value={region} onChange={(event) => setRegion(event.target.value as Region | '')}>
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
      </div>
    </div>}
    <div ref={container} role="region" aria-label="Peta wilayah dan lokasi sintetis" data-map-state={mode}
      className={mode === 'fallback' ? 'hidden' : 'gis-canvas'} />
    {mode === 'loading' && <p role="status">Memuat peta…</p>}
    {mode === 'fallback' && <p role="status">Peta interaktif tidak tersedia di perangkat ini. Gunakan daftar lokasi.</p>}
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
