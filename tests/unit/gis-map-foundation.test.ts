import { describe, expect, it } from 'vitest'
import { gisFoundationLayerKeys, gisFoundationLayers, gisFoundationLayerState } from '../../apps/office/src/gis-map-foundation'

describe('national GIS map foundation', () => {
  it('keeps the seven national and operational layers distinct', () => {
    expect(gisFoundationLayerKeys).toEqual(['administrative','population','dapil','tps','pora','agenda','canvassing'])
    expect(new Set(gisFoundationLayerKeys).size).toBe(7)
  })

  it('does not mark unconnected sources as active', () => {
    expect(gisFoundationLayers.every(layer => layer.state === 'awaiting_source')).toBe(true)
    expect(gisFoundationLayers.filter(layer => layer.sourceClass === 'official').map(layer => layer.key))
      .toEqual(['administrative','population','dapil','tps'])
  })

  it('keeps electoral and operational geometry types explicit', () => {
    expect(gisFoundationLayerState('dapil').geometry).toBe('polygon')
    expect(gisFoundationLayerState('tps').geometry).toBe('point')
    expect(gisFoundationLayerState('canvassing').sourceClass).toBe('operational')
  })
})
