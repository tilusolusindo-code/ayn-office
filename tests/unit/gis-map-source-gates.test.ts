import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const mapPath = fileURLToPath(new URL('../../apps/office/src/pora-map.tsx', import.meta.url))
const mapSource = readFileSync(mapPath, 'utf8')

describe('GIS Jakarta source gates', () => {
  it('keeps the RT candidate unavailable while source rights are under review', () => {
    expect(mapSource).toContain('const [showJakartaRt,setShowJakartaRt]=useState(false)')
    expect(mapSource).toContain('<button type="button" disabled aria-describedby="gis-rt-rights-review">Batas RT Jakarta · ditahan</button>')
    expect(mapSource).toContain('Layer RT ditahan:')
    expect(mapSource).toContain('hak penggunaannya belum tervalidasi')
  })

  it('does not activate the 2024 administrative candidate layers by default', () => {
    expect(mapSource).toContain('const [showJakartaKelurahan,setShowJakartaKelurahan]=useState(false)')
    expect(mapSource).toContain('const [showJakartaKecamatan,setShowJakartaKecamatan]=useState(false)')
    expect(mapSource).toContain('Pratinjau kandidat kelurahan')
    expect(mapSource).toContain('Pratinjau kandidat kecamatan')
  })
})
