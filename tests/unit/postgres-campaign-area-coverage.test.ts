import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,expect,it } from 'vitest'
import { hashToken } from '../../apps/api/src/access/repository'
import { postgresCampaignAreaCoverage } from '../../apps/api/src/campaign/postgres-campaign-area-coverage'
import { postgresCampaignRegister } from '../../apps/api/src/campaign/postgres-campaign-register'
import { postgresCampaignSourceLinks } from '../../apps/api/src/campaign/postgres-campaign-source-links'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'

const migrations=[
  '0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0012_team_task_attachments','0013_staging_attachments_role','0014_team_core',
  '0016_team_collaboration','0022_staging_request_scope','0025_staging_team_scoped','0037_agenda_catalog_location',
  '0038_campaign_register_runtime','0040_gis_catalog_activity_counts','0042_campaign_source_links',
]
const people={owner:'1',pa:'2',lead:'3',wrong:'4',other:'5'} as const
type Person=keyof typeof people
const token=(person:Person)=>people[person].repeat(64)
const expiry=Math.floor(Date.now()/1000)+3600
const identity=(p:Person)=>({subject:p,email:p+'@example.invalid',expiresAt:expiry})
const mandate=(p:Person)=>p+'-mandate'
const office='workspace-demo',other='fixture-elsewhere',mainEvent='event-main'
const id=(n:number)=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0')
const campaign=id(1),northAgenda=id(100),sharedSouth=id(101),task=id(102)
const range={from:'2026-01-03',toExclusive:'2026-01-04'}
const currentBegins='2026-01-02T17:00:00.000Z',nextBegins='2026-01-03T17:00:00.000Z'
let db:PGlite
const scoped=()=>scopePostgres(db,'owner',token('owner'),mandate('owner'))
const area=(p:Person,q:unknown=range,sessionToken=token(p),workspace=office)=>
  postgresCampaignAreaCoverage(db,{workspace,campaignId:campaign,mandateId:mandate(p),identity:identity(p),sessionToken},q)

