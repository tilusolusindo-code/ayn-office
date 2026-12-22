import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {teamMembersPage,teamPath,teamTasksPage} from '../../packages/contracts/src/team'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import type {PostgresStagingBindings} from '../../apps/api/src/postgres-staging'

it('coordinates two divisions from their common event mandate without handing private work to another division or event',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000), expiry=now+3600
  const origin='https://office-fixture.example.invalid'
  const env:PostgresStagingBindings={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'synthetic-local'}}
  const tokens={event:'1'.repeat(64),north:'2'.repeat(64),south:'3'.repeat(64),remote:'4'.repeat(64),outside:'5'.repeat(64)}
  type Actor=keyof typeof tokens
  const actors=Object.keys(tokens) as Actor[]
  try{
    // Fresh isolated database; use the same restricted native role and Worker routes as staging.
    for (const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0012_team_task_attachments',
      '0013_staging_attachments_role','0014_team_core','0016_team_collaboration','0018_pora_report_metadata',
      '0022_staging_request_scope','0023_staging_pora_scoped','0025_staging_team_scoped']) {
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic'),('fixture-outside','Separate');
      INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-day','Workshop'),
        ('fixture-office','fixture-other-event','Other event');
      INSERT INTO ayn_office.access_divisions(workspace_id,event_id,id,name) VALUES
        ('fixture-office','fixture-day','fixture-north','North'),
        ('fixture-office','fixture-day','fixture-south','South');
      INSERT INTO ayn_office.identities(subject,email,created_at)
      SELECT sub,sub||'@example.invalid',1 FROM unnest(ARRAY['owner','assistant','event','north','south','remote','outside']) AS sub;
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('owner','owner','fixture-office',NULL,NULL,'owner',NULL,1,${expiry}),
        ('assistant','assistant','fixture-office',NULL,NULL,'assistant','owner',1,${expiry}),
        ('event','event','fixture-office','fixture-day',NULL,'event_lead','assistant',1,${expiry}),
        ('north','north','fixture-office','fixture-day','fixture-north','division_lead','event',1,${expiry}),
        ('south','south','fixture-office','fixture-day','fixture-south','division_lead','event',1,${expiry}),
        ('remote','remote','fixture-office','fixture-other-event',NULL,'event_lead','assistant',1,${expiry}),
        ('outside','outside','fixture-outside',NULL,NULL,'owner',NULL,1,${expiry});`)
    for(const actor of actors)await db.query(
      'INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,$3,$4)',
      [await hashToken(tokens[actor]),actor,now-1,expiry])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const worker=createPostgresStaging(async assertion=>assertion!==undefined&&actors.includes(assertion as Actor)
      ?{subject:assertion,email:assertion+'@example.invalid',expiresAt:expiry}:undefined,
    ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}))
    const send=(actor:Actor,mandate:string,path:string,method='GET',body?:unknown)=>worker.fetch(
      new Request(origin+teamPath(mandate)+path,{method,headers:{
        Origin:origin,'Cf-Access-Jwt-Assertion':actor,Cookie:sessionCookie+'='+tokens[actor],
        ...(body===undefined?{}:{'Content-Type':'application/json'}),
      },body:body===undefined?undefined:JSON.stringify(body)}),env)
    const north={id:crypto.randomUUID(),assigneeMandateId:'north',title:'North synthetic task',description:'',
      dueAt:new Date((now+600)*1000).toISOString()}
    const south={...north,id:crypto.randomUUID(),assigneeMandateId:'south',title:'South synthetic task'}
    const tasks=(actor:Actor)=>send(actor,actor,'/tasks').then(async response=>{
      expect(response.status).toBe(200)
      return teamTasksPage.parse(await response.json()).entries
    })
    const memberResponse=await send('event','event','/members')
    expect(memberResponse.status).toBe(200)
    expect(teamMembersPage.parse(await memberResponse.json()).entries.map(x=>[x.mandateId,x.divisionName]))
      .toEqual([['north','North'],['south','South']])
    expect((await send('event','event','/tasks','POST',north)).status).toBe(201)
    expect((await send('event','event','/tasks','POST',south)).status).toBe(201)
    expect((await send('event','event','/tasks','POST',south)).status).toBe(200)
    const outOfScope={...north,id:crypto.randomUUID(),assigneeMandateId:'remote'}
    expect((await send('event','event','/tasks','POST',outOfScope)).status).toBe(404)
    expect((await tasks('event')).map(x=>x.id).sort()).toEqual([north.id,south.id].sort())
    expect((await tasks('north')).map(x=>x.id)).toEqual([north.id])
    expect((await tasks('south')).map(x=>x.id)).toEqual([south.id])
    expect(await tasks('remote')).toEqual([])
    expect(await tasks('outside')).toEqual([])
    expect((await send('north','event','/tasks')).status).toBe(404)
    const transition=(actor:Actor,task:string,version:number,status:string)=>
      send(actor,actor,'/tasks/'+task,'PATCH',{version,status})
    expect((await transition('north',south.id,1,'in_progress')).status).toBe(404)
    expect((await transition('south',north.id,1,'in_progress')).status).toBe(404)
    expect((await transition('remote',north.id,1,'in_progress')).status).toBe(404)
    expect((await transition('outside',north.id,1,'in_progress')).status).toBe(404)
    const item=crypto.randomUUID()
    const listPath='/tasks/'+north.id+'/checklist'
    expect((await send('event','event',listPath,'POST',{id:item,label:'Confirm synthetic materials',version:1})).status).toBe(201)
    expect((await transition('north',north.id,2,'in_progress')).status).toBe(204)
    expect((await transition('north',north.id,3,'submitted')).status).toBe(409)
    expect((await send('south','south',listPath+'/'+item,'PATCH',{action:'complete',version:3})).status).toBe(404)
    expect((await send('north','north',listPath+'/'+item,'PATCH',{action:'complete',version:3})).status).toBe(204)
    expect((await transition('north',north.id,4,'submitted')).status).toBe(204)
    expect((await transition('north',north.id,5,'completed')).status).toBe(409)
    expect((await transition('event',north.id,5,'completed')).status).toBe(204)
    expect((await transition('south',south.id,1,'in_progress')).status).toBe(204)
    expect((await transition('south',south.id,2,'submitted')).status).toBe(204)
    expect((await transition('event',south.id,3,'completed')).status).toBe(204)
    expect((await tasks('event')).map(x=>x.status)).toEqual(['completed','completed'])
    await expect(db.query('SELECT * FROM ayn_office.team_task_audit')).rejects.toMatchObject({code:'42501'})
    await db.exec('RESET ROLE')
    expect((await db.query(`SELECT actor_mandate_id,status FROM ayn_office.team_task_audit
      WHERE task_id=$1 ORDER BY version`,[north.id])).rows).toEqual([
      {actor_mandate_id:'event',status:'assigned'},{actor_mandate_id:'north',status:'in_progress'},
      {actor_mandate_id:'north',status:'submitted'},{actor_mandate_id:'event',status:'completed'},
    ])
    expect((await db.query(`SELECT actor_mandate_id,state FROM ayn_office.team_checklist_audit
      WHERE task_id=$1 ORDER BY version`,[north.id])).rows).toEqual([
      {actor_mandate_id:'event',state:'open'},{actor_mandate_id:'north',state:'done'},
    ])
    expect((await db.query(`SELECT recipient_mandate_id,kind FROM ayn_office.team_task_notifications
      WHERE task_id=$1 ORDER BY version`,[north.id])).rows).toEqual([
      {recipient_mandate_id:'north',kind:'task_assigned'},{recipient_mandate_id:'event',kind:'task_started'},
      {recipient_mandate_id:'event',kind:'task_submitted'},{recipient_mandate_id:'north',kind:'task_completed'},
    ])
  }finally{await db.close()}
},60_000)
