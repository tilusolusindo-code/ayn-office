import {expect,it} from 'vitest'
import {areaColor,areaScore,dapilOf} from '../../apps/office/src/gis-readiness'
it('shows no numbers or status colours without the sample preview',()=>{
  for(const mode of ['kesiapan','canvasing','apk','saksi'] as const){expect(areaScore(mode,'71/01',false)).toBeUndefined();expect(areaColor(mode,'71/01','Gambir',false,3)).toBe('#b8bec6')}
  expect(areaScore('canvasing','71/01',true)).toBe(areaScore('canvasing','71/01',true))
  expect(dapilOf('Pulo Gadung')).toBe(4);expect(dapilOf('Tidak Ada')).toBeUndefined()
})
