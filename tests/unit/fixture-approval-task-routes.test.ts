import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {fixtureApprovalTaskRoutes} from '../../apps/api/src/approvals/fixture-approval-task-routes'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import type {TransactionClient} from '../../apps/api/src/access/postgres-delegation'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'

it.each(['fixture','native'] as const)('%s persists a confirmed follow-up with atomic task audit and private immutable receipt',async mode=>{
  const nativeMode=mode==='native'
  const table=nativeMode?'ayn_office.approval_task_receipts':'ayn_workflow_rehearsal.approval_task_receipts'
  const workspace=nativeMode?'ordinary-office':'fixture-office'
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000),expiry=now+3600,origin='https://follow-up.example.invalid'
  const tokens={owner:'1'.repeat(64),assistant:'2'.repeat(64),other:'3'.repeat(64)}
  type Actor=keyof typeof tokens
  const source=crypto.randomUUID(),pending=crypto.randomUUID(),second=crypto.randomUUID()
  try {
    const files=['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
      '0011_staging_delegation_role','0012_team_task_attachments','0013_staging_attachments_role','0014_team_core',
      '0016_team_collaboration','0020_administrative_approvals','0022_staging_request_scope','0024_staging_approvals_scoped',
      '0025_staging_team_scoped',nativeMode?'0049_approval_task_follow_up':'proposals/approval_task_follow_up_fixture']
    for(const file of files)await db.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('${workspace}','Synthetic'),('fixture-other','Separate');
      INSERT INTO ayn_office.identities(subject,email,created_at)
      SELECT sub,sub||'@example.invalid',1 FROM unnest(ARRAY['owner','assistant','other']) AS sub;
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('owner','owner','${workspace}','owner',NULL,1,${expiry}),
        ('assistant','assistant','${workspace}','assistant','owner',1,${expiry}),
        ('other','other','fixture-other','owner',NULL,1,${expiry});`)
    for(const actor of Object.keys(tokens) as Actor[])await db.query(
      'INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,$3,$4)',
      [await hashToken(tokens[actor]),actor,now-1,expiry])
    for(const [key,status,version] of [[source,'approved',2],[pending,'pending',1],[second,'approved',2]] as const)await db.query(
      `INSERT INTO ayn_office.approval_requests(id,requester_mandate_id,reviewer_mandate_id,title,description,status,version,
          updated_by_mandate_id,created_at,updated_at)
        VALUES ($1,'assistant','owner','Private approval title','Private approval note',$2,$3,'owner',$4,$4)`,
      [key,status,version,now])
    const receiptPolicies=await db.query<{qual:string|null;with_check:string|null}>(`
      SELECT qual,with_check FROM pg_policies
      WHERE schemaname=$1 AND tablename='approval_task_receipts' ORDER BY policyname`,[table.split('.')[0]])
    expect(receiptPolicies.rows).toHaveLength(2)
    for(const policy of receiptPolicies.rows) expect(policy.qual??policy.with_check).toContain('approval_task_receipts.reviewer_id')
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const native={query:db.query.bind(db),transaction:db.transaction.bind(db)}
    const verify=async (actor?:string)=>actor&&Object.hasOwn(tokens,actor)?
      {subject:actor,email:actor+'@example.invalid',expiresAt:expiry}:undefined
    let rejectCommit=false
    const transaction:TransactionClient['transaction']=operation=>db.transaction(async tx=>{
      const result=await operation(tx)
      if(rejectCommit)throw new Error('Synthetic commit rejection')
      return result
    })
    const worker=createPostgresStaging(verify,()=>({...native,transaction,close:async()=>{}}))
    const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64),
      AYN_HYPERDRIVE:{connectionString:'postgres://fixture.invalid/local'},ENABLE_POSTGRES_STAGING_APPROVAL_FOLLOW_UP:'true'}
    const tasks=(actor:Actor,suffix='')=>worker.fetch(new Request(origin+'/api/v1/team/'+actor+'/tasks'+suffix,{
      headers:{'Cf-Access-Jwt-Assertion':actor,Cookie:sessionCookie+'='+tokens[actor]},
    }),env)
    const request=(actor:Actor,mandate:string,approval:string,input?:unknown,mode='development',enabled=true,site=origin)=>{
      const fixture=fixtureApprovalTaskRoutes(verify,(_env,m)=>scopePostgres(native,actor,tokens[actor],m))
      const request=new Request(origin+'/api/v1/approvals/'+mandate+'/'+approval+'/'+(nativeMode?'task-follow-up':'fixture-task-follow-up'),{
        method:input===undefined?'GET':'POST',headers:{Origin:site,'Content-Type':'application/json','Cf-Access-Jwt-Assertion':actor,
          Cookie:sessionCookie+'='+tokens[actor]},body:input===undefined?undefined:JSON.stringify(input),
      })
      const bindings={...env,APP_MODE:mode,ENABLE_POSTGRES_STAGING_APPROVAL_FOLLOW_UP:enabled?'true':undefined}
      return nativeMode?worker.fetch(request,bindings):fixture.fetch(request,bindings)
    }
    const input={confirm:true,id:crypto.randomUUID(),title:'Reviewed synthetic follow-up',dueAt:new Date((now+600)*1000).toISOString(),sourceVersion:2}
    expect((await request('owner','owner',source,{...input,confirm:false})).status).toBe(400)
    expect((await request('owner','owner',source,{...input,description:'Do not copy source content'})).status).toBe(400)
    expect((await request('owner','owner',source,input,'production')).status).toBe(nativeMode?503:404)
    expect((await request('owner','owner',source,input,'development',true,'https://other.example.invalid')).status).toBe(403)
    if(nativeMode){
      expect((await request('owner','owner',source,undefined,'development',false)).status).toBe(404)
      expect((await request('owner','owner',source,input,'development',false)).status).toBe(404)
      expect((await request('other','other',source)).status).toBe(404)
      expect((await request('assistant','assistant',source)).status).toBe(404)
      expect((await request('owner','owner',pending)).status).toBe(404)
      expect(await (await request('owner','owner',source)).json()).toEqual({state:'ready',sourceVersion:2})
      const rolledBack={...input,id:crypto.randomUUID()}
      rejectCommit=true
      expect((await request('owner','owner',second,rolledBack)).status).toBe(503)
      rejectCommit=false
      expect(await (await request('owner','owner',second)).json()).toEqual({state:'ready',sourceVersion:2})
      expect(await (await tasks('assistant')).json()).toMatchObject({entries:[]})
    }
    expect((await request('other','owner',source,input)).status).toBe(404)
    expect((await request('assistant','assistant',source,input)).status).toBe(404)
    expect((await request('owner','owner',pending,{...input,sourceVersion:1})).status).toBe(409)
    expect((await request('owner','owner',source,{...input,sourceVersion:1})).status).toBe(409)
    const successful=await request('owner','owner',source,input)
    expect(successful.status).toBe(201)
    expect(await successful.json()).toEqual({id:input.id})
    expect((await request('owner','owner',source,input)).status).toBe(200)
    if(nativeMode){
      expect(await (await request('owner','owner',source)).json()).toEqual({state:'created',sourceVersion:2,taskId:input.id})
      expect(await (await tasks('assistant')).json()).toMatchObject({entries:[{id:input.id,title:input.title,description:''}]})
      expect(await (await tasks('other')).json()).toMatchObject({entries:[]})
      expect(await (await tasks('assistant','/'+input.id)).json()).toMatchObject({id:input.id,title:input.title,description:''})
      expect((await tasks('other','/'+input.id)).status).toBe(404)
      expect((await tasks('owner','/'+input.id+'?mandateId=assistant')).status).toBe(400)
    }
    expect((await request('owner','owner',source,{...input,title:'Changed'})).status).toBe(409)
    expect((await request('owner','owner',source,{...input,id:crypto.randomUUID()})).status).toBe(409)
    expect((await request('owner','owner',second,input)).status).toBe(409)
    await expect(db.query(`DELETE FROM ${table}`)).rejects.toMatchObject({code:'42501'})
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT id,title,description,assignee_mandate_id FROM ayn_office.team_tasks')).rows).toEqual([
      {id:input.id,title:input.title,description:'',assignee_mandate_id:'assistant'},
    ])
    expect((await db.query(`SELECT approval_id,task_id,reviewer_id,source_version FROM ${table}`)).rows)
      .toEqual([{approval_id:source,task_id:input.id,reviewer_id:'owner',source_version:2}])
    expect((await db.query('SELECT status,actor_mandate_id FROM ayn_office.team_task_audit')).rows).toEqual([{status:'assigned',actor_mandate_id:'owner'}])
    if(nativeMode){
      // Model an out-of-scope reassignment in this disposable fixture, preserving the original approval route.
      await db.query("UPDATE ayn_office.team_tasks SET assignee_mandate_id='other' WHERE id=$1",[input.id])
      await db.exec('SET ROLE ayn_staging_iam_agenda')
      expect(await (await request('owner','owner',source)).json()).toEqual({state:'created',sourceVersion:2})
      expect((await tasks('owner','/'+input.id)).status).toBe(404)
      await db.exec('RESET ROLE')
    }
    await db.query('UPDATE ayn_office.sessions SET revoked_at=$1 WHERE subject=$2',[now,'owner'])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await request('owner','owner',source,input)).status).toBe(404)
  }finally{await db.close()}
},45_000)
