import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect,it } from 'vitest'
import { postgresDelegation,postgresInvitationAcceptance } from '../../apps/api/src/access/postgres-delegation'
import { postgresSessions } from '../../apps/api/src/access/postgres-sessions'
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
    expect(await paDelegation.issue(invitation('late@example.invalid'),eventId)).toBeNull()
    expect(await postgresInvitationAcceptance(db)(identity('division'),division.token)).toBe(false)
    expect(await postgresInvitationAcceptance(db)(identity('other'),active.token)).toBe(true)
    expect((await db.query("SELECT action,actor_subject FROM ayn_office.access_audit WHERE action IN ('mandate.revoked','invitation.revoked') ORDER BY id")).rows)
      .toEqual([{action:'invitation.revoked',actor_subject:'owner'},{action:'mandate.revoked',actor_subject:'owner'}])
    expect((await db.query("SELECT count(*)::int AS total FROM ayn_office.pora_event_audit WHERE event_id=$1",[eventId])).rows)
      .toEqual([{total:2}])
  } finally {await db.close()}
},25000)
