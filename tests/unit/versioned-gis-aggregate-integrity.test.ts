import {expect,it} from 'vitest'
import type {QueryClient} from '../../apps/api/src/access/postgres-delegation'
import {fixtureAreaAggregateReleases} from '../../apps/api/src/gis/fixture-area-aggregate-release'
import {versionedGisAggregateResponse} from '../../packages/contracts/src/versioned-gis-fixture'

const selected={layer:'polling_places',releaseId:'fixture-release'} as const
const boundary={datasetId:'fixture-dapil',versionId:'fixture-v1',checksumSha256:'a'.repeat(64)}
const area1={areaId:'north',state:'suppressed',count:null} as const
const area2={areaId:'south',state:'not_supplied',count:null} as const
const screened={
  ...selected,boundary,synthetic:true,official:false,kind:'separate_area_aggregate',
  timezone:'Asia/Jakarta',policy:'fixture-suppress-below-10',unit:'places',coverage:'partial',
  period:{from:'2027-01-01',toExclusive:'2027-02-01'},
  source:{origin:'synthetic_fixture',usage:'fixture_only',dataset:'fixture-source',
    edition:'fixture-edition',attribution:'fixture-credit',publishedOn:'2027-02-01'},
  cells:[area1,area2],
}
const actor={identity:{subject:'fixture-user',email:'fixture@example.invalid',expiresAt:42},
  idHash:'1'.repeat(64),mandateId:'fixture-mandate',workspaceId:'fixture-office'}

function read(payload:unknown){
  const db:QueryClient={async query<Row>(sql:string,params?:Parameters<QueryClient['query']>[1]){
    expect(sql).toContain('s.workspace_id=a.workspace_id AND s.layer=$6 AND s.release_id=$7')
    expect(params).toEqual([actor.idHash,actor.identity.subject,actor.identity.email,actor.mandateId,
      actor.workspaceId,selected.layer,selected.releaseId])
    return {rows:[{screened:payload} as unknown as Row]}
  }}
  return fixtureAreaAggregateReleases(db).read(actor,selected)
}

it('publishes valid partial coverage without confusing suppression and missing cells',async()=>{
  const complete={...screened,coverage:'all_boundary_areas',
    cells:[area1,{areaId:'south',state:'provided',count:10}]}
  expect(await read(screened)).toEqual({status:'ok',aggregate:screened})
  expect(await read(complete)).toEqual({status:'ok',aggregate:complete})
})

it('withholds inconsistent screened payloads rather than substituting unscreened data',async()=>{
  for(const broken of [
    {...screened,cells:[area1,{...area2,areaId:'north'}]},
    {...screened,coverage:'all_boundary_areas'},
    {...screened,cells:[area1]},
    {...screened,unit:'people_count'},
    {...screened,cells:[area2,{areaId:'north',state:'provided',count:9}]},
    {...screened,cells:[area2,{areaId:'north',state:'provided',count:1_000_000_001}]},
  ]){
    expect(versionedGisAggregateResponse.safeParse(broken).success).toBe(false)
    expect(await read(broken)).toEqual({status:'not_available'})
  }
})

it('withholds valid-shaped receipts for a different release or layer',async()=>{
  for(const mismatch of [
    {...screened,releaseId:'fixture-other-release'},
    {...screened,layer:'registered_electors',unit:'people_count'},
  ]){
    expect(versionedGisAggregateResponse.safeParse(mismatch).success).toBe(true)
    expect(await read(mismatch)).toEqual({status:'not_available'})
  }
})
