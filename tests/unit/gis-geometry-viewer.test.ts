import {describe,expect,it} from 'vitest'
import {geometryPath} from '../../apps/office/src/gis-geometry-viewer'

const project=([x,y]:[number,number])=>`${x},${y}`

describe('GIS Registry GeoJSON projection',()=>{
  it('renders Point and MultiPoint as independent marker positions',()=>{
    expect(geometryPath({type:'Point',coordinates:[106.8,-6.2]},project)).toEqual(['POINT:106.8,-6.2'])
    expect(geometryPath({type:'MultiPoint',coordinates:[[106.8,-6.2],[106.9,-6.3]]},project))
      .toEqual(['POINT:106.8,-6.2','POINT:106.9,-6.3'])
  })
  it('renders LineString and MultiLineString paths',()=>{
    expect(geometryPath({type:'LineString',coordinates:[[1,2],[3,4]]},project)).toEqual(['M1,2L3,4'])
    expect(geometryPath({type:'MultiLineString',coordinates:[[[1,2],[3,4]],[[5,6],[7,8]]]},project))
      .toEqual(['M1,2L3,4','M5,6L7,8'])
  })
  it('renders Polygon and MultiPolygon rings as closed paths',()=>{
    expect(geometryPath({type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,0]]]},project))
      .toEqual(['M0,0L1,0L1,1L0,0 Z'])
    expect(geometryPath({type:'MultiPolygon',coordinates:[[[[0,0],[1,0],[0,0]]],[[[2,2],[3,2],[2,2]]]]},project))
      .toEqual(['M0,0L1,0L0,0 Z','M2,2L3,2L2,2 Z'])
  })
  it('recursively renders GeometryCollection and ignores unsupported or empty geometry',()=>{
    expect(geometryPath({type:'GeometryCollection',geometries:[
      {type:'Point',coordinates:[4,5]},
      {type:'LineString',coordinates:[[1,1],[2,2]]},
    ]},project)).toEqual(['POINT:4,5','M1,1L2,2'])
    expect(geometryPath({type:'GeometryCollection',geometries:[]},project)).toEqual([])
    expect(geometryPath({type:'Unsupported'},project)).toEqual([])
  })
  it('does not project malformed non-finite coordinate pairs',()=>{
    expect(geometryPath({type:'MultiPoint',coordinates:[[1,2],[Number.NaN,3],['x',4]]},project))
      .toEqual(['POINT:1,2'])
  })
})
