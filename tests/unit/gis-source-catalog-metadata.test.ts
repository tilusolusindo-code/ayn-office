import { describe, expect, it } from 'vitest'
import { gisSourceCatalog } from '../../apps/office/src/gis-source-catalog'

describe('Jakarta GIS source metadata', () => {
  it('keeps the RT source gated while the service reports archived status', () => {
    const source = gisSourceCatalog.find(item => item.id === 'jakarta-rt-boundaries-dpmptsp')
    expect(source).toBeDefined()
    expect(source?.status).toBe('rights_review')
    expect(source?.dataPeriod).toContain('Tanggal edit layanan 20 Desember 2026')
    expect(source?.notes).toContain('isDataArchived=true')
    expect(source?.notes).toContain('editingInfo.lastEditDate=20 Desember 2026')
    expect(source?.notes).toContain('bukan bukti edisi atau kemutakhiran data')
  })

  it('keeps candidate administrative boundaries distinct from approved operational data', () => {
    const kelurahan = gisSourceCatalog.find(item => item.id === 'jakarta-admin-boundaries-kelurahan')
    const kecamatan = gisSourceCatalog.find(item => item.id === 'jakarta-district-boundaries-dpmptsp')
    expect(kelurahan?.status).toBe('metadata_only')
    expect(kecamatan?.status).toBe('metadata_only')
  })
})
