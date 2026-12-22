import { expect, it, vi } from 'vitest'
import { googleCalendarPath, googleImportPage, googlePullResult } from '../../packages/contracts/src/index'
import { googleTokenVault } from '../../apps/api/src/google/crypto'
import { googleFixture, ownedCalendar } from '../support/google'
import { agendaFingerprint } from '../../apps/api/src/google/agenda-fingerprint'
import type { GoogleEvent } from '../../apps/api/src/google/client'
import { runAgendaSync } from '../../apps/api/src/sync/service'
import type { SyncJob } from '../../apps/api/src/sync/repository'
import { startAgendaHarness } from '../support/agenda'

const calendar={...ownedCalendar,id:'fixture-day@group.calendar.google.com'}

const root = googleCalendarPath('office') + '/changes'
const row = (id:string, overrides:Record<string,unknown> = {}) => ({
  id, etag:'"fixture-' + id + '"', summary:'Fixture ' + id, status:'confirmed', eventType:'default',
  start:{date:'2090-01-02'}, end:{date:'2090-01-04'}, ...overrides,
})

it('previews date-only events from one pinned Google page without importing or writing anything',async()=>{
  const mock=googleFixture('https://ayn-office.example.invalid',undefined,undefined,calendar)
  const fixture=await startAgendaHarness(mock.provider)
  const h={...fixture,...mock,bindings:{...fixture.bindings,...mock.bindings}}
  try {
    const user = await h.credentials('assistant')
    const outsider = await h.credentials('principal')
    const vault = await googleTokenVault(h.bindings.GOOGLE_TOKEN_KEY)
    await h.database.prepare(`INSERT INTO google_calendar_connections(
      subject,workspace_id,google_subject,google_email,refresh_sealed,calendar_id,calendar_name,created_at
    ) VALUES ('assistant','office','google-assistant','assistant@example.invalid',?,?,?,unixepoch())`).bind(
      await vault.seal('synthetic-refresh-all-day',['google-refresh','assistant','office']), calendar.id, calendar.name,
    ).run()
    const req=(path:string, method='POST',pin:string|null=calendar.id, actor=user, body?:unknown)=>
      h.app.request(h.origin + path,{method,headers:{Origin:h.origin,'Content-Type':'application/json',
        'Cf-Access-Jwt-Assertion':actor.jwt,Cookie:'__Host-ayn_session='+actor.token},
        body:body===undefined?undefined:JSON.stringify(body)}, {...h.bindings,GOOGLE_ALLOWED_CALENDAR_ID:pin??undefined})
    const opt = root + '/pull?previewAllDay=yes'
    expect((await req(opt+'&previewAllDay=yes')).status).toBe(400)
    expect((await req(opt,'POST',null)).status).toBe(400)
    expect((await req(opt,'POST','other-group@group.calendar.google.com')).status).toBe(404)
    expect((await req(opt,'POST',calendar.id,outsider)).status).toBe(404)
    expect(h.changeCalls).toHaveLength(0)

    const events = [
      row('multi-day'), row('one-day',{start:{date:'2090-01-01'},end:{date:'2090-01-02'}}),
      row('private',{visibility:'private',description:'Private notes'}), row('recurrent',{recurrence:['RRULE:FREQ=DAILY']}),
      row('managed',{extendedProperties:{private:{aynLink:'linked-event'}}}),
      row('ambiguous',{end:{date:'2090-01-04',dateTime:'2090-01-04T04:00:00Z'}}),
      row('invalid',{start:{date:'2090-02-30'},end:{date:'2090-03-04'}}),
      row('empty',{end:{date:'2090-01-02'}}), row('cancelled'), row('cancelled',{status:'cancelled'}),
      row('timed',{start:{dateTime:'2090-01-03T09:00:00Z'},end:{dateTime:'2090-01-03T10:00:00Z'}}),
    ]
    h.changePage(null,null,Response.json({items:events,nextSyncToken:'date-only-tested'}))
    const result=await req(opt)
    expect(result.status).toBe(200)
    expect(result.headers.get('Cache-Control')).toBe('no-store')
    expect(googlePullResult.parse(await result.json())).toEqual({status:'current',allDayPreview:[
      {title:'Fixture one-day',startDate:'2090-01-01',endDateExclusive:'2090-01-02'},
      {title:'Fixture multi-day',startDate:'2090-01-02',endDateExclusive:'2090-01-04'},
    ]})
    expect(h.changeCalls).toHaveLength(1)
    expect(h.changeCalls[0]?.get('fields')).toContain('start(dateTime,date)')
    expect(h.changeCalls[0]?.get('fields')).not.toMatch(/description|attendees/)
    const previews=googleImportPage.parse(await (await req(root,'GET')).json())
    expect(previews.entries.map(item=>item.id)).toEqual(['timed'])
    expect((await req(root+'/import','POST',calendar.id,user,{id:'multi-day',etag:'"fixture-multi-day"',consent:true})).status).toBe(409)
    expect(await h.database.prepare('SELECT COUNT(*) AS n FROM agenda_entries').first<number>('n')).toBe(0)
    await h.database.prepare('UPDATE google_calendar_pull SET next_at = 0').run()
    h.changePage('date-only-tested',null,Response.json({items:[row('next-private-view')],nextSyncToken:'date-only-next'}))
    expect(await (await req(root+'/pull')).json()).toEqual({status:'current'})
    expect(h.changeCalls).toHaveLength(2)
    expect(h.changeCalls[1]?.get('syncToken')).toBe('date-only-tested')
    expect(h.changeCalls[1]?.get('fields')).toBe(h.changeCalls[0]?.get('fields'))
    expect(h.eventWrites).toEqual([])
  }finally{
    await h.runtime.dispose()
  }
},45_000)