beforeAll(async()=>{
  db=new PGlite()
  for(const migration of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+migration+'.sql',import.meta.url),'utf8'))
  await db.query('INSERT INTO ayn_office.workspaces VALUES($1,$1),($2,$2)',[office,other])
  await db.query('INSERT INTO ayn_office.access_events VALUES($1,$2,$2),($1,$3,$3)',[office,mainEvent,'event-else'])
  for(const p of Object.keys(people) as Person[]){
    await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[p,identity(p).email])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',[await hashToken(token(p)),p,expiry])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
    ('owner-mandate','owner',$1,NULL,'owner',NULL,1,$5),
    ('pa-mandate','pa',$1,NULL,'assistant','owner-mandate',1,$5),
    ('lead-mandate','lead',$1,$3,'event_lead','pa-mandate',1,$5),
    ('wrong-mandate','wrong',$1,$4,'event_lead','pa-mandate',1,$5),
    ('other-mandate','other',$2,NULL,'owner',NULL,1,$5)`,[office,other,mainEvent,'event-else',expiry])
  for(const [source,location] of [[northAgenda,'arena-utara'],[sharedSouth,'taman-selatan']] as const)
    await db.query(`INSERT INTO ayn_office.agenda_entries
      (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by,synthetic_location_id)
      VALUES($1,$2,'owner','office','Synthetic','Not inferred','Fixture title must not leak',1,2,'scheduled',1,1,1,'owner',$3)`,
    [office,source,location])
  await db.query(`INSERT INTO ayn_office.team_tasks
    (id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
    VALUES($1,'pa-mandate','owner-mandate','owner-mandate','Taman Selatan','Not a catalog source',$2,1)`,[task,expiry-60])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const register=postgresCampaignRegister(scoped()),links=postgresCampaignSourceLinks(scoped())
  if(await register.create(office,{id:campaign,eventId:mainEvent,name:'Synthetic campaign'})!=='recorded')throw new Error('Cannot create campaign')
  for(let n=0;n<8;n++){
    const entry=id(200+n)
    const startsAt=n===7?nextBegins:currentBegins
    const endsAt=new Date(Date.parse(startsAt)+3_600_000).toISOString()
    if((await register.command(office,campaign,{action:'create',entryId:entry,requestId:id(300+n),expectedVersion:0,
      kind:n===0?'activity':'visit',title:'Synthetic plan',startsAt,endsAt})).status!=='recorded')throw new Error('Cannot create plan')
    if(n!==5){
      const cmd=n===6
        ?{action:'cancel',entryId:entry,requestId:id(400+n),expectedVersion:1}
        :{action:'complete',entryId:entry,requestId:id(400+n),expectedVersion:1,
          occurredAt:'2026-01-04T03:00:00.000Z',evidenceCode:null}
      if((await register.command(office,campaign,cmd)).status!=='recorded')throw new Error('Cannot record terminal case')
    }
    const source=n===0||n===5||n===7?northAgenda:n===1||n===2?sharedSouth:n===3?task:undefined
    if(source&&await links.attach(office,campaign,entry,{requestId:id(500+n),kind:n===3?'task':'agenda',sourceId:source})
      !=='recorded')throw new Error('Cannot link source')
  }
},20_000)
afterAll(async()=>{await db?.close()})

it('counts the C04 planned-start cohort once, suppresses duplicate or unresolved pointers and never includes text/tasks',async()=>{
  const coverage=await area('owner')
  expect(coverage).toMatchObject({status:'ok',data:{
    state:'partially_attributable',completedEntries:5,attributedEntries:1,unattributedEntries:4,sharedSourceEntries:2,
    cells:[{area:'north',count:1},{area:'south',count:null}],
  }})
  expect(JSON.stringify(coverage)).not.toContain(northAgenda)
  expect(JSON.stringify(coverage)).not.toContain('Taman Selatan')
  expect(await area('pa',{...range,kind:'activity'})).toMatchObject({status:'ok',data:{
    state:'current_links_complete',completedEntries:1,cells:[{area:'north',count:1},{area:'south',count:0}],
  }})
  expect(await area('owner',{from:'2026-01-02',toExclusive:'2026-01-03'})).toMatchObject({status:'ok',data:{
    state:'no_completed_entries',completedEntries:0,cells:null,
  }})
})

it('separates mutually exclusive planned statuses, actual WIB completions and unknown verified visits',async()=>{
  const optIn={includePlanComparison:'yes',includeRegisterEvidence:'yes'}
  expect(await area('owner',{...range,...optIn})).toMatchObject({status:'ok',data:{
    completedEntries:5,registerEvidence:{
      plannedStart:{basis:'planned_start_wib',scheduled:7,open:1,completed:5,cancelled:1,inconsistent:0},
      actualOccurrence:{basis:'recorded_completion_actual_wib',completedEntries:0,fromPlansOutsidePeriod:0,inconsistentEntries:0},
      verifiedVisits:{basis:'no_independent_visit_evidence',entries:null},
    },
  }})
  const actualRange={from:'2026-01-04',toExclusive:'2026-01-05',...optIn}
  expect(await area('owner',actualRange)).toMatchObject({status:'ok',data:{
    completedEntries:1,registerEvidence:{
      plannedStart:{scheduled:1,open:0,completed:1,cancelled:0,inconsistent:0},
      actualOccurrence:{completedEntries:6,fromPlansOutsidePeriod:5,inconsistentEntries:0},
      verifiedVisits:{entries:null},
    },
  }})
  // An exact audit retry (plus two reused Agenda links in the cohort) must
  // not add any completion, even when requesting the visit-kind filter.
  const retry=await postgresCampaignRegister(scoped()).command(office,campaign,{
    action:'complete',entryId:id(201),requestId:id(401),expectedVersion:1,
    occurredAt:'2026-01-04T03:00:00.000Z',evidenceCode:null,
  })
  expect(retry.status).toBe('replayed')
  expect(await area('pa',{...actualRange,kind:'visit'})).toMatchObject({status:'ok',data:{
    completedEntries:1,registerEvidence:{
      actualOccurrence:{completedEntries:5,fromPlansOutsidePeriod:4,inconsistentEntries:0},
      verifiedVisits:{entries:null},
    },
  }})
  expect(await area('owner',{from:'2026-01-05',toExclusive:'2026-01-06',...optIn})).toMatchObject({status:'ok',data:{
    registerEvidence:{plannedStart:{scheduled:0},actualOccurrence:{completedEntries:0},verifiedVisits:{entries:null}},
  }})
})

it('withholds cells for an event-scoped reader and denies missing session or unrelated scope',async()=>{
  expect(await area('lead')).toMatchObject({status:'ok',data:{
    state:'location_scope_unavailable',completedEntries:5,attributedEntries:null,unattributedEntries:null,cells:null,
  }})
  expect(await area('lead',{...range,includeRegisterEvidence:'yes'})).toMatchObject({
    status:'ok',data:{state:'location_scope_unavailable',registerEvidence:null},
  })
  expect(await area('wrong',{...range,includeRegisterEvidence:'yes'})).toEqual({status:'not_found'})
  expect(await area('other')).toEqual({status:'not_found'})
  expect(await area('owner',range,token('pa'))).toEqual({status:'not_found'})
  expect(await area('owner',range,token('owner'),other)).toEqual({status:'not_found'})
  expect(await area('owner',{from:'2026-01-01',toExclusive:'2026-02-03'})).toEqual({status:'invalid_request'})
})

it('treats mutable linked locations as current, withdraws lost sources, and defines inconsistent evidence without false area totals',async()=>{
  await db.exec('RESET ROLE')
  try{
    await db.query("UPDATE ayn_office.agenda_entries SET synthetic_location_id='taman-selatan',version=2 WHERE id=$1",
      [northAgenda])
  }finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
  expect(await area('owner',{...range,kind:'activity'})).toMatchObject({status:'ok',data:{
    state:'current_links_complete',cells:[{area:'north',count:0},{area:'south',count:1}],
  }})
  await db.exec('RESET ROLE')
  try{
    await db.query("UPDATE ayn_office.agenda_entries SET visibility='principal',version=3 WHERE id=$1",[northAgenda])
  }finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
  expect(await area('owner')).toMatchObject({status:'ok',data:{
    state:'no_attributable_links',completedEntries:5,attributedEntries:0,unattributedEntries:5,cells:null,
  }})
  await db.exec('RESET ROLE')
  try{
    await db.query("UPDATE ayn_office.campaign_register_audit SET recorded_at=recorded_at+interval '10 years' WHERE version=2 AND entry_id=$1",[id(204)])
  }finally{await db.exec('SET ROLE ayn_staging_iam_agenda')}
  expect(await area('owner')).toMatchObject({status:'ok',data:{
    state:'register_evidence_inconsistent',completedEntries:4,attributedEntries:null,cells:null,
  }})
  expect(await area('owner',{from:'2026-01-04',toExclusive:'2026-01-05',includeRegisterEvidence:'yes'}))
    .toMatchObject({status:'ok',data:{registerEvidence:{
      actualOccurrence:{completedEntries:5,fromPlansOutsidePeriod:4,inconsistentEntries:1},
      verifiedVisits:{entries:null},
    }}})
})
