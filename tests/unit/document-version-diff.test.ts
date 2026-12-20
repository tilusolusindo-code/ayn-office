import {describe,expect,it} from 'vitest'
import {compareDocumentVersions,exactVersion} from '../../apps/office/src/document-version-diff'
import {documentDetail} from '../../packages/contracts/src/secretariat'

describe('compare authorized saved document versions',()=>{
  it('identifies only changed lines with their respective version numbers',()=>{
    expect(compareDocumentVersions('a\nold\nb\nc','a\nnew\nb\nc\nend')).toEqual({
      added:2,removed:1,approximate:false,rows:[{kind:'removed',line:2,text:'old'},
        {kind:'added',line:2,text:'new'},{kind:'added',line:5,text:'end'}],
    })
    expect(compareDocumentVersions('a\r\nb','a\nb')).toEqual({added:0,removed:0,approximate:false,rows:[]})
  })
  it('bounds text, computational cost, and displayed lines',()=>{
    expect(compareDocumentVersions('x'.repeat(5001),'z')).toBeUndefined()
    const result=compareDocumentVersions('a\n'.repeat(500),'b\n'.repeat(500))
    expect(result).toMatchObject({added:500,removed:500,approximate:true})
    expect(result?.rows).toHaveLength(60)
  })
  it('does not accept wrong id, document kind, or an inexact version',()=>{
    const record=documentDetail.parse({id:'4ac9b372-4d14-4ec4-8d0f-bb99b5b0e294',category:'general',
      confidentiality:'office',kind:'document',title:'Tes',version:2,status:'draft',content:'Isi',
      source:null,canEdit:false,canFinalize:false,createdAt:'2027-01-01T00:00:00.000Z'})
    expect(exactVersion(record,record,2)).toEqual(record)
    expect(exactVersion(record,record,1)).toBeUndefined()
    expect(exactVersion(record,{...record,kind:'template'},2)).toBeUndefined()
    expect(exactVersion(record,{...record,id:'another'},2)).toBeUndefined()
    expect(exactVersion(undefined,record,2)).toBeUndefined()
  })
})
