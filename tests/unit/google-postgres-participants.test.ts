import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect, it } from 'vitest'
import { agendaFingerprint } from '../../apps/api/src/google/agenda-fingerprint'
import type { GoogleEvent } from '../../apps/api/src/google/client'
import { googleTokenVault } from '../../apps/api/src/google/crypto'
import { postgresAgendaSyncJobs } from '../../apps/api/src/sync/postgres-outbox'
import { runAgendaSync } from '../../apps/api/src/sync/service'

it('leaves timed events with participants unchanged even on the pinned Google calendar', async()=>{
  const db=new PGlite()
  try {
    for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0006_google_oauth','0007_agenda_google_outbox','0008_google_reconciliation']) {
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    const now=Math.floor(Date.now()/1000)
    const startsAt=1925000000000
    const endsAt=startsAt+3600000
    const calendar='fixture@group.calendar.google.com'
    const settings={
      clientId:'synthetic-client',secret:'synthetic-only',redirect:'https://staging.example.invalid/',
      tokenKey:Buffer.alloc(32,19).toString('base64url'),allowedCalendarId:calendar,
    }
    const sealed=await (await googleTokenVault(settings.tokenKey)).seal('synthetic-refresh',['google-refresh','owner','office'])
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES('office','Synthetic');
      INSERT INTO ayn_office.identities VALUES('owner','owner@example.invalid',${now});
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES('mandate','owner','office','owner',${now-60},${now+3600});
      INSERT INTO ayn_office.agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,
        starts_at,ends_at,status,version,created_at,updated_at,updated_by)
        VALUES('office','event','owner','office','Original','','',${startsAt},${endsAt},'scheduled',1,${now},${now},'owner');`)
    await db.query(`INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,
      refresh_sealed,calendar_id,calendar_name,created_at)
      VALUES('owner','office','synthetic-google','owner@example.invalid',$1,$2,'Synthetic calendar',$3)`,[sealed,calendar,now])
    await db.exec(`INSERT INTO ayn_office.agenda_google_sync(workspace_id,agenda_id,subject,calendar_id,google_subject,generation,remote_id,request_meet)
      SELECT workspace_id,'event',subject,calendar_id,google_subject,sync_generation,'syncevent',0
      FROM ayn_office.google_calendar_connections WHERE subject='owner'`)
    const remote:GoogleEvent={
      id:'syncevent',etag:'"original"',status:'confirmed',summary:'Original',
      start:{dateTime:new Date(startsAt).toISOString()},end:{dateTime:new Date(endsAt).toISOString()},
      attendees:[{email:'synthetic-guest@example.invalid'}],
    }
    remote.extendedProperties={private:{aynLink:'syncevent',aynFingerprint:await agendaFingerprint(remote)}}
    const writes:Request[]=[]
    const mock:typeof fetch=async(input,init)=>{
      const request=new Request(input,init)
      const url=new URL(request.url)
      if (url.href==='https://oauth2.googleapis.com/token') return Response.json({access_token:'synthetic-access',expires_in:3600})
      expect(url.href.split('?')[0]).toBe('https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(calendar)+'/events/syncevent')
      if (request.method==='GET') return Response.json(remote)
      writes.push(request)
      return Response.json({id:remote.id,etag:'"new"'})
    }
    const tick=()=>runAgendaSync(postgresAgendaSyncJobs(db),settings,mock)
    const state=async()=> (await db.query(`SELECT applied_version::int,blocked_version::int,last_error
      FROM ayn_office.agenda_google_sync`)).rows[0]
    const update=(version:number,status:string)=>db.query(`UPDATE ayn_office.agenda_entries SET version=$1, status=$2,
      title='Revised' WHERE id='event'`,[version,status])

    await tick()
    expect(writes).toEqual([])
    expect(await state()).toEqual({applied_version:1,blocked_version:null,last_error:null})
    await update(2,'scheduled')
    await tick()
    expect(writes).toEqual([])
    expect(await state()).toEqual({applied_version:1,blocked_version:2,last_error:'remote_conflict'})
    delete remote.attendees
    remote.attendeesOmitted=true
    await update(3,'cancelled')
    await tick()
    expect(writes).toEqual([])
    expect(await state()).toEqual({applied_version:1,blocked_version:3,last_error:'remote_conflict'})
    delete remote.attendeesOmitted
    await update(4,'scheduled')
    await tick()
    expect(writes.map(request=>request.method)).toEqual(['PATCH'])
    expect(writes[0]?.headers.get('If-Match')).toBe('"original"')
    expect(new URL(writes[0]!.url).searchParams.get('sendUpdates')).toBe('none')
    expect(await state()).toEqual({applied_version:4,blocked_version:null,last_error:null})
  } finally { await db.close() }
},20_000)
