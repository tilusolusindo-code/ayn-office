import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {googleAllDayImportRehearsal} from '../../apps/api/src/google/all-day-import-rehearsal'
import {sessionCookie} from '../../apps/api/src/access/auth'

const calendar='synthetic-all-day@group.calendar.google.com'
const candidate='cd100000-0000-4000-8000-000000000001'
const revision='cd100000-0000-4000-8000-000000000002'
const expiredCandidate='cd100000-0000-4000-8000-000000000004'
const nextRevision='cd100000-0000-4000-8000-000000000003'
const workspace='fixture-day-office'
const outsider='fixture-other-office'
const token=(who:string)=>(who==='owner'?'a':who==='pa'?'b':'c').repeat(64)
const mandate=(who:string)=>'fixture-mandate-'+who
const email=(who:string)=>who+'@example.invalid'
const origin='http://localhost:4001'
const bindings={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}

it('persists a consented date-only entry once, leaves the source immutable, and enforces the scope under a restricted role',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000)
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0006_google_oauth',
      '0007_agenda_google_outbox','0008_google_reconciliation','0009_staging_iam_agenda_role',
      '0010_staging_google_role','0022_staging_request_scope','proposals/google_all_day_permanent']){
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.query("INSERT INTO ayn_office.workspaces VALUES($1,'Fixture day office'),($2,'Other fixture')",[workspace,outsider])
    for(const who of ['owner','pa','foreign']){
      await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[who,email(who)])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
        [createHash('sha256').update(token(who)).digest('hex'),who,now+3600])
      await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES($1,$2,$3,$4,$5,1,$6)`,[mandate(who),who,who==='foreign'?outsider:workspace,
        who==='pa'?'assistant':'owner',who==='pa'?mandate('owner'):null,now+3600])
    }
    await db.query(`INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,
      refresh_sealed,calendar_id,calendar_name,sync_generation,created_at)
      VALUES('owner',$1,'fixture-google-subject','synthetic@example.invalid','never-used',$2,'Synthetic','gen-one',1)`,
      [workspace,calendar])
    await db.query(`INSERT INTO ayn_office.google_calendar_pull(subject,calendar_id,generation)
      VALUES('owner',$1,'gen-one')`,[calendar])
    await db.query(`INSERT INTO ayn_office.google_all_day_candidates(id,revision,workspace_id,subject,google_subject,
      calendar_id,generation,event_id,title,starts_on,ends_before)
      VALUES($1,$2,$3,'owner','fixture-google-subject',$4,'gen-one','raw-private-provider-event',
      'Rapat sintetis','2090-12-31','2091-01-02')`,[candidate,revision,workspace,calendar])
    await db.query(`INSERT INTO ayn_office.google_all_day_candidates(id,revision,workspace_id,subject,google_subject,
      calendar_id,generation,event_id,title,starts_on,ends_before,observed_at,expires_at)
      VALUES($1,$2,$3,'owner','fixture-google-subject',$4,'gen-one','expired-event',
      'Do not expose expired title','2090-12-31','2091-01-02',
      statement_timestamp()-interval '20 minutes',statement_timestamp()-interval '5 minutes')`,
      [expiredCandidate,revision,workspace,calendar])
    await db.exec('SET ROLE ayn_calendar_day_rehearsal')
    await expect(db.query('SELECT title FROM ayn_office.google_all_day_candidates')).rejects.toMatchObject({code:'42501'})
    await expect(db.query('SELECT * FROM ayn_office.google_calendar_connections')).rejects.toMatchObject({code:'42501'})
    await expect(db.query('DELETE FROM ayn_office.google_all_day_office_entries')).rejects.toMatchObject({code:'42501'})
    const router=googleAllDayImportRehearsal(async value=>['owner','pa','foreign'].includes(value??'')
      ?{subject:value!,email:email(value!),expiresAt:now+3600}:undefined,()=>db,()=>calendar)
    const cmd={mandateId:mandate('owner'),candidateId:candidate,revision,consent:true}
    const req=(path:string,who='owner',options:{workspace?:string;body?:unknown;origin?:string;mode?:string}={})=>
      router.request((options.origin??origin)+'/api/v1/workspaces/'+(options.workspace??workspace)+'/integrations/google/all-day/'+path,{
        method:options.body===undefined?'GET':'POST',
        headers:{'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who),
          'Content-Type':'application/json',Origin:origin},
        body:options.body===undefined?undefined:JSON.stringify(options.body),
      },{...bindings,APP_MODE:options.mode??'development'})
    const preview=await req('candidates?mandateId='+mandate('owner'))
    expect(preview.status).toBe(200)
    expect(preview.headers.get('Cache-Control')).toBe('no-store')
    const page={id:candidate,revision,title:'Rapat sintetis',startDate:'2090-12-31',endDateExclusive:'2091-01-02'}
    expect(await preview.json()).toEqual({entries:[page],truncated:false})
    expect((await req('candidates?mandateId='+mandate('owner'),'owner',{origin:'https://not-loopback.invalid'})).status).toBe(404)
    expect((await req('candidates?mandateId='+mandate('owner'),'owner',{mode:'staging'})).status).toBe(404)
    expect((await req('candidates?mandateId='+mandate('owner'),'foreign')).status).toBe(404)
    expect(await (await req('candidates?mandateId='+mandate('pa'),'pa')).json()).toEqual({entries:[],truncated:false})
    expect((await req('imports','owner',{body:{...cmd,consent:false}})).status).toBe(400)
    expect((await req('imports','owner',{body:{...cmd,title:'Fake from browser'}})).status).toBe(400)
    expect((await req('imports','pa',{body:{...cmd,mandateId:mandate('pa')}})).status).toBe(409)
    expect((await req('imports','owner',{body:{...cmd,revision:nextRevision}})).status).toBe(409)

    expect((await req('imports','owner',{body:{...cmd,candidateId:expiredCandidate}})).status).toBe(409)

    const results=await Promise.all([req('imports','owner',{body:cmd}),req('imports','owner',{body:cmd})])
    expect(results.map(x=>x.status).sort()).toEqual([200,201])
    const copies=await Promise.all(results.map(x=>x.json()))
    expect(copies[0]).toEqual(copies[1])
    const entry={id:expect.any(String),title:'Rapat sintetis',startDate:'2090-12-31',endDateExclusive:'2091-01-02'}
    expect(copies[0]).toEqual(entry)
    const read=(who:string,startDate:string,endDateExclusive:string,space=workspace)=>
      req('imports?mandateId='+mandate(who)+'&startDate='+startDate+'&endDateExclusive='+endDateExclusive,who,{workspace:space})
    expect(await (await read('pa','2091-01-01','2091-01-02')).json()).toEqual({entries:[entry],truncated:false})
    expect(await (await read('owner','2091-01-02','2091-01-03')).json()).toEqual({entries:[],truncated:false})
    expect((await read('owner','2090-01-01','2091-01-01')).status).toBe(400)
    expect((await read('foreign','2091-01-01','2091-01-02')).status).toBe(404)
    expect(await (await read('foreign','2091-01-01','2091-01-02',outsider)).json()).toEqual({entries:[],truncated:false})
    expect(await (await req('candidates?mandateId='+mandate('owner'))).json()).toEqual({entries:[],truncated:false})

    await db.exec('RESET ROLE')
    await db.query(`UPDATE ayn_office.google_all_day_candidates SET revision=$1,title='Unadopted revision' WHERE id=$2`,[nextRevision,candidate])
    await db.exec('SET ROLE ayn_calendar_day_rehearsal')
    expect((await req('imports','owner',{body:{...cmd,revision:nextRevision}})).status).toBe(409)
    await db.exec('RESET ROLE')
    await db.exec("UPDATE ayn_office.google_calendar_connections SET revoking=1 WHERE subject='owner'")
    await db.exec('SET ROLE ayn_calendar_day_rehearsal')
    expect((await req('imports','owner',{body:cmd})).status).toBe(409)
    expect(await (await read('owner','2091-01-01','2091-01-02')).json()).toEqual({entries:[entry],truncated:false})
    await db.exec('RESET ROLE')
    expect((await db.query(`SELECT count(*)::int AS n FROM ayn_office.google_all_day_office_entries
      WHERE imported_by='owner' AND imported_mandate_id=$1 AND source_revision=$2`,[mandate('owner'),revision])).rows).toEqual([{n:1}])
    expect((await db.query('SELECT count(*)::int AS n FROM ayn_office.agenda_entries')).rows).toEqual([{n:0}])
    await db.query("UPDATE ayn_office.sessions SET revoked_at=$1 WHERE subject='owner'",[now])
    await db.exec('SET ROLE ayn_calendar_day_rehearsal')
    expect((await read('owner','2091-01-01','2091-01-02')).status).toBe(404)
  }finally{
    await db.close()
  }
},45_000)
