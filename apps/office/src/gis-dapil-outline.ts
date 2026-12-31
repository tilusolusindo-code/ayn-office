type Ring=readonly (readonly number[])[]
type Geometry={type:string;coordinates:unknown}|null|undefined
const round=(value:number)=>Math.round(value*1e5)/1e5
const point=(p:readonly number[])=>round(p[0]!)+','+round(p[1]!)
function rings(geometry:Geometry):Ring[]{
  if(!geometry)return []
  const polygons=(geometry.type==='Polygon'?[geometry.coordinates]:geometry.type==='MultiPolygon'?geometry.coordinates:[]) as Ring[][]
  return polygons.flat()
}
/**
 * Outer outline of a group of neighbouring polygons (for example the kecamatan of one Dapil).
 * An edge shared by two polygons appears twice and is dropped, so only the outside edges remain.
 * Vertices are matched to about one metre; edges that do not match exactly stay as thin extra lines.
 */
export function outerBoundary(geometries:readonly Geometry[]):[number,number][][]{
  const edges=new Map<string,{a:readonly number[];b:readonly number[];count:number}>()
  for(const geometry of geometries)for(const ring of rings(geometry))for(let i=1;i<ring.length;i++){
    const a=ring[i-1]!,b=ring[i]!
    const ka=point(a),kb=point(b)
    if(ka===kb)continue
    const key=ka<kb?ka+'|'+kb:kb+'|'+ka
    const found=edges.get(key)
    if(found)found.count++
    else edges.set(key,{a,b,count:1})
  }
  return [...edges.values()].filter(edge=>edge.count===1).map(edge=>[[edge.a[0]!,edge.a[1]!],[edge.b[0]!,edge.b[1]!]])
}
