import {expect,it} from 'vitest'
import {outerBoundary} from '../../apps/office/src/gis-dapil-outline'
const square=(x:number,y:number)=>({type:'Polygon',coordinates:[[[x,y],[x+1,y],[x+1,y+1],[x,y+1],[x,y]]]})
it('drops the edge shared by two neighbours and keeps the outside',()=>{
  const lines=outerBoundary([square(0,0),square(1,0)])
  expect(lines).toHaveLength(6)
  expect(lines.some(([a,b])=>a![0]===1&&b![0]===1)).toBe(false)
})
it('keeps every edge of a single polygon and handles empty input',()=>{
  expect(outerBoundary([square(0,0)])).toHaveLength(4)
  expect(outerBoundary([])).toEqual([])
  expect(outerBoundary([null,undefined])).toEqual([])
})
