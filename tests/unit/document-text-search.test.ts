import {describe,expect,it} from 'vitest'
import {findSavedDocumentText} from '../../apps/office/src/document-text-search'

describe('find text in the visible saved document version',()=>{
  it('returns case-insensitive literal matches with stable line numbers',()=>{
    const result=findSavedDocumentText('A (RAB).\r\nB (rab).\rC rab.',' (rab) ')
    expect(result.total).toBe(2)
    expect(result.entries.map(item=>[item.line,item.match])).toEqual([[1,'(RAB)'],[2,'(rab)']])
    expect(findSavedDocumentText('RAB AB','.*').total).toBe(0)
  })
  it('keeps context and visible result counts bounded without losing aggregate count',()=>{
    const result=findSavedDocumentText('🙂'.repeat(40)+' dokumen '+'🙂'.repeat(40)+'\n'+'dokumen '.repeat(24),'dokumen')
    expect(result.total).toBe(25)
    expect(result.entries).toHaveLength(20)
    expect(result.entries[0]).toMatchObject({left:'…'+'🙂'.repeat(34)+' ',right:' '+'🙂'.repeat(34)+'…'})
  })
  it('does not reveal text for blank search terms',()=>{
    expect(findSavedDocumentText('Rahasia','  ')).toEqual({entries:[],total:0})
  })
})
