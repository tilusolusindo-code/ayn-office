import {expect,it} from 'vitest'
import {followUpTitle} from '../../apps/office/src/task-follow-up'

it('offers a title suggestion without mutating the original or copying fields',()=>{
  const source=Object.freeze({title:'Rencana uji sintetis',description:'Catatan privat fixture'})
  const title=followUpTitle(source.title)
  expect(title).toBe('Tindak lanjut: Rencana uji sintetis')
  expect(title).not.toContain(source.description)
  expect(source.title).toBe('Rencana uji sintetis')
})
it('fits the form length and does not truncate a surrogate pair',()=>{
  const result=followUpTitle('A'.repeat(144)+'🗂'.repeat(20))
  expect(result.length).toBeLessThanOrEqual(160)
  expect(result).not.toMatch(/[\uD800-\uDBFF]$/)
})
