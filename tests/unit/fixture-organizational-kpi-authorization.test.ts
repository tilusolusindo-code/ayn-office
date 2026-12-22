import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {makeFixtureOrganizationalKpiApp} from '../../apps/api/test-support/fixture-organizational-kpi-routes'

const origin='https://kpi-fixture.example.invalid'
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'kpi-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const office='fixture-office-reviewer',division='fixture-division-reviewer',outside='fixture-outside',member='fixture-member'
const users=[office,division,outside,member]
const officeMandate='fixture-office-review-mandate',divisionMandate='fixture-division-review-mandate'
const officeDefinition='fixture-office-output',divisionDefinition='fixture-division-delay'
const migrations=['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role','0022_staging_request_scope']
const token=(subject:string)=>(users.indexOf(subject)+1).toString(16).repeat(64)

it('authorizes only exact fixture reviewers and protects their provenance after native session or ancestry revocation',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000),end=now+4200
  try {
    for(const migration of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+migration+'.sql',import.meta.url),'utf8'))
    await db.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic office'),('fixture-other','Other fixture');
      INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-pora','Synthetic event'),
        ('fixture-office','fixture-pora-other','Another synthetic event');
      INSERT INTO ayn_office.access_divisions VALUES ('fixture-office','fixture-pora','fixture-records','Synthetic division'),
        ('fixture-office','fixture-pora-other','fixture-records','Same identifier on another event');
    `)
    for(const subject of [...users,'fixture-assistant','fixture-event-lead']){
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,subject+'@example.invalid'])
      if(users.includes(subject))await db.query(`
        INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)`,
      [await hashToken(token(subject)),subject,end])
    }
    await db.query(`
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at)
      VALUES
        ('fixture-office-review-mandate','fixture-office-reviewer','fixture-office',NULL,NULL,'owner',NULL,1,$1),
        ('fixture-outside-mandate','fixture-outside','fixture-other',NULL,NULL,'owner',NULL,1,$1),
        ('fixture-assistant-mandate','fixture-assistant','fixture-office',NULL,NULL,'assistant','fixture-office-review-mandate',1,$1),
        ('fixture-event-mandate','fixture-event-lead','fixture-office','fixture-pora',NULL,'event_lead','fixture-assistant-mandate',1,$1),
        ('fixture-event-other-mandate','fixture-event-lead','fixture-office','fixture-pora-other',NULL,'event_lead','fixture-assistant-mandate',1,$1),
        ('fixture-division-review-mandate','fixture-division-reviewer','fixture-office','fixture-pora','fixture-records','division_lead','fixture-event-mandate',1,$1),
        ('fixture-division-other-mandate','fixture-division-reviewer','fixture-office','fixture-pora-other','fixture-records','division_lead','fixture-event-other-mandate',1,$1),
        ('fixture-member-mandate','fixture-member','fixture-office','fixture-pora','fixture-records','member','fixture-division-review-mandate',1,$1)
      `,[end])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const make=(wrongEmail=false)=>makeFixtureOrganizationalKpiApp(async subject=>subject&&users.includes(subject)?
      {subject,email:(wrongEmail?outsiderEmail:subject+'@example.invalid'),expiresAt:end}:undefined,db)
    const outsiderEmail=outside+'@example.invalid'
    const app=make()
    const query=(subject:string,definition:string,mandate:string,opts:{
      workspace?:string; cookie?:string; extra?:string; mode?:string; method?:string; wrongEmail?:boolean;
    }={})=>(opts.wrongEmail?make(true):app).request(
      origin+'/fixture/kpi/'+(opts.workspace??'fixture-office')+'/'+definition+'?'+new URLSearchParams({mandateId:mandate})+(opts.extra??''),
      {method:opts.method??'GET',headers:{'Cf-Access-Jwt-Assertion':subject,Cookie:sessionCookie+'='+(opts.cookie??token(subject))}},
      {...env,APP_MODE:opts.mode??env.APP_MODE},
    )
    const workspace=await query(office,officeDefinition,officeMandate)
    expect(workspace.status).toBe(200)
    expect(workspace.headers.get('cache-control')).toBe('private, no-store')
    const result=await workspace.json()
    expect(result).toMatchObject({synthetic:true,observation:0,claim:'descriptive_indicator_not_causal_evidence',
      scope:{level:'workspace',workspaceId:'fixture-office'},
      evidence:{sourceId:'fixture-office-observations',sourceRevision:'fixture-office-r1',reviewerId:office},
    })
    expect(JSON.stringify(result)).not.toMatch(/fixture-division|fixture-pora|example\.invalid|review-mandate/)
    const scoped=await query(division,divisionDefinition,divisionMandate)
    expect(scoped.status).toBe(200)
    expect(await scoped.json()).toMatchObject({synthetic:true,observation:1000,
      scope:{level:'division',workspaceId:'fixture-office',divisionId:'fixture-records'},unit:'basis_points',
      evidence:{sourceId:'fixture-division-observations',sourceRevision:'fixture-division-r1',reviewerId:division},
    })

    for(const denied of [
      await query(outside,officeDefinition,officeMandate),
      await query(office,officeDefinition,officeMandate,{workspace:'fixture-other'}),
      await query(office,divisionDefinition,divisionMandate),
      await query(division,officeDefinition,officeMandate),
      await query(division,divisionDefinition,'fixture-division-other-mandate'),
      await query(member,divisionDefinition,'fixture-member-mandate'),
      await query(office,officeDefinition,officeMandate,{cookie:token(division)}),
      await query(office,officeDefinition,officeMandate,{wrongEmail:true}),
      await query(office,officeDefinition,officeMandate,{mode:'production'}),
      await query(office,officeDefinition,officeMandate,{method:'POST'}),
    ]) {
      expect(denied.status).toBe(404)
      expect(await denied.json()).toEqual({error:{code:'not_found'}})
    }
    expect((await query(office,officeDefinition,officeMandate,{cookie:'bad'})).status).toBe(401)
    expect((await query(office,officeDefinition,officeMandate,{extra:'&observation=100'})).status).toBe(400)
    expect((await query(office,officeDefinition,officeMandate,{extra:'&mandateId='+officeMandate})).status).toBe(400)

    // Fixture-admin only: even if the same reviewer/mandate ID remains valid,
    // changing the bound event while keeping the division ID must not expose the result.
    await db.exec('RESET ROLE')
    await db.query("UPDATE ayn_office.mandates SET event_id='fixture-pora-other',parent_id='fixture-event-other-mandate' WHERE id=$1",[divisionMandate])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await query(division,divisionDefinition,divisionMandate)).status).toBe(404)
    await db.exec('RESET ROLE')
    await db.query("UPDATE ayn_office.mandates SET event_id='fixture-pora',parent_id='fixture-event-mandate' WHERE id=$1",[divisionMandate])
    await db.query('UPDATE ayn_office.mandates SET revoked_at=$1 WHERE id=$2',[now,'fixture-event-mandate'])
    await db.query('UPDATE ayn_office.sessions SET revoked_at=$1 WHERE subject=$2',[now,office])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect((await query(division,divisionDefinition,divisionMandate)).status).toBe(404)
    expect((await query(office,officeDefinition,officeMandate)).status).toBe(404)
  } finally { await db.close() }
},45_000)
