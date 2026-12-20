import {expect,it} from 'vitest'
import {formatAnnualCashIdr} from '../../apps/office/src/annual-cash-display'

it('formats positive, negative and zero IDR exactly without rounding unsafe integers',()=>{
  expect(formatAnnualCashIdr('9008000000000001')).toMatch(/9\.008\.000\.000\.000\.001/)
  expect(formatAnnualCashIdr('-9008000000000001')).toMatch(/^-.*9\.008\.000\.000\.000\.001/)
  expect(formatAnnualCashIdr('0')).toMatch(/Rp\s*0$/)
})