it('blocks both scheduled rewrites and cancellations if the managed remote now uses dates',async()=>{
  const tokenKey='A'.repeat(43)
  const settings={clientId:'test-client',secret:'test-secret',redirect:'https://synthetic.invalid/',tokenKey,allowedCalendarId:calendar.id}
  const refresh_sealed=await (await googleTokenVault(tokenKey)).seal('fixture-refresh',['google-refresh','actor','office'])
  const remote:GoogleEvent={id:'fixture-remote',etag:'"fixture-tag"',summary:'Fixture remote',status:'confirmed',
    start:{date:'2090-01-02'},end:{date:'2090-01-03'}}
  remote.extendedProperties={private:{aynLink:remote.id!,aynFingerprint:await agendaFingerprint(remote)}}
  const requests:string[]=[]
  const provider:typeof fetch=async(input,init)=>{
    const req=new Request(input,init)
    if(req.url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-only'})
    requests.push(req.method)
    expect(req.url.endsWith(encodeURIComponent(calendar.id)+'/events/fixture-remote')).toBe(true)
    if(req.method==='GET')return Response.json(remote)
    throw new Error('The Worker must not mutate date-only events')
  }
  for(const status of ['scheduled','cancelled'] as const){
    const job:SyncJob={workspace_id:'office',agenda_id:'fixture-agenda',subject:'actor',calendar_id:calendar.id,
      remote_id:'fixture-remote',request_meet:0,applied_version:1,accepted_fingerprint:null,version:2,title:'Changed title',
      starts_at:Date.parse('2090-01-02T09:00:00Z'),ends_at:Date.parse('2090-01-02T10:00:00Z'),
      status,refresh_sealed,generation:'fixture-generation'}
    const jobs={claim:vi.fn(async()=>({remote_id:job.remote_id})),load:vi.fn(async()=>job),
      finish:vi.fn(async()=>{}),cooldown:vi.fn(async()=>{}),release:vi.fn(async()=>{})}
    expect(await runAgendaSync(jobs,settings,provider)).toBe('processed')
    expect(jobs.release).toHaveBeenCalledWith(job.remote_id,expect.any(String),{error:'remote_conflict',blockedVersion:2})
    expect(jobs.finish).not.toHaveBeenCalled()
  }
  expect(requests).toEqual(['GET','GET'])
})
