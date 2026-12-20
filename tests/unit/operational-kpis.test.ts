import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {executiveBriefingRoutes} from '../../apps/api/src/analytics/executive-briefing-routes'
import {divisionOperationalKpiResponse,operationalKpiResponse} from '../../packages/contracts/src/operational-kpis'
import {hashToken} from '../../apps/api/src/access/repository'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {at,env,expiresAt,origin,people,seedExecutiveBriefingFixture,token} from '../support/executive-briefing-fixture'
import type {Person} from '../support/executive-briefing-fixture'

it('counts six authorized repositories over one WIB interval without converting unavailable sources into zero',async()=>{
  const db=new PGlite()
  try {
    await seedExecutiveBriefingFixture(db)
    const app=executiveBriefingRoutes(async who=>who&&(Object.hasOwn(people,who)||who==='kpi-lead')
      ? {subject:who,email:who+'@example.invalid',expiresAt}:undefined,()=>db,()=>at)
    const call=(who:Person='owner',workspace='fixture-office',mandate='fixture-'+who,enabled=true,
      query='from=2026-12-20&toExclusive=2026-12-21')=>app.request(
      origin+'/api/v1/workspaces/'+workspace+'/analytics/operational-kpis?mandateId='+mandate+'&'+query,
      {headers:{'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(who)}},
      {...env,ENABLE_POSTGRES_STAGING_V33:enabled?'true':undefined},
    )
    const missing=await call()
    expect(missing.status).toBe(200)
    const first=operationalKpiResponse.parse(await missing.json())
    expect(first.metrics.map(x=>[x.id,x.state,x.value])).toEqual([
      ['agenda','observed',33],['tasks','observed',0],['pora','observed',0],
      ['campaign','unavailable',null],['finance','unavailable',null],['secretariat','unavailable',null],
    ])
    await db.exec('RESET ROLE')
    for(const name of ['0026_finance_cash_ledger','0031_secretariat_letters','0038_campaign_register_runtime'])
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    await db.exec(`
      UPDATE ayn_office.team_tasks SET created_at=${at/1000},due_at=${at/1000+1000} WHERE id='task-completed';
      INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ('fixture-office','kpi-program','Synthetic hidden name','','fixture-owner','fixture-owner',1,1);
      INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,status,
        created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ('fixture-office','kpi-pora-event','kpi-program','Synthetic hidden name','','',${at},${at+1},'completed','fixture-owner','fixture-owner',1,1);
      INSERT INTO ayn_office.campaign_registers(workspace_id,id,event_id,name,created_by_mandate_id)
        VALUES ('fixture-office','10000000-0000-0000-0000-000000000001','kpi-pora-event','Synthetic hidden name','fixture-owner');
      INSERT INTO ayn_office.campaign_register_plans
        VALUES ('fixture-office','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','activity',
          'Synthetic hidden name',${at-1},${at});
      INSERT INTO ayn_office.campaign_register_audit(workspace_id,campaign_id,entry_id,request_id,actor_mandate_id,actor_subject,version,action,payload,occurred_at_ms)
        VALUES ('fixture-office','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',
          'fixture-owner','owner',2,'complete','{}',${at});
      INSERT INTO ayn_office.finance_entries(workspace_id,id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,status,updated_at)
        VALUES ('fixture-office','kpi-finance','income',123456,'2026-12-20','Synthetic hidden name','fixture-owner','fixture-owner','approved',1),
        ('fixture-office','unposted','income',98765,'2026-12-20','Synthetic hidden name','fixture-owner','fixture-owner','pending',1);
      INSERT INTO ayn_office.secretariat_letters(workspace_id,id,direction,reference,letter_date,counterparty,subject,summary,created_by,updated_by)
        VALUES ('fixture-office','kpi-letter','incoming','private-reference','2026-12-20','Synthetic hidden name','Synthetic hidden name','','fixture-owner','fixture-owner'),
        ('fixture-office','not-this-period','outgoing','exclusive-end','2026-12-21','Synthetic hidden name','Synthetic hidden name','','fixture-owner','fixture-owner');
      SET ROLE ayn_staging_iam_agenda;
    `)
    const owner=await call()
    expect(owner.status).toBe(200)
    expect(owner.headers.get('cache-control')).toBe('private, no-store')
    const raw=await owner.text()
    expect(raw).not.toMatch(/123456|private-reference|Synthetic hidden name|fixture-owner|example.invalid|kpi-letter/)
    const scoped=operationalKpiResponse.parse(JSON.parse(raw))
    expect(scoped).toMatchObject({timezone:'Asia/Jakarta',from:'2026-12-20',toExclusive:'2026-12-21',
      observedAt:'2026-12-19T17:00:00.000Z',history:'not_attested_and_no_snapshot',rollup:'independent_counts_do_not_sum'})
    expect(scoped.metrics.map(x=>[x.id,x.state,x.value])).toEqual([
      ['agenda','observed',33],['tasks','observed',1],['pora','observed',1],
      ['campaign','observed',1],['finance','observed',1],['secretariat','observed',1],
    ])
    const pa=operationalKpiResponse.parse(await (await call('assistant')).json())
    expect(pa.metrics.find(x=>x.id==='tasks')).toMatchObject({state:'observed',value:0})
    expect(pa.metrics.find(x=>x.id==='finance')).toMatchObject({state:'restricted',value:null})
    expect((await call('lead')).status).toBe(404)
    expect((await call('owner','fixture-other')).status).toBe(404)
    expect((await call('revoked')).status).toBe(404)
    expect((await call('owner','fixture-office','fixture-owner',false)).status).toBe(404)
    expect((await call('owner','fixture-office','fixture-owner',true,'from=2026-11-01&toExclusive=2026-12-21')).status).toBe(400)
    expect((await call('owner','fixture-office','fixture-owner',true,'from=2026-12-20&from=2026-12-20&toExclusive=2026-12-21')).status).toBe(400)

    await db.exec(`
      RESET ROLE;
      INSERT INTO ayn_office.access_divisions VALUES
        ('fixture-office','fixture-event','kpi-division','Synthetic hidden name'),
        ('fixture-office','fixture-event','foreign-division','Synthetic hidden name'),
        ('fixture-office','kpi-pora-event','kpi-division','Same ID other event');
      INSERT INTO ayn_office.identities VALUES ('kpi-lead','kpi-lead@example.invalid',1),
        ('kpi-member','kpi-member@example.invalid',1),('kpi-sibling','kpi-sibling@example.invalid',1),
        ('kpi-other-event','kpi-other-event@example.invalid',1),('kpi-other-event-lead','kpi-other-event-lead@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('kpi-lead-md','kpi-lead','fixture-office','fixture-event','kpi-division','division_lead','fixture-lead',1,${expiresAt}),
        ('kpi-member-md','kpi-member','fixture-office','fixture-event','kpi-division','member','kpi-lead-md',1,${expiresAt}),
        ('kpi-sibling-md','kpi-sibling','fixture-office','fixture-event','foreign-division','division_lead','fixture-lead',1,${expiresAt}),
        ('kpi-other-event-head','kpi-other-event-lead','fixture-office','kpi-pora-event',NULL,'event_lead','fixture-assistant',1,${expiresAt}),
        ('kpi-other-event-md','kpi-other-event','fixture-office','kpi-pora-event','kpi-division','division_lead','kpi-other-event-head',1,${expiresAt});
      INSERT INTO ayn_office.team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,status,created_at)
       SELECT 'kpi-private-task-'||m,m,m,m,'Sensitive task title','',${at/1000+10},'completed',${at/1000}
       FROM unnest(ARRAY['kpi-lead-md','kpi-member-md','kpi-sibling-md','kpi-other-event-md']) m;
    `)
    const divisionToken='a'.repeat(64)
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [await hashToken(divisionToken),'kpi-lead',expiresAt])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const divisionRead=(mandate:string,subject='kpi-lead',cookie=divisionToken)=>app.request(
      origin+'/api/v1/workspaces/fixture-office/analytics/division-operational-kpis?mandateId='+mandate+'&from=2026-12-20&toExclusive=2026-12-21',
      {headers:{'Cf-Access-Jwt-Assertion':subject,Cookie:sessionCookie+'='+cookie}},
      {...env,ENABLE_POSTGRES_STAGING_V33:'true'},
    )
    const reply=await divisionRead('kpi-lead-md')
    expect(reply.status).toBe(200)
    const divisionRaw=await reply.text()
    expect(divisionRaw).not.toMatch(/kpi-lead|kpi-division|fixture-event|Sensitive task title|finance|secretariat/)
    expect(divisionOperationalKpiResponse.parse(JSON.parse(divisionRaw))).toMatchObject({
      mandateScope:'selected_event_division_task_assignments',metrics:[{id:'tasks',state:'observed',value:2}],
    })
    expect((await divisionRead('kpi-sibling-md')).status).toBe(404)
    expect((await divisionRead('kpi-other-event-md')).status).toBe(404)
    expect((await divisionRead('fixture-owner','owner',token('owner'))).status).toBe(404)
    expect((await divisionRead('fixture-lead','lead',token('lead'))).status).toBe(404)

    // Without the source's ordinary grant, its metric becomes unavailable while other evidence stays intact.
    await db.exec('RESET ROLE; REVOKE SELECT ON ayn_office.secretariat_letters FROM ayn_staging_iam_agenda; SET ROLE ayn_staging_iam_agenda')
    const reduced=operationalKpiResponse.parse(await (await call()).json())
    expect(reduced.metrics.find(x=>x.id==='secretariat')).toMatchObject({state:'unavailable',value:null})
    expect(reduced.metrics.slice(0,5)).toEqual(scoped.metrics.slice(0,5))
  } finally {await db.close()}
},75_000)
