import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import type {QueryClient} from '../../apps/api/src/access/postgres-delegation'
import {createFixtureWibScheduler} from '../../tools/release/rehearse-wib-scheduler'

const db=new PGlite()
beforeAll(async()=>{
  await db.exec(await readFile(new URL('../fixtures/wib-analytics-rehearsal.sql',import.meta.url),'utf8'))
},60_000)
afterAll(()=>db.close())

it('uses the original WIB tick, isolates a failed fixture and retries without duplicate publication',async()=>{
  const from=Date.parse('2026-12-30T17:00:00.000Z')
  const close=Date.parse('2026-12-31T17:00:00.000Z')
  const capture=Date.parse('2026-12-31T20:00:00.000Z')
  const publish=Date.parse('2026-12-31T23:00:00.000Z')
  const fixture=(name:string)=>({workspaceId:'fixture-'+name,metricVersion:'v1'})
  const alpha=fixture('alpha'), beta=fixture('beta')
  for(const item of [alpha,beta]){
    await db.query(`INSERT INTO ayn_analytics_rehearsal.source_manifests VALUES ($1,'2027-01-01',1,$2,$2,'["fixture-entry"]')`,
      [item.workspaceId,close])
    await db.query(`INSERT INTO ayn_analytics_rehearsal.source_agenda_rows VALUES ($1,'2027-01-01',1,'fixture-entry',$2,$3,'office','scheduled')`,
      [item.workspaceId,from,item===beta?publish+1:close])
  }
  await db.exec('SET ROLE ayn_analytics_rehearsal_writer')
  let fail=true
  const client:QueryClient={
    query<T>(sql:string,params?:unknown[]){
      if(fail&&params?.[0]===alpha.workspaceId&&sql.includes('WITH manifest')){
        fail=false
        return Promise.reject(new Error('synthetic driver failure not suitable for operator output'))
      }
      return db.query<T>(sql,params)
    },
  }
  const tick=createFixtureWibScheduler(client,[alpha,beta])
  await expect(tick({scheduledTime:capture-1,observedAt:capture})).rejects.toThrow('Unknown fixture schedule')
  expect(await tick({scheduledTime:capture,observedAt:capture})).toMatchObject({
    phase:'capture',businessDate:'2027-01-01',outcomes:[{...alpha,status:'failed'},{...beta,status:'waiting_for_source',missing:1}],
  })
  expect(await tick({scheduledTime:publish,observedAt:publish})).toMatchObject({
    phase:'publication',outcomes:[{...alpha,status:'waiting_for_snapshot',previousReportDate:null},
      {...beta,status:'waiting_for_snapshot',previousReportDate:null}],
  })
  expect(await tick({scheduledTime:capture,observedAt:publish+1})).toMatchObject({
    phase:'capture',businessDate:'2027-01-01',outcomes:[{...alpha,status:'captured'},{...beta,status:'captured'}],
  })
  for(const expected of ['published','replayed']){
    expect(await tick({scheduledTime:publish,observedAt:publish+2})).toMatchObject({
      phase:'publication',outcomes:[{...alpha,status:expected,report:{count:1}},{...beta,status:expected,report:{count:1}}],
    })
  }
  expect(await tick({scheduledTime:publish,observedAt:close+86_400_000})).toMatchObject({status:'expired',outcomes:[]})
  expect((await db.query('SELECT count(*)::int AS n FROM ayn_analytics_rehearsal.reports')).rows).toEqual([{n:2}])
},20_000)
