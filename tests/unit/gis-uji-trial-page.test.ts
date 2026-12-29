import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const html = readFileSync('apps/office/gis-uji/index.html', 'utf8')
const main = readFileSync('apps/office/src/gis-uji/main.ts', 'utf8')
const dapil = JSON.parse(readFileSync('apps/office/src/gis-uji/dapil.json', 'utf8')) as { features: { properties: Record<string, unknown> }[] }

describe('QC-0 trial page (gis-uji)', () => {
  it('loads no script or stylesheet from an external host', () => {
    expect(html).not.toMatch(/<script[^>]+src="https?:/i)
    expect(html).not.toMatch(/<link[^>]+href="https?:/i)
    expect(main).not.toMatch(/createElement\("script"\)/)
    expect(main).not.toMatch(/unpkg\.com/)
  })
  it('uses the exact OSM tile host allowed by the staging CSP', () => {
    expect(main).toContain('https://tile.openstreetmap.org/{z}/{x}/{y}.png')
    expect(main).not.toContain('{s}.tile')
  })
  it('keeps the synthetic and not-official labels', () => {
    expect(html).toContain('DATA CONTOH')
    expect(html).toContain('SIMULASI')
    expect(html).toContain('bukan hasil resmi KPU')
  })
  it('keeps electoral measures out of the campaign-period index', () => {
    expect(main).not.toContain('Capaian Elektoral')
    expect(main).not.toMatch(/pctElektoral/)
    expect(main).toContain('Operational readiness only')
  })
  it('manages canvassing through the shared rules module and shows the disclaimer', () => {
    expect(main).toContain('from "../gis-canvassing"')
    expect(main).toContain('transition(')
    expect(main).toContain('CANVASSING_DISCLAIMER')
    expect(main).toContain('esc(e.note)')
  })
  it('does not talk to any server', () => {
    expect(main).not.toMatch(/\bfetch\(/)
    expect(main).not.toMatch(/XMLHttpRequest|sendBeacon|WebSocket/)
  })
  it('ships Dapil shapes only as name and number (no provenance claimed)', () => {
    expect(dapil.features.length).toBe(42)
    for (const f of dapil.features) expect(Object.keys(f.properties).sort()).toEqual(['dapil', 'name'])
  })
  it('offers a Dapil colouring layer in both modes, labelled as unverified sample', () => {
    expect((main.match(/data-layer="dapil"/g) ?? []).length).toBe(2)
    expect(main).toContain('belum terverifikasi KPU')
    expect(main).toContain('bukan batas resmi')
  })
})
