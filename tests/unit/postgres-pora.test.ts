import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll,beforeAll,describe,expect,it } from 'vitest'
import { postgresDelegation,postgresInvitationAcceptance } from '../../apps/api/src/access/postgres-delegation'
import { postgresSessions } from '../../apps/api/src/access/postgres-sessions'
import { postgresCommittee } from '../../apps/api/src/pora/postgres-committee'
import { postgresPoraEvents } from '../../apps/api/src/pora/postgres-events'

it('serializes scoped invitations with PORA event closure and preserves the actor in audit',async()=>{
  const db=new PGlite()
  const seconds=Math.floor(Date.now()/1000)
  const identity=(subject:string)=>({subject,email:subject+'@example.invalid',expiresAt:seconds+1200})
  const owner=identity('owner'),pa=identity('pa'),lead=identity('lead')
  const expiresAt=new Date((seconds+600)*1000).toISOString()
  const eventId=crypto.randomUUID()
  const lastEvent=crypto.randomUUID()
  const input={name:'Rapat selesai',description:'Sintetis',venue:'Kantor',startsAt:'2025-03-08T08:00:00.000Z',
    endsAt:'2025-03-08T09:00:00.000Z',status:'cancelled' as const,version:1}
  try {
    for (const file of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events']) {
      await db.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
    }
    await db.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('inside','Kantor'),('outside','Luar');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1),('pa','pa@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at) VALUES
        ('root','owner','inside','owner',1,${seconds+1800}),('outsider','owner','outside','owner',1,${seconds+1800});
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('assistant','pa','inside','assistant','root',1,${seconds+1500});
      INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
        VALUES ('inside','program','Program','Sintetis','root','root',1,1);
    `)
    const insert=`INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,
      starts_at_ms,ends_at_ms,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('inside',$1,'program','Rapat','Sintetis','Kantor',1,2,'root','root',1,1)
      ON CONFLICT(workspace_id,id) DO NOTHING`
    await db.query(insert,[eventId])
    await db.query(insert,[eventId])
    await db.query(insert,[lastEvent])
    await db.query(`INSERT INTO ayn_office.pora_division_audit VALUES
      ('inside',$1,'division',1,'root',NULL,'Divisi',1)`,[eventId])
    expect((await db.query('SELECT name FROM ayn_office.access_divisions WHERE event_id=$1',[eventId])).rows).toEqual([{name:'Divisi'}])
    expect(await postgresSessions(db).startSession(owner,'a'.repeat(64),seconds+1200)).toBe(true)
    expect(await postgresSessions(db).startSession(pa,'b'.repeat(64),seconds+1200)).toBe(true)
    const paDelegation=postgresDelegation(db,pa,'b'.repeat(64),'assistant')
    const invitation=(email:string,scopeId=eventId)=>({email,scopeId,membershipExpiresAt:expiresAt,role:'event_lead' as const})
    expect(await paDelegation.issue(invitation(lead.email),lastEvent)).toBeNull()
    const grant=await paDelegation.issue(invitation(lead.email),eventId)
    if(!grant) throw new Error('Missing event invitation')
    expect(await postgresInvitationAcceptance(db)(lead,grant.token)).toBe(true)
    expect(await postgresSessions(db).startSession(lead,'c'.repeat(64),seconds+500)).toBe(true)
    const committee = postgresCommittee(db,lead,'c'.repeat(64),grant.id)
    expect(await committee.invitationRole(eventId)).toBe('division_lead')
    expect(await committee.divisions(eventId)).toMatchObject({canManage:true,invitationRole:'division_lead',entries:[{id:'division'}]})
    expect(await committee.members(eventId,{})).toMatchObject({entries:[{mandateId:grant.id,role:'event_lead'}]})
    expect(await committee.history(eventId)).toBeNull()
    expect(await committee.divisions(lastEvent)).toBeNull()
    const events = postgresPoraEvents(db,lead,'c'.repeat(64),grant.id)
    expect(await events.events({programId:'program'})).toMatchObject({canManage:false,entries:[{id:eventId}]})
    expect(await events.events({after:eventId})).toEqual({canManage:false,entries:[],next:null})
    const division=await postgresDelegation(db,lead,'c'.repeat(64),grant.id).issue({
      email:'division@example.invalid',scopeId:'division',role:'division_lead',
      membershipExpiresAt:new Date((seconds+500)*1000).toISOString(),
    },eventId)
    if(!division) throw new Error('Missing division invitation')
    const active=await paDelegation.issue(invitation('other@example.invalid',lastEvent),lastEvent)
    if(!active) throw new Error('Missing invitation for unrelated event')
    expect(await postgresPoraEvents(db,owner,'a'.repeat(64),'outsider').updateEvent(eventId,input)).toBe('not_found')
    const event=postgresPoraEvents(db,owner,'a'.repeat(64),'root')
    await db.exec("ALTER TABLE ayn_office.access_audit ADD CONSTRAINT reject_event_close CHECK (action<>'mandate.revoked')")
    await expect(event.updateEvent(eventId,input)).rejects.toMatchObject({code:'23514'})
    expect((await db.query('SELECT status,version FROM ayn_office.pora_events WHERE id=$1',[eventId])).rows).toEqual([{status:'planned',version:1}])
    await db.exec('ALTER TABLE ayn_office.access_audit DROP CONSTRAINT reject_event_close')
    expect(await event.updateEvent(eventId,input)).toBe('updated')
    expect(await event.updateEvent(eventId,input)).toBe('conflict')
    expect(await events.events({})).toBeNull()
    expect(await committee.members(eventId,{})).toBeNull()
    const ownerCommittee=postgresCommittee(db,owner,'a'.repeat(64),'root')
    expect(await ownerCommittee.history(eventId)).toMatchObject({entries:[{mandateId:grant.id,revokedAt:expect.any(String)}]})
    expect(await paDelegation.issue(invitation('late@example.invalid'),eventId)).toBeNull()
    expect(await postgresInvitationAcceptance(db)(identity('division'),division.token)).toBe(false)
    expect(await postgresInvitationAcceptance(db)(identity('other'),active.token)).toBe(true)
    expect((await db.query("SELECT action,actor_subject FROM ayn_office.access_audit WHERE action IN ('mandate.revoked','invitation.revoked') ORDER BY id")).rows)
      .toEqual([{action:'invitation.revoked',actor_subject:'owner'},{action:'mandate.revoked',actor_subject:'owner'}])
    expect((await db.query("SELECT count(*)::int AS total FROM ayn_office.pora_event_audit WHERE event_id=$1",[eventId])).rows)
      .toEqual([{total:2}])
  } finally {await db.close()}
},25000)

describe('PORA PostgreSQL and D1 parity',()=>{
  let pg:PGlite
  let d1:Awaited<ReturnType<typeof import('../support/access')['startAccessHarness']>>
  let poraRepository:typeof import('../../apps/api/src/pora/repository')['poraRepository']
  let committeeRepository:typeof import('../../apps/api/src/pora/committee-repository')['committeeRepository']

  // Bound cold PGlite/Miniflare boot separately from the application's parity assertions.
  beforeAll(async()=>{
    const {startAccessHarness}=await import('../support/access')
    const legacyPora=await import('../../apps/api/src/pora/repository')
    const legacyCommittee=await import('../../apps/api/src/pora/committee-repository')
    poraRepository=legacyPora.poraRepository
    committeeRepository=legacyCommittee.committeeRepository
    pg=new PGlite()
    d1=await startAccessHarness(undefined,23)
    for (const file of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events']) {
      await pg.exec(await readFile(new URL('../../database/postgres/'+file+'.sql',import.meta.url),'utf8'))
    }
  },25_000)
  afterAll(async()=>{await Promise.all([pg?.close(),d1?.runtime.dispose()])},20_000)

  it('matches D1 for PORA writes, retries, status transitions and workspace isolation',async()=>{
    const d1db=d1.database
    const expiry=Math.floor(Date.now()/1000)+1200
    const session='d'.repeat(64)
    const identity={subject:'owner',email:'owner@example.invalid',expiresAt:expiry}
    const seed=[
      "INSERT INTO workspaces(id,name) VALUES ('home','Kantor'),('away','Luar')",
      "INSERT INTO identities(subject,email,created_at) VALUES ('owner','owner@example.invalid',1)",
      `INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at) VALUES
        ('home-owner','owner','home','owner',1,${expiry}),('away-owner','owner','away','owner',1,${expiry})`,
      `INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES ('${session}','owner',1,${expiry})`,
      "INSERT INTO access_events(workspace_id,id,name) VALUES ('home','legacy-event','Akses saja')",
    ]
    await pg.exec("SET search_path TO ayn_office, pg_catalog")
    for (const statement of seed) {
      await d1db.prepare(statement).run()
      await pg.exec(statement)
    }
    const program={id:'program',name:'Program',description:'Sintetis'}
    const event={id:'event',programId:program.id,name:'Rapat',description:'Sintetis',venue:'Kantor',
      startsAt:'2025-03-08T08:00:00.000Z',endsAt:'2025-03-08T09:00:00.000Z',locationId:'balai-utara' as const}
    const cancel={name:program.name,description:program.description,status:'cancelled' as const,version:1}
    const pages = []
    for (const [repository,committees] of [
      [(mandate:string)=>poraRepository(d1db,identity,session,mandate),(mandate:string)=>committeeRepository(d1db,identity,session,mandate)],
      [(mandate:string)=>postgresPoraEvents(pg,identity,session,mandate),(mandate:string)=>postgresCommittee(pg,identity,session,mandate)],
    ] as const) {
      const home=repository('home-owner')
      const away=repository('away-owner')
      expect(await home.createProgram(program)).toBe('created')
      expect(await home.createProgram(program)).toBe('replayed')
      expect(await home.createProgram({...program,name:'Bentrok'})).toBe('conflict')
      expect(await away.createEvent(event)).toBe('not_found')
      expect(await away.updateProgram(program.id,cancel)).toBe('not_found')
      expect(await home.createEvent({...event,id:'legacy-event'})).toBe('conflict')
      expect(await home.createEvent(event)).toBe('created')
      expect(await home.createEvent(event)).toBe('replayed')
      expect(await home.createEvent({...event,locationId:undefined})).toBe('conflict')
      const div={id:'division',name:'Divisi'}
      const committee=committees('home-owner')
      expect(await committees('away-owner').createDivision(event.id,div)).toBe('not_found')
      expect(await committee.createDivision(event.id,div)).toBe('created')
      expect(await committee.createDivision(event.id,div)).toBe('replayed')
      expect(await committee.updateDivision(event.id,div.id,{name:'Panitia',version:1})).toBe('updated')
      expect(await committee.updateDivision(event.id,div.id,{name:'Jadwal',version:1})).toBe('conflict')
      expect(await committee.history(event.id)).toBeNull()
      expect(await committee.divisions(event.id)).toEqual({
        canManage:true,invitationRole:null,entries:[{id:div.id,name:'Panitia',version:2}],next:null,
      })
      for (let i=0;i<20;i++) {
        expect(await home.createEvent({...event,id:'additional-'+String(i).padStart(2,'0')})).toBe('created')
      }
      const page=await home.events({programId:program.id})
      expect(page?.entries).toHaveLength(20)
      expect(page?.next).toBe('additional-19')
      const next=await home.events({after:page?.next??undefined})
      expect(next).toMatchObject({entries:[{id:event.id,locationId:event.locationId}],next:null})
      pages.push({page,next,away:await away.events({programId:program.id})})
      expect(await home.updateProgram(program.id,cancel)).toBe('conflict')
      for (const extra of page?.entries??[]) {
        expect(await home.updateEvent(extra.id,{...event,status:'cancelled',version:1})).toBe('updated')
      }
      expect(await away.updateEvent(event.id,{...event,status:'cancelled',version:1})).toBe('not_found')
      expect(await home.updateEvent(event.id,{...event,status:'cancelled',version:1})).toBe('updated')
      expect(await committee.updateDivision(event.id,'division',{name:'Jadwal',version:2})).toBe('conflict')
      expect(await committee.divisions(event.id)).toMatchObject({canManage:false,invitationRole:null})
      expect(await committee.history(event.id)).toEqual({entries:[],next:null})
      expect(await home.updateProgram(program.id,cancel)).toBe('updated')
      expect(await home.updateProgram(program.id,cancel)).toBe('conflict')
      expect(await home.createEvent({...event,id:'after-closure'})).toBe('conflict')
    }
    expect(pages[0]).toEqual(pages[1])
    for (const table of ['pora_program_audit','pora_event_audit','pora_event_access_closures','pora_division_audit']) {
      const sql=`SELECT actor_mandate_id FROM ${table} ORDER BY actor_mandate_id`
      const local=await d1db.prepare(sql).all()
      expect((await pg.query(sql)).rows).toEqual(local.results)
      expect(local.results).toHaveLength(table==='pora_event_access_closures' ? 21 : table==='pora_event_audit' ? 42 : 2)
    }
  },25_000)
})
