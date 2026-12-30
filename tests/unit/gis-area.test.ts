import {expect,it} from 'vitest'
import {pointInGeometry} from '../../apps/office/src/gis-area'
const ring=(a:number,b:number)=>[[a,a],[b,a],[b,b],[a,b],[a,a]]
it('assigns points to polygons and respects holes',()=>{
  const donut={type:'Polygon',coordinates:[ring(0,10),ring(4,6)]}
  expect(pointInGeometry([2,2],donut)).toBe(true)
  expect(pointInGeometry([5,5],donut)).toBe(false)
  expect(pointInGeometry([20,2],donut)).toBe(false)
  expect(pointInGeometry([21,21],{type:'MultiPolygon',coordinates:[[ring(0,1)],[ring(20,22)]]})).toBe(true)
})
