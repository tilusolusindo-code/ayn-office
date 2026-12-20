import { poraLocations, poraRegions } from '@ayn/contracts'
import type { PoraLocationId } from '@ayn/contracts'
import { OfficeIcon } from './office-icon'
import { useRef, useState } from 'react'
import type { KeyboardEvent, PointerEvent } from 'react'

export type Region = keyof typeof poraRegions
const boundaries = Object.entries(poraRegions) as [Region, (typeof poraRegions)[Region]][]
type Bounds = [[number,number],[number,number]]
const bounds: Bounds = [[107.49,-6.985],[107.59,-6.866]]
const px = (n:number) => n.toFixed(3)
const caption = { north:'Wilayah Utara', south:'Wilayah Selatan' }
const markerCaption:Record<PoraLocationId,string> = {'balai-utara':'Balai','arena-utara':'Arena','taman-selatan':'Taman'}

export function SchematicMap({region,markers,showRegions,selected,onSelect,interactive=false}:{
  region:Region|''
  markers:PoraLocationId[]
  showRegions:boolean
  selected?:PoraLocationId
  onSelect:(id:PoraLocationId)=>void
  interactive?:boolean
}) {
  const [view,setView]=useState({zoom:1,x:0,y:0})
  const drag=useRef<{pointer:number;x:number;y:number;left:number;top:number}|null>(null)
  const clamp=(n:number,zoom:number)=>Math.max(-42*zoom,Math.min(42*zoom,n))
  const changeZoom=(delta:number)=>setView(previous=>{
    const zoom=Math.max(1,Math.min(3,previous.zoom+delta))
    return {zoom,x:zoom===1?0:clamp(previous.x,zoom),y:zoom===1?0:clamp(previous.y,zoom)}
  })
  function startPan(event:PointerEvent<HTMLDivElement>) {
    if (!interactive||view.zoom===1||event.button!==0||!(event.target instanceof Element)||event.target.closest('button')) return
    drag.current={pointer:event.pointerId,x:event.clientX,y:event.clientY,left:view.x,top:view.y}
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function movePan(event:PointerEvent<HTMLDivElement>) {
    const start=drag.current
    if (!start||start.pointer!==event.pointerId) return
    const {width,height}=event.currentTarget.getBoundingClientRect()
    if (!width||!height) return
    const x=clamp(start.left+(event.clientX-start.x)/width*100,view.zoom)
    const y=clamp(start.top+(event.clientY-start.y)/height*100,view.zoom)
    setView({zoom:view.zoom,x,y})
  }
  function panByKey(event:KeyboardEvent<HTMLDivElement>) {
    if(!interactive||view.zoom===1||event.target!==event.currentTarget||event.altKey||event.ctrlKey||event.metaKey) return
    const step=10
    const dx=event.key==='ArrowLeft'?step:event.key==='ArrowRight'?-step:0
    const dy=event.key==='ArrowUp'?step:event.key==='ArrowDown'?-step:0
    if(!dx&&!dy) return
    event.preventDefault()
    setView(previous=>({...previous,x:clamp(previous.x+dx,previous.zoom),y:clamp(previous.y+dy,previous.zoom)}))
  }
  const [[west,south],[east,north]] = region ? poraRegions[region].bounds : bounds
  // Fit to a padded viewBox so boundary lines and marker targets stay inside even on narrow screens.
  const projectX = (x:number) => +(50+((x-west)/(east-west)-.5)*76*view.zoom+view.x).toFixed(3)
  const projectY = (y:number) => +(50+((north-y)/(north-south)-.5)*76*view.zoom+view.y).toFixed(3)
  return <div className="gis-schematic" data-renderer="svg" data-zoomed={view.zoom>1}
    role={interactive&&view.zoom>1?'group':undefined}
    tabIndex={interactive&&view.zoom>1?0:undefined}
    aria-label={interactive&&view.zoom>1?'Area peta diperbesar. Gunakan tombol panah untuk menggeser.':undefined}
    onKeyDown={panByKey} onPointerDown={startPan} onPointerMove={movePan}
    onPointerCancel={()=>{drag.current=null}} onLostPointerCapture={()=>{drag.current=null}} onPointerUp={()=>{drag.current=null}}>
    <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
      <g className="gis-grid">{[10,20,30,40,50,60,70,80,90].map(n=><path key={n} d={`M${n} 0V100M0 ${n}H100`} vectorEffect="non-scaling-stroke"/>)}</g>
      {showRegions&&boundaries.filter(([id])=>!region||id===region).map(([id,area])=>{
        const [[w,s],[e,n]]=area.bounds
        const left=projectX(w), top=projectY(n)
        return <path key={id} data-map-region={id} className="gis-shape" data-region={id} vectorEffect="non-scaling-stroke"
          d={`M${left} ${top}H${projectX(e)}V${projectY(s)}H${left}Z`}/>
      })}
    </svg>
    {showRegions&&boundaries.filter(([id])=>!region||id===region).map(([id,area])=>{
      const x=projectX(area.bounds[0][0])+2,y=projectY(area.bounds[1][1])+2
      if(x>68||y>91||y<-6) return null
      return <span key={id} className="gis-shape-label" aria-hidden="true"
        style={{left:px(Math.max(3,x))+'%',top:px(Math.max(3,y))+'%'}}>{caption[id]}</span>
    })}
    {markers.map(id=>{
      const item=poraLocations[id]
      const x=projectX(item.coordinates[0]),y=projectY(item.coordinates[1])
      if(x<0||x>100||y<0||y>100) return null
      return <button key={id} type="button" className="gis-marker" data-map-marker={id} data-selected={selected===id}
        aria-label={'Buka lokasi '+item.name} onClick={()=>onSelect(id)}
        style={{left:px(x)+'%',top:px(y)+'%'}}>
        <span className="gis-marker-dot"><OfficeIcon name="pin"/></span>
        {x>12&&x<85&&y<85&&<span className="gis-marker-label" aria-hidden="true">{markerCaption[id]}</span>}
      </button>
    })}
    {interactive&&<div className="gis-zoom-tools" aria-label="Perbesaran peta">
      <button type="button" aria-label="Perbesar peta" disabled={view.zoom>=3} onClick={()=>changeZoom(.5)}>+</button>
      <button type="button" aria-label="Perkecil peta" disabled={view.zoom<=1} onClick={()=>changeZoom(-.5)}>−</button>
    </div>}
    <span className="gis-map-badge">Peta sintetis · {interactive&&view.zoom>1?'Geser untuk melihat area':'bukan navigasi'}</span>
  </div>
}
