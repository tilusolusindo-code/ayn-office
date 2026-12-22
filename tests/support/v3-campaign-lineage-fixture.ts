import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { campaignEntryLinksFixtureRoutes } from '../../apps/api/src/campaign/fixture-entry-link-routes'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'

const migrations=[
  '0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda','0009_staging_iam_agenda_role',
  '0011_staging_delegation_role','0012_team_task_attachments','0013_staging_attachments_role','0014_team_core',
  '0016_team_collaboration','0022_staging_request_scope','0025_staging_team_scoped',
]
const office='fixture-office', other='fixture-other'
const campaign='fixture-campaign', event='fixture-event', outside='fixture-event-outside'
const linked='fixture-linked', leadLinked='fixture-lead-link', privateEntry='fixture-private-association'
const wrongWorkspaceTask='fixture-other-association'
const p={owner:'1',pa:'2',lead:'3',other:'4',wrong:'5',revoked:'6'} as const
export type CampaignLineagePersona=keyof typeof p
const cookie=(who:CampaignLineagePersona)=>p[who].repeat(64)
const mandate=(who:CampaignLineagePersona)=>'fixture-'+who+'-mandate'
const agendaId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1'
const principalAgenda='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2'
const paTask='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
const eventTask='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'
const foreignTask='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3'
const siblingTask='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4'
const title='Do not export synthetic title or notes'
const localOrigin='https://campaign.example.invalid'

/** Internal synthetic dataset; callers of the public bridge never receive a database handle. */
export async function openCampaignLineageFixtureDataset() {
  const db=new PGlite()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  try {
    for(const m of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+m+'.sql',import.meta.url),'utf8'))
    for(const m of ['campaign-register','campaign-entry-links'])
      await db.exec(await readFile(new URL('../fixtures/'+m+'.sql',import.meta.url),'utf8'))
    await db.query(`INSERT INTO ayn_office.workspaces VALUES ($1,'Inside'),($2,'Outside')`,[office,other])
    await db.query(`INSERT INTO ayn_office.access_events VALUES ($1,$2,'Main'),($1,$3,'Sibling'),($4,$2,'Foreign')`,
      [office,event,outside,other])
    await db.query(`INSERT INTO ayn_campaign_fixture.campaigns VALUES ($1,$2,$3),($4,$2,$3)`,[office,campaign,event,other])
    for(const who of Object.keys(p) as CampaignLineagePersona[]){
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
      await db.query('INSERT INTO ayn_office.sessions VALUES ($1,$2,1,$3,$4)',
        [await hashToken(cookie(who)),who,expiresAt,who==='revoked'?2:null])
    }
    await db.query(`
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
        ('fixture-owner-mandate','owner',$1,NULL,'owner',NULL,1,$5),
        ('fixture-pa-mandate','pa',$1,NULL,'assistant','fixture-owner-mandate',1,$5),
        ('fixture-lead-mandate','lead',$1,$2,'event_lead','fixture-pa-mandate',1,$5),
        ('fixture-wrong-mandate','wrong',$1,$3,'event_lead','fixture-pa-mandate',1,$5),
        ('fixture-other-mandate','other',$4,NULL,'owner',NULL,1,$5),
        ('fixture-revoked-mandate','revoked',$1,NULL,'owner',NULL,1,$5)
    `,[office,event,outside,other,expiresAt])
    for(const [w,id] of [[office,linked],[office,leadLinked],[office,privateEntry],[office,wrongWorkspaceTask],
      [office,'fixture-sibling-task'],[other,linked]] as const){
      await db.query(`INSERT INTO ayn_campaign_fixture.entries VALUES ($1,$2,$3,'Synthetic','visit','planned',1,2,NULL,NULL,1)`,
        [w,campaign,id])
    }
    for(const [id,visibility] of [[agendaId,'office'],[principalAgenda,'principal']] as const)
      await db.query(`INSERT INTO ayn_office.agenda_entries
        (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
        VALUES ($1,$2,'owner',$3,$4,'location',$4,1,2,'scheduled',1,1,1,'owner')`,[office,id,visibility,title])
    for(const [id,assignee,creator] of [[paTask,'pa','owner'],[eventTask,'lead','pa'],[foreignTask,'other','other'],
      [siblingTask,'wrong','pa']] as const)
      await db.query(`INSERT INTO ayn_office.team_tasks
        (id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
        VALUES ($1,$2,$3,$3,$4,$4,$5,1)`,[id,mandate(assignee),mandate(creator),title,expiresAt-10])
    for(const [id,kind,target,sourceRef] of [
      [linked,'agenda',agendaId,'fixture-explicit-agenda'],
      [linked,'task',paTask,'fixture-explicit-task'],
      [leadLinked,'task',eventTask,'fixture-explicit-event-task'],
      [privateEntry,'agenda',principalAgenda,'fixture-never-export-principal'],
      [wrongWorkspaceTask,'task',foreignTask,'fixture-never-export-foreign'],
      ['fixture-sibling-task','task',siblingTask,'fixture-never-export-sibling'],
    ] as const) await db.query(`INSERT INTO ayn_campaign_fixture.entry_source_links
      (workspace_id,campaign_id,entry_id,kind,agenda_id,task_id,source_ref)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`,[office,campaign,id,kind,kind==='agenda'?target:null,kind==='task'?target:null,sourceRef])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const router=campaignEntryLinksFixtureRoutes(async subject=>subject&&Object.hasOwn(p,subject)
      ?{subject,email:subject+'@example.invalid',expiresAt}:undefined,db)
    const bridge = {
      async request(path:string, options:{ actor?:CampaignLineagePersona|null; sessionActor?:CampaignLineagePersona|null; mode?:'development'|'production' }={}) {
        const url=new URL(path,localOrigin)
        if(url.origin!==localOrigin||url.hash||!path.startsWith('/')||path.startsWith('//'))throw new Error('Expected a local fixture path')
        if(!/^\/api\/v1\/campaigns\/[^/]+\/[^/]+\/register\/[^/]+\/links$/.test(url.pathname))
          return Response.json({error:{code:'not_found'}},{status:404,headers:{'Cache-Control':'no-store'}})
        const actor=options.actor===undefined?'owner':options.actor
        const sessionActor=options.sessionActor===undefined?actor:options.sessionActor
        const headers=new Headers()
        if(actor&&Object.hasOwn(p,actor))headers.set('Cf-Access-Jwt-Assertion',actor)
        if(sessionActor&&Object.hasOwn(p,sessionActor))headers.set('Cookie',sessionCookie+'='+cookie(sessionActor))
        return router.fetch(new Request(url,{headers}),{APP_MODE:options.mode??'development'})
      },
      close:()=>db.close(),
    }
    return {bridge,scope:(who:CampaignLineagePersona)=>scopePostgres(db,who,cookie(who),mandate(who))}
  }catch(error){
    await db.close()
    throw error
  }
}

/** In-process Codex mock. Pass only synthetic fixture personas, never browser credentials. */
export async function openV3CampaignLineageFixture() {
  return (await openCampaignLineageFixtureDataset()).bridge
}

export const campaignLineageFixture = {
  campaign,
  entries:{linked,leadLinked,privateEntry,wrongWorkspaceTask,sibling:'fixture-sibling-task'},
  sourceIds:{agendaId,principalAgenda,paTask,eventTask,foreignTask,siblingTask},
  mandates:{owner:mandate('owner'),pa:mandate('pa'),lead:mandate('lead'),other:mandate('other'),
    wrong:mandate('wrong'),revoked:mandate('revoked')},
  privateTitle:title,
} as const
