import {Hono} from 'hono'
import {evaluateFixtureOrganizationalKpi} from '../../../packages/contracts/src/fixture-organizational-kpi'
import {accessIdentityAuth,sessionId} from '../src/access/auth'
import type {AccessEnv,AccessVerifier} from '../src/access/auth'
import type {QueryClient,TransactionClient} from '../src/access/postgres-delegation'
import {scopePostgres} from '../src/postgres/request-scope'

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const deny={error:{code:'not_found'}} as const
const workspaceId='fixture-office'
const period={from:'2026-02-01',toExclusive:'2026-03-01',timezone:'Asia/Jakarta'} as const
const fixtureEvidence={synthetic:true,definitionVersion:'v1',period,coverage:'complete',
  verifiedThroughExclusive:period.toExclusive} as const
const officeScope={level:'workspace',workspaceId} as const
const divisionScope={level:'division',workspaceId,divisionId:'fixture-records'} as const
const officeDefinition='fixture-office-output'
const divisionDefinition='fixture-division-delay'
type KpiFixture=Readonly<{
  reviewMandateId:string;reviewerId:string;role:string;eventId:string|null;divisionId:string|null;
  scope:typeof officeScope|typeof divisionScope;sample:()=>unknown;
}>
const fixtures:ReadonlyMap<string,KpiFixture>=new Map<string,KpiFixture>([
  [officeDefinition,{
    reviewMandateId:'fixture-office-review-mandate',reviewerId:'fixture-office-reviewer',
    role:'owner',eventId:null,divisionId:null,scope:officeScope,
    sample:()=>({...fixtureEvidence,scope:officeScope,definition:{workspaceId,definitionId:officeDefinition},
      observation:0,methodId:'fixture-office-output-count',sourceId:'fixture-office-observations',
      sourceRevision:'fixture-office-r1',reviewerId:'fixture-office-reviewer'}),
  }],
  [divisionDefinition,{
    reviewMandateId:'fixture-division-review-mandate',reviewerId:'fixture-division-reviewer',
    role:'division_lead',eventId:'fixture-pora',divisionId:'fixture-records',scope:divisionScope,
    sample:()=>({...fixtureEvidence,scope:divisionScope,definition:{workspaceId,definitionId:divisionDefinition},
      observation:1000,methodId:'fixture-division-late-share',sourceId:'fixture-division-observations',
      sourceRevision:'fixture-division-r1',reviewerId:'fixture-division-reviewer'}),
  }],
])

/** Test-only Hono fixture entrypoint; never import or mount in an application worker.
 * No user-supplied scope/metric/value is promoted to authority. The active reviewer
 * must match the predeclared exact fixture; this is not an operational permission policy. */
export function makeFixtureOrganizationalKpiApp(verify:AccessVerifier,db:QueryClient&TransactionClient) {
  const app=new Hono<AccessEnv>()
  const {session}=accessIdentityAuth(verify)
  app.notFound(c=>c.json(deny,404,headers))
  app.onError((_err,c)=>c.json({error:{code:'unavailable'}},503,headers))
  app.get('/fixture/kpi/:workspaceId/:definitionId',async c=>{
    if(c.env.APP_MODE!=='development')return c.json(deny,404,headers)
    const token=sessionId(c),access=token&&await session(c)
    if(!access||!token)return c.json({error:{code:'unauthorized'}},401,headers)
    const params=new URL(c.req.url).searchParams
    const mandateId=params.get('mandateId'),definitionId=c.req.param('definitionId')
    if(params.size!==1||!mandateId||!/^fixture-[a-z0-9-]{1,60}$/.test(mandateId)||c.req.raw.body!==null)
      return c.json({error:{code:'invalid_request'}},400,headers)
    if(c.req.param('workspaceId')!==workspaceId)return c.json(deny,404,headers)
    const fixture=fixtures.get(definitionId)
    if(!fixture || mandateId!==fixture.reviewMandateId)return c.json(deny,404,headers)
    const scoped=scopePostgres(db,access.identity.subject,token,mandateId)
    const result=await scoped.transaction(async tx=>{
      const {rows}=await tx.query<{permitted:number}>(`
        SELECT 1 AS permitted FROM ayn_office.staging_actor() a
        JOIN ayn_office.identities i ON i.subject=a.subject
        WHERE a.workspace_id=$1 AND i.email=$2 AND a.id=$3 AND a.subject=$4 AND a.role=$5
          AND a.event_id IS NOT DISTINCT FROM $6::text AND a.division_id IS NOT DISTINCT FROM $7::text
      `,[workspaceId,access.identity.email,fixture.reviewMandateId,fixture.reviewerId,
        fixture.role,fixture.eventId,fixture.divisionId])
      if(rows.length!==1)return null
      return evaluateFixtureOrganizationalKpi(fixture.sample(),{
        synthetic:true,scope:fixture.scope,reviewMandateId:fixture.reviewMandateId,
      })
    })
    if(!result||result.kind==='not_found')return c.json(deny,404,headers)
    return c.json(result,200,headers)
  })
  return app
}
