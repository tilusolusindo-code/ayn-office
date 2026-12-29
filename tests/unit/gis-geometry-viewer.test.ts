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
    expect(geometryPath({type:'LineString',coordinates:[[1,2],[3,4]]},project)).toEqual(['M1,2 L3,4'])
    expect(geometryPath({type:'MultiLineString',coordinates:[[[1,2],[3,4]],[[5,6],[7,8]]]},project))
      .toEqual(['M1,2 L3,4','M5,6 L7,8'])
  })
  it('renders Polygon and MultiPolygon rings as closed paths',()=>{
    expect(geometryPath({type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,0]]]},project))
      .toEqual(['M0,0 L1,0 L1,1 L0,0 Z'])
    expect(geometryPath({type:'MultiPolygon',coordinates:[[[[0,0],[1,0],[0,0]]],[[[2,2],[3,2],[2,2]]]]},project))
      .toEqual(['M0,0 L1,0 L0,0 Z','M2,2 L3,2 L2,2 Z'])
  })
  it('keeps polygon rings closed and multipolygon components in separate SVG subpaths',()=>{
    const polygon=geometryPath({type:'Polygon',coordinates:[
      [[0,0],[4,0],[4,4],[0,0]],
      [[1,1],[1,2],[2,1],[1,1]],
    ]},project)
    expect(polygon).toEqual(['M0,0 L4,0 L4,4 L0,0 Z','M1,1 L1,2 L2,1 L1,1 Z'])
    expect(polygon.every(path=>path.trimEnd().endsWith('Z'))).toBe(true)

    const multi=geometryPath({type:'MultiPolygon',coordinates:[
      [[[0,0],[1,0],[0,0]]],
      [[[10,10],[11,10],[10,10]]],
    ]},project)
    expect(multi).toHaveLength(2)
    expect(multi[0]).toContain('M0,0')
    expect(multi[1]).toContain('M10,10')
    expect(multi[0]).not.toContain('M10,10')
    expect(multi[1]).not.toContain('M0,0')
    expect(multi.every(path=>path.endsWith('Z'))).toBe(true)
  })
  it('recursively renders GeometryCollection and ignores unsupported or empty geometry',()=>{
    expect(geometryPath({type:'GeometryCollection',geometries:[
      {type:'Point',coordinates:[4,5]},
      {type:'LineString',coordinates:[[1,1],[2,2]]},
    ]},project)).toEqual(['POINT:4,5','M1,1 L2,2'])
    expect(geometryPath({type:'GeometryCollection',geometries:[]},project)).toEqual([])
    expect(geometryPath({type:'Unsupported'},project)).toEqual([])
  })
  it('does not project malformed non-finite coordinate pairs',()=>{
    expect(geometryPath({type:'MultiPoint',coordinates:[[1,2],[Number.NaN,3],['x',4]]},project))
      .toEqual(['POINT:1,2'])
  })
})
