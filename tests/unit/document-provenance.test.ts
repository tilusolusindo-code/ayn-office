import {describe,expect,it} from 'vitest'
import {sourceHistoryPath,exactSourceMetadata} from '../../apps/office/src/document-provenance'
import {documentHistory} from '../../packages/contracts/src/secretariat'

const endpoint='/api/v1/secretariat/mandat-uji/documents'
const id='4ac9b372-4d14-4ec4-8d0f-bb99b5b0e294'
const record=(version:number)=>({version,title:'Template sintetis '+version,status:'draft',createdAt:'2027-01-01T00:00:00.000Z'})

describe('provenance metadata template',()=>{
  it('uses the same collection history with an exclusive bound for the recorded version',()=>{
    expect(sourceHistoryPath(endpoint,{id,version:2})).toBe(endpoint+'/'+id+'/history?before=3')
    expect(sourceHistoryPath(endpoint,{id,version:Number.MAX_SAFE_INTEGER})).toBe(endpoint+'/'+id+'/history')
  })
  it('does not construct a path for invalid identifiers or versions',()=>{
    expect(sourceHistoryPath(endpoint,{id:'../unsafe',version:1})).toBeNull()
    expect(sourceHistoryPath(endpoint,{id,version:0})).toBeNull()
    expect(sourceHistoryPath(endpoint,{id,version:Number.MAX_SAFE_INTEGER+1})).toBeNull()
  })
  it('never substitutes another version and rejects duplicate exact matches',()=>{
    const page=(...versions:number[])=>documentHistory.parse({entries:versions.map(record),next:null})
    expect(exactSourceMetadata(page(3,2,1),2)?.title).toBe('Template sintetis 2')
    expect(exactSourceMetadata(page(3,1),2)).toBeUndefined()
    expect(exactSourceMetadata(page(2,2),2)).toBeUndefined()
    expect(exactSourceMetadata(undefined,2)).toBeUndefined()
  })
})
