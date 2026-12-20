import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {fixtureApprovalTaskRoutes} from '../../apps/api/src/approvals/fixture-approval-task-routes'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'

it('creates one explicitly confirmed follow-up from an approved fixture, with native task audit and private immutable receipt',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000),expiry=now+3600,origin='https://follow-up.example.invalid'
  const tokens={owner:'1'.repeat(64),assistant:'2'.repeat(64),other:'3'.repeat(64)}
  type Actor=keyof typeof tokens
  const source=crypto.randomUUID(),pending=crypto.randomUUID(),second=crypto.randomUUID()
  try {
    const files=['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
      '0011_staging_delegation_role','0012_team_task_attachments','0013_staging_attachments_role','0014_team_core',
      '0016_team_collaboration','0020_administrative_approvals','0022_staging_request_scope','0024_staging_approvals_scoped',
      '0025_staging_team_scoped','proposals/approval_task_follow_up_fixture']
    for(const file of files)await db.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic'),('fixture-other','Separate');
      INSERT INTO ayn_office.identities(subject,email,created_at)
      SELECT sub,sub||'@example.invalid',1 FROM unnest(ARRAY['owner','assistant','other']) AS sub;
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('owner','owner','fixture-office','owner',NULL,1,${expiry}),
        ('assistant','assistant','fixture-office','assistant','owner',1,${expiry}),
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
      WHERE schemaname='ayn_workflow_rehearsal' AND tablename='approval_task_receipts' ORDER BY policyname`)
    expect(receiptPolicies.rows).toHaveLength(2)
    for(const policy of receiptPolicies.rows) expect(policy.qual??policy.with_check).toContain('approval_task_receipts.reviewer_id')
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const native={query:db.query.bind(db),transaction:db.transaction.bind(db)}
    const request=(actor:Actor,mandate:string,approval:string,input:unknown,mode='development')=>{
      const app=fixtureApprovalTaskRoutes(async assertion=>assertion===actor?
        {subject:actor,email:actor+'@example.invalid',expiresAt:expiry}:undefined,
        (_env,m)=>scopePostgres(native,actor,tokens[actor],m))
      return app.request(origin+'/api/v1/approvals/'+mandate+'/'+approval+'/fixture-task-follow-up',{
        method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Cf-Access-Jwt-Assertion':actor,
          Cookie:sessionCookie+'='+tokens[actor]},body:JSON.stringify(input),
      },{APP_MODE:mode,ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)})
    }
    const input={confirm:true,id:crypto.randomUUID(),title:'Reviewed synthetic follow-up',dueAt:new Date((now+600)*1000).toISOString(),sourceVersion:2}
    expect((await request('owner','owner',source,{...input,confirm:false})).status).toBe(400)
    expect((await request('owner','owner',source,{...input,description:'Do not copy source content'})).status).toBe(400)
    expect((await request('owner','owner',source,input,'production')).status).toBe(404)
    expect((await request('other','owner',source,input)).status).toBe(404)
    expect((await request('assistant','assistant',source,input)).status).toBe(404)
    expect((await request('owner','owner',pending,{...input,sourceVersion:1})).status).toBe(409)
    expect((await request('owner','owner',source,{...input,sourceVersion:1})).status).toBe(409)
    const successful=await request('owner','owner',source,input)
    expect(successful.status).toBe(201)
    expect(await successful.json()).toEqual({id:input.id})
    expect((await request('owner','owner',source,input)).status).toBe(200)
    expect((await request('owner','owner',source,{...input,title:'Changed'})).status).toBe(409)
    expect((await request('owner','owner',source,{...input,id:crypto.randomUUID()})).status).toBe(409)
    expect((await request('owner','owner',second,input)).status).toBe(409)
    await expect(db.query('DELETE FROM ayn_workflow_rehearsal.approval_task_receipts')).rejects.toMatchObject({code:'42501'})
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT id,title,description,assignee_mandate_id FROM ayn_office.team_tasks')).rows).toEqual([
      {id:input.id,title:input.title,description:'',assignee_mandate_id:'assistant'},
    ])
    expect((await db.query('SELECT approval_id,task_id,reviewer_id,source_version FROM ayn_workflow_rehearsal.approval_task_receipts')).rows)
      .toEqual([{approval_id:source,task_id:input.id,reviewer_id:'owner',source_version:2}])
    expect((await db.query('SELECT status,actor_mandate_id FROM ayn_office.team_task_audit')).rows).toEqual([{status:'assigned',actor_mandate_id:'owner'}])
    await db.query('UPDATE ayn_office.sessions SET revoked_at=$1 WHERE subject=$2',[now,'owner'])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await request('owner','owner',source,input)).status).toBe(404)
  }finally{await db.close()}
},45_000)
