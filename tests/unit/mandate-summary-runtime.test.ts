import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {delegatedMandateList} from '../../packages/contracts/src/delegation'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {delegationRoutes} from '../../apps/api/src/access/delegation-routes'
import {postgresDelegation} from '../../apps/api/src/access/postgres-delegation'
import {postgresSessions} from '../../apps/api/src/access/postgres-sessions'
import {hashToken} from '../../apps/api/src/access/repository'
import {scopePostgres} from '../../apps/api/src/postgres/request-scope'

it('counts all authorized direct active mandates before pagination, excluding other workspaces and descendants',async()=>{
  const pg = new PGlite()
  const second = Math.floor(Date.now()/1000)
  const day = 86_400
  const owner={subject:'fixture-owner',email:'fixture-owner@example.invalid',expiresAt:second+3600}
  const token='1'.repeat(64)
  try {
    for(const file of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0022_staging_request_scope']) {
      await pg.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
    }
    await pg.exec(`CREATE OR REPLACE FUNCTION ayn_office.epoch_seconds() RETURNS bigint
      LANGUAGE sql STABLE AS $$ SELECT ${second}::bigint $$;
      INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Private fixture'),('fixture-other','Other');
      INSERT INTO ayn_office.identities VALUES ('fixture-owner','fixture-owner@example.invalid',1),
        ('fixture-hidden','fixture-hidden@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('fixture-root','fixture-owner','fixture-office','owner',NULL,1,${second+60*day}),
        ('fixture-other-root','fixture-hidden','fixture-other','owner',NULL,1,${second+60*day});
      INSERT INTO ayn_office.identities
      SELECT 'fixture-child-'||n,'fixture-child-'||n||'@example.invalid',1 FROM generate_series(1,25) n;
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
      SELECT 'fixture-child-'||lpad(n::text,2,'0'),'fixture-child-'||n,'fixture-office','assistant',
        'fixture-root',1,${second} + CASE WHEN n=25 THEN ${7*day}
          WHEN n=24 THEN ${30*day} ELSE ${31*day} END
      FROM generate_series(1,25) AS n;
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at,revoked_at) VALUES
        ('fixture-revoked','fixture-hidden','fixture-office','assistant','fixture-root',1,${second+day},${second-1}),
        ('fixture-expired','fixture-hidden','fixture-office','treasurer','fixture-root',1,${second},NULL),
        ('fixture-other-child','fixture-hidden','fixture-other','assistant','fixture-other-root',1,${second+day},NULL);
      INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-event','Event synthetic');
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
        ('fixture-descendant','fixture-hidden','fixture-office','fixture-event','event_lead','fixture-child-01',1,${second+day});`)
    expect(await postgresSessions(pg).startSession(owner,await hashToken(token),owner.expiresAt)).toBe(true)
    await pg.exec('SET ROLE ayn_staging_iam_agenda')
    const router=delegationRoutes(async assertion=>assertion===owner.subject?owner:undefined,
      (_env,identity,idHash,mandate)=>{
        const scope=postgresDelegation(scopePostgres(pg,identity.subject,token,mandate),identity,idHash,mandate)
        return {...scope,revoke:scope.revokeInvitation,async issueHandover(childId,input){
          const invitation=await scope.issueHandover(childId,input)
          return invitation?{outcome:'issued',invitation}:{outcome:'not_found'}
        }}
      })
    const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
    const headers={'Cf-Access-Jwt-Assertion':owner.subject,Cookie:sessionCookie+'='+token}
    const path=(mandate:string)=>'/api/v1/access/delegation/'+mandate+'/mandates'
    const legacy=await router.request(path('fixture-root'),{headers},env)
    expect(legacy.status).toBe(200)
    expect(Object.keys(await legacy.json()).sort()).toEqual(['entries','next'])
    expect((await router.request(path('fixture-root')+'?includeSummary=yes&includeSummary=yes',{headers},env)).status).toBe(400)
    const first=await router.request(path('fixture-root')+'?includeSummary=yes',{headers},env)
    expect(first.status).toBe(200)
    expect(first.headers.get('Cache-Control')).toBe('no-store')
    const page=delegatedMandateList.parse(await first.json())
    expect(page.entries).toHaveLength(20)
    expect(page.next).toBe('fixture-child-20')
    expect(page.summary).toEqual({observedAt:new Date(second*1000).toISOString(),active:25,endingWithin7Days:1,endingWithin30Days:2})
    const secondPage=await router.request(path('fixture-root')+'?after=fixture-child-20&includeSummary=yes',{headers},env)
    const last=delegatedMandateList.parse(await secondPage.json())
    expect(last.entries).toHaveLength(5)
    expect(last.next).toBeNull()
    expect(last.summary).toEqual(page.summary)
    expect((await router.request(path('fixture-other-root'),{headers},env)).status).toBe(404)
    expect((await router.request(path('fixture-root'),undefined,env)).status).toBe(401)
  } finally {await pg.close()}
},25000)
