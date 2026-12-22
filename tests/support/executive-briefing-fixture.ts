import {readFile,readdir} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {executiveBriefingFixtureRoutes} from '../../apps/api/src/analytics/executive-briefing-fixture'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'

export const origin='https://briefing-fixture.example.invalid'
export const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-test.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
export const people={owner:'1',assistant:'2',lead:'3',other:'4',revoked:'5',treasurer:'6',expired:'7'} as const
export type Person=keyof typeof people
export const token=(who:Person)=>people[who].repeat(64)
export const expiresAt=Math.floor(Date.now()/1000)+3600
export const at=Date.parse('2026-12-20T00:00:00+07:00'),s=at/1000

/** Loads repository migrations and synthetic rows into a caller-owned disposable database. */
export async function seedExecutiveBriefingFixture(db:PGlite) {
  const folder=new URL('../../database/postgres/',import.meta.url)
  for(const name of (await readdir(folder)).filter(x=>/^\d{4}_.+\.sql$/.test(x)&&x!=='0002_private_storage_bucket.sql'
    &&Number(x.slice(0,4))<=25).sort()){
    await db.exec(await readFile(new URL(name,folder),'utf8'))
  }
  // Commit synthetic setup once, while keeping production-shaped rows and triggers.
  await db.transaction(async tx=>{
    await tx.exec(`INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Local'),('fixture-other','Separate');
      INSERT INTO ayn_office.access_events VALUES ('fixture-office','fixture-event','Synthetic')`)
    for(const who of Object.keys(people) as Person[]){
      await tx.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
      await tx.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at) VALUES ($1,$2,1,$3,$4)',
        [await hashToken(token(who)),who,expiresAt,who==='revoked'?2:null])
    }
    await tx.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at) VALUES
      ('fixture-owner','owner','fixture-office',NULL,'owner',NULL,1,$1),
      ('fixture-assistant','assistant','fixture-office',NULL,'assistant','fixture-owner',1,$1),
      ('fixture-lead','lead','fixture-office','fixture-event','event_lead','fixture-assistant',1,$1),
      ('fixture-other','other','fixture-other',NULL,'owner',NULL,1,$1),
      ('fixture-revoked','revoked','fixture-office',NULL,'owner',NULL,1,$1),
      ('fixture-treasurer','treasurer','fixture-office',NULL,'treasurer','fixture-owner',1,$1),
      ('fixture-expired','expired','fixture-office',NULL,'assistant','fixture-owner',1,2)`,[expiresAt])
    const agenda=(ws:string,id:string,starts:number,ends:number,visibility='office',status='scheduled')=>
      tx.query(`INSERT INTO ayn_office.agenda_entries VALUES ($1,$2,'owner',$3,'PRIVATE TITLE','','',$4,$5,$6,1,1,1,'owner')`,
        [ws,id,visibility,starts,ends,status])
    for(let i=0;i<33;i++)await agenda('fixture-office','agenda-'+i,at+1,at+60_000)
    await agenda('fixture-office','carry',at-60_000,at+1)
    await agenda('fixture-office','previous',at-1,at)
    await agenda('fixture-office','tomorrow',at+86_400_000,at+86_400_001)
    await agenda('fixture-office','principal',at,at+1,'principal')
    await agenda('fixture-office','cancelled',at,at+1,'office','cancelled')
    const task=(id:string,assignee:string,status:string,due:number)=>
      tx.query(`INSERT INTO ayn_office.team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,
        title,description,due_at,status,created_at) VALUES ($1,$2,$2,$2,'PRIVATE TASK','',$3,$4,1)`,[id,assignee,due,status])
    for(let n=0;n<23;n++)await task('task-'+n,'fixture-assistant','assigned',s-1)
    await task('task-lead','fixture-lead','submitted',s-1)
    await task('task-owner','fixture-owner','submitted',s)
    await task('task-completed','fixture-owner','completed',s-1)
    const approval=(id:string,requester:string,reviewer:string,status='pending')=>
      tx.query(`INSERT INTO ayn_office.approval_requests(id,requester_mandate_id,reviewer_mandate_id,
        title,description,status,updated_by_mandate_id,created_at,updated_at) VALUES
        ($1,$2,$3,'PRIVATE APPROVAL','detail',$4,$2,1,1)`,[id,requester,reviewer,status])
    for(let n=0;n<22;n++)await approval('approval-'+n,'fixture-assistant','fixture-owner')
    await approval('approval-child','fixture-lead','fixture-assistant')
    await approval('approval-expired','fixture-expired','fixture-owner')
    await approval('approval-resolved','fixture-assistant','fixture-owner','approved')
  })
  await db.exec('SET ROLE ayn_staging_iam_agenda')
}

/** In-process Codex bridge. It exposes only GET and accepts predefined synthetic actors. */
export async function openExecutiveBriefingFixture() {
  const db=new PGlite()
  try {
    await seedExecutiveBriefingFixture(db)
    const router=executiveBriefingFixtureRoutes(async who=>who&&Object.hasOwn(people,who)
      ? {subject:who,email:who+'@example.invalid',expiresAt}:undefined,()=>db,()=>at)
    return {
      async request(path:string,actor:Person|null='owner') {
        const url=new URL(path,origin)
        if(url.origin!==origin||url.hash||!/^\/api\/v1\/workspaces\/fixture-[a-z0-9-]{1,60}\/analytics\/briefing(?:\?|$)/.test(path)||
          !/^\/api\/v1\/workspaces\/fixture-[a-z0-9-]{1,60}\/analytics\/briefing$/.test(url.pathname)||
          (actor!==null&&!Object.hasOwn(people,actor)))throw new Error('Expected a synthetic briefing GET path and actor')
        const headers=new Headers()
        if(actor){
          headers.set('Cf-Access-Jwt-Assertion',actor)
          headers.set('Cookie',sessionCookie+'='+token(actor))
        }
        return router.fetch(new Request(url,{headers}),env)
      },
      close:()=>db.close(),
    }
  } catch(error) {
    await db.close()
    throw error
  }
}
