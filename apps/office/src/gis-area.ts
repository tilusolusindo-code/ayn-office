/** Ray casting over GeoJSON rings; holes are honoured because every ring toggles the result. */
export function pointInGeometry([x,y]:readonly [number,number],geometry:{type:string;coordinates:unknown}|null|undefined):boolean{
  if(!geometry)return false
  const polygons=(geometry.type==='Polygon'?[geometry.coordinates]:geometry.type==='MultiPolygon'?geometry.coordinates:[]) as number[][][][]
  return polygons.some(rings=>{
    let inside=false
    for(const ring of rings)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [ax,ay]=ring[i] as [number,number],[bx,by]=ring[j] as [number,number]
      if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside
    }
    return inside
  })
}
