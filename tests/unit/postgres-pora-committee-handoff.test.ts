import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {ACCEPT_INVITATION_PATH,SESSION_PATH,committeeDivisionsPage,committeeMembersPage,delegatedInvitationIssued} from '../../packages/contracts/src'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import type {PostgresStagingBindings} from '../../apps/api/src/postgres-staging'

it('hands off PORA participation to the inherited division without exposing the sibling roster',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000), expiry=now+3600
  const origin='https://pora-fixture.example.invalid'
  const event=crypto.randomUUID(),otherEvent=crypto.randomUUID(),program=crypto.randomUUID()
  const workspace='fixture-office'
  const tokens={lead:'1'.repeat(64),north:'2'.repeat(64),south:'3'.repeat(64)}
  type Existing=keyof typeof tokens
  type Actor=Existing|'member'
  const existing=Object.keys(tokens) as Existing[]
  const env:PostgresStagingBindings={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'synthetic-local'}}
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0018_pora_report_metadata',
      '0022_staging_request_scope','0023_staging_pora_scoped']){
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('${workspace}','Private fixture');
      INSERT INTO ayn_office.identities(subject,email,created_at)
        SELECT sub,sub||'@example.invalid',1 FROM unnest(ARRAY['owner','assistant','lead','north','south']) AS sub;
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('owner','owner','${workspace}','owner',NULL,1,${expiry}),
        ('assistant','assistant','${workspace}','assistant','owner',1,${expiry});
      INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ('${workspace}','${program}','Program sintetis','','owner','owner',1,1);
      INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,
        created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      SELECT '${workspace}',e,'${program}','Agenda sintetis','','Uji',${now*1000},${(now+1800)*1000},'owner','owner',1,1
        FROM unnest(ARRAY['${event}','${otherEvent}']) AS e;
      INSERT INTO ayn_office.pora_division_audit VALUES
        ('${workspace}','${event}','north',1,'owner',NULL,'Utara',1),
        ('${workspace}','${event}','south',1,'owner',NULL,'Selatan',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('lead','lead','${workspace}','${event}',NULL,'event_lead','assistant',1,${expiry}),
        ('north','north','${workspace}','${event}','north','division_lead','lead',1,${expiry}),
        ('south','south','${workspace}','${event}','south','division_lead','lead',1,${expiry});`)
    for(const actor of existing)await db.query(
      'INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,$3,$4)',
      [await hashToken(tokens[actor]),actor,now-1,expiry])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const worker=createPostgresStaging(async assertion=>
      assertion&&(assertion==='member'||existing.includes(assertion as Existing))
        ?{subject:assertion,email:assertion+'@example.invalid',expiresAt:expiry}:undefined,
    ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}))
    const send=(actor:Actor,path:string,method='GET',body?:unknown,cookie=actor==='member'?'':sessionCookie+'='+tokens[actor])=>
      worker.fetch(new Request(origin+path,{method,headers:{Origin:origin,'Cf-Access-Jwt-Assertion':actor,Cookie:cookie,
        ...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}),env)
    const committee=(mandate:string,eventId=event)=>'/api/v1/pora/'+mandate+'/events/'+eventId+'/committee'
    const roster=async(actor:Actor,mandate:string=actor,query='',cookie?:string)=>{
      const response=await send(actor,committee(mandate)+'/members'+query,'GET',undefined,cookie)
      expect(response.status).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      return committeeMembersPage.parse(await response.json()).entries
    }
    expect((await roster('lead')).map(x=>x.mandateId)).toEqual(['lead','north','south'])
    expect((await roster('north')).map(x=>x.mandateId)).toEqual(['north'])
    expect(await roster('north','north','?divisionId=south')).toEqual([])
    expect((await roster('south')).map(x=>x.mandateId)).toEqual(['south'])
    expect((await send('north',committee('lead')+'/members')).status).toBe(404)
    expect((await send('north',committee('north',otherEvent)+'/members')).status).toBe(404)

    expect((await send('north',committee('north')+'/divisions/south','PATCH',{name:'Sibuk',version:1})).status).toBe(404)
    expect((await send('lead',committee('lead')+'/divisions/north','PATCH',{name:'Utara koordinasi',version:1})).status).toBe(204)
    const ownDivisions=committeeDivisionsPage.parse(await (await send('north',committee('north')+'/divisions')).json())
    expect(ownDivisions).toEqual({canManage:false,invitationRole:'member',entries:[{id:'north',name:'Utara koordinasi',version:2}],next:null})
    const peerDivisions=committeeDivisionsPage.parse(await (await send('south',committee('south')+'/divisions')).json())
    expect(peerDivisions.entries).toEqual([{id:'south',name:'Selatan',version:1}])

    const inviteBody={email:'member@example.invalid',membershipExpiresAt:new Date((now+1200)*1000).toISOString(),divisionId:null}
    const invitationPath=committee('north')+'/invitations'
    expect((await send('north',invitationPath,'POST',{...inviteBody,divisionId:'south'})).status).toBe(400)
    const issued=await send('north',invitationPath,'POST',inviteBody)
    expect(issued.status).toBe(201)
    const grant=delegatedInvitationIssued.parse(await issued.json())
    expect((await send('south',ACCEPT_INVITATION_PATH,'POST',{token:grant.token})).status).toBe(403)
    expect((await send('member',ACCEPT_INVITATION_PATH,'POST',{token:grant.token})).status).toBe(204)
    const session=await send('member',SESSION_PATH,'POST')
    expect(session.status).toBe(204)
    const cookie=session.headers.get('Set-Cookie')?.split(';')[0]
    expect(cookie).toMatch(new RegExp('^'+sessionCookie+'='))
    expect((await roster('member',grant.id,'',cookie)).map(x=>[x.mandateId,x.divisionName])).toEqual([[grant.id,'Utara koordinasi']])
    expect((await roster('north')).map(x=>x.mandateId).sort()).toEqual([grant.id,'north'].sort())
    expect((await roster('lead')).map(x=>x.mandateId).sort()).toEqual([grant.id,'lead','north','south'].sort())
    expect((await roster('south')).map(x=>x.mandateId)).toEqual(['south'])
    expect(await roster('south','south','?divisionId=north')).toEqual([])

    await db.exec('RESET ROLE')
    expect((await db.query('SELECT parent_id,event_id,division_id FROM ayn_office.mandates WHERE id=$1',[grant.id])).rows)
      .toEqual([{parent_id:'north',event_id:event,division_id:'north'}])
    expect((await db.query('SELECT action,actor_subject FROM ayn_office.access_audit WHERE target_id=$1 ORDER BY id',[grant.id])).rows)
      .toEqual([{action:'invitation.issued',actor_subject:'north'},{action:'invitation.accepted',actor_subject:'member'}])
    expect((await db.query(`SELECT actor_mandate_id,version FROM ayn_office.pora_division_audit
      WHERE workspace_id=$1 AND event_id=$2 AND division_id='north' ORDER BY version`,[workspace,event])).rows)
      .toEqual([{actor_mandate_id:'owner',version:1},{actor_mandate_id:'lead',version:2}])
  }finally{await db.close()}
},60_000)
