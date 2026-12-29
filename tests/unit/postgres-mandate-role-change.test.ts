import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect,it } from 'vitest'
import { postgresDelegation } from '../../apps/api/src/access/postgres-delegation'
import { hashToken } from '../../apps/api/src/access/repository'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'
import { postgresSessions } from '../../apps/api/src/access/postgres-sessions'

const baseline=(file:string)=>readFile(new URL('../../database/postgres/'+file,import.meta.url),'utf8')

it('moves a person to a workspace-level role in one audited step and refuses everything unproven',async()=>{
  const pg=new PGlite()
  const exp=Math.floor(Date.now()/1000)+3600
  const id=(subject:string)=>({subject,email:subject+'@example.invalid',expiresAt:exp})
  const owner=id('owner'),pa=id('pa'),solo=id('solo'),cookie='1'.repeat(64),paCookie='2'.repeat(64),soloCookie='3'.repeat(64)
  const ownerHash=await hashToken(cookie),paHash=await hashToken(paCookie),soloHash=await hashToken(soloCookie)
  try {
    for(const migration of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0022_staging_request_scope',
      '0053_mandate_role_change','0054_staging_mandate_role_change_role','0055_mandate_lifecycle_audit_definer','0058_g09_access_hardening','0059_g09_mandate_transition_locking']) {
      await pg.exec(await baseline(migration+'.sql'))
    }
    await pg.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('w','Kantor sintetis'),('x','Kantor luar');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1),('pa','pa@example.invalid',1),
        ('lead','lead@example.invalid',1),('solo','solo@example.invalid',1),('divl','divl@example.invalid',1),
        ('xowner','xowner@example.invalid',1),('xpa','xpa@example.invalid',1);
      INSERT INTO ayn_office.access_events VALUES ('w','e','Event sintetis'),('x','xe','Event luar');
      INSERT INTO ayn_office.access_divisions VALUES ('w','e','d','Divisi sintetis');
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('root','owner','w',NULL,NULL,'owner',NULL,1,${exp+600}),
        ('asst','pa','w',NULL,NULL,'assistant','root',1,${exp+500}),
        ('lead','lead','w','e',NULL,'event_lead','asst',1,${exp+400}),
        ('solo','solo','w','e',NULL,'event_lead','asst',1,${exp+300}),
        ('divl','divl','w','e','d','division_lead','lead',1,${exp+200}),
        ('xroot','xowner','x',NULL,NULL,'owner',NULL,1,${exp+600}),
        ('xasst','xpa','x',NULL,NULL,'assistant','xroot',1,${exp+500});`)
    expect(await postgresSessions(pg).startSession(owner,ownerHash,exp)).toBe(true)
    expect(await postgresSessions(pg).startSession(pa,paHash,exp)).toBe(true)
    expect(await postgresSessions(pg).startSession(solo,soloHash,exp)).toBe(true)
    await pg.exec('SET ROLE ayn_staging_iam_agenda')
    const as=(who:typeof owner,token:string,hash:string,mandate:string)=>
      postgresDelegation(scopePostgres(pg,who.subject,token,mandate),who,hash,mandate)
    const ownerRepo=as(owner,cookie,ownerHash,'root')
    const paRepo=as(pa,paCookie,paHash,'asst')
    const change=(target:string,expectedRole:string,role:string)=>
      ownerRepo.changeRole(target,{expectedRole,role} as never)

    // A forged subject GUC without a live session must not cross the SECURITY DEFINER boundary.
    await pg.exec("SELECT set_config('ayn.subject','owner',false), set_config('ayn.session_token','" + "f".repeat(64) + "',false)")
    const forged = await pg.query<{outcome:string}>(
      "SELECT ayn_office.change_mandate_role('root','solo','event_lead','treasurer','forged-id') AS outcome")
    expect(forged.rows[0]?.outcome).toBe('not_found')
    await pg.exec("SELECT set_config('ayn.session_token','" + cookie + "',false)")

    // A valid session cannot substitute another person's mandate as its selected actor scope.
    const wrongMandateScoped=scopePostgres(pg,'owner',cookie,'asst')
    const wrongMandate=await wrongMandateScoped.query<{outcome:string}>(
      "SELECT ayn_office.change_mandate_role('root','solo','event_lead','treasurer','wrong-mandate-id') AS outcome")
    expect(wrongMandate.rows[0]?.outcome).toBe('not_found')

    // The owner sees every active descendant; an assistant still sees only direct children.
    const tree=await ownerRepo.listMandates(undefined,true,true)
    expect(tree?.entries.map(e=>e.id).sort()).toEqual(['asst','divl','lead','solo'])
    expect(tree?.summary?.active).toBe(4)
    expect((await ownerRepo.listMandates(undefined,false,false))?.entries.map(e=>e.id)).toEqual(['asst'])
    expect((await paRepo.listMandates(undefined,false,true))?.entries.map(e=>e.id).sort()).toEqual(['lead','solo'])

    // Refusals leave no trace.
    expect(await change('lead','event_lead','assistant')).toBe('has_children')
    expect(await change('solo','assistant','assistant')).toBe('conflict')
    expect(await change('solo','event_lead','event_lead')).toBe('conflict')
    expect(await change('solo','event_lead','owner')).toBe('invalid_role')
    expect(await change('solo','event_lead','member')).toBe('invalid_role')
    expect(await change('root','owner','assistant')).toBe('not_found')
    expect(await change('xasst','assistant','treasurer')).toBe('not_found')
    expect(await change('missing','assistant','treasurer')).toBe('not_found')
    expect(await paRepo.changeRole('solo',{expectedRole:'event_lead',role:'assistant'})).toBe('not_found')
    await pg.exec('RESET ROLE')
    expect((await pg.query("SELECT count(*)::int AS n FROM ayn_office.access_audit WHERE action='mandate.role_changed'")).rows[0])
      .toEqual({n:0})
    await pg.exec('SET ROLE ayn_staging_iam_agenda')

    // Success: new workspace-level mandate under the owner, old one closed, audited, notified as granted.
    expect(await change('solo','event_lead','treasurer')).toBe('changed')
    expect(await change('solo','event_lead','treasurer')).toBe('not_found')
    await pg.exec('RESET ROLE')
    const active=await pg.query<{role:string;parent_id:string;expires_at:number|string;event_id:string|null}>(
      "SELECT role,parent_id,expires_at,event_id FROM ayn_office.active_mandates WHERE subject='solo'")
    expect(active.rows).toHaveLength(1)
    expect(active.rows[0]).toMatchObject({role:'treasurer',parent_id:'root',event_id:null})
    expect(Number(active.rows[0]!.expires_at)).toBe(exp+300)
    expect((await pg.query("SELECT revoked_at IS NOT NULL AS closed FROM ayn_office.mandates WHERE id='solo'")).rows[0])
      .toEqual({closed:true})
    const audit=await pg.query<{action:string;actor_subject:string;previous_mandate_id:string|null}>(
      "SELECT action,actor_subject,previous_mandate_id FROM ayn_office.access_audit WHERE action LIKE 'mandate.%' ORDER BY id")
    expect(audit.rows).toEqual([{action:'mandate.role_changed',actor_subject:'owner',previous_mandate_id:'solo'}])
    expect((await pg.query("SELECT kind,recipient_subject FROM ayn_office.access_notifications")).rows)
      .toEqual([{kind:'granted',recipient_subject:'solo'}])
    // Closing a mandate that a role change replaced is never reported as a revocation.
    expect((await pg.query("SELECT count(*)::int AS n FROM ayn_office.access_audit WHERE action='mandate.revoked'")).rows[0])
      .toEqual({n:0})

    // Notification visibility is bound to the verified recipient, not the broad runtime role.
    await pg.exec('SET ROLE ayn_staging_iam_agenda')
    const ownerScoped=scopePostgres(pg,'owner',cookie,'root')
    const soloScoped=scopePostgres(pg,'solo',soloCookie,'new-solo-mandate')
    expect((await ownerScoped.query("SELECT id FROM ayn_office.access_notifications WHERE recipient_subject='solo'")).rows).toHaveLength(0)
    expect((await soloScoped.query("SELECT id FROM ayn_office.access_notifications WHERE recipient_subject='solo'")).rows).toHaveLength(1)
    await ownerScoped.query("UPDATE ayn_office.access_notifications SET read_at=1 WHERE recipient_subject='solo'")
    expect((await soloScoped.query("SELECT read_at FROM ayn_office.access_notifications WHERE recipient_subject='solo'")).rows[0])
      .toEqual({read_at:null})
    await soloScoped.query("UPDATE ayn_office.access_notifications SET read_at=1 WHERE recipient_subject='solo'")
    expect((await soloScoped.query("SELECT read_at FROM ayn_office.access_notifications WHERE recipient_subject='solo'")).rows[0])
      .toEqual({read_at:1})
    await pg.exec('RESET ROLE')
  } finally {await pg.close()}
},30000)

it('lets the runtime role revoke a mandate: audited and notified without read access to the audit table',async()=>{
  const pg=new PGlite()
  const exp=Math.floor(Date.now()/1000)+3600
  try {
    for(const migration of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0022_staging_request_scope',
      '0053_mandate_role_change','0054_staging_mandate_role_change_role','0055_mandate_lifecycle_audit_definer','0058_g09_access_hardening']) {
      await pg.exec(await baseline(migration+'.sql'))
    }
    await pg.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('w','Kantor sintetis');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1),('pa','pa@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('root','owner','w',NULL,NULL,'owner',NULL,1,${exp+600}),
        ('asst','pa','w',NULL,NULL,'assistant','root',1,${exp+500});`)
    await pg.exec(`INSERT INTO ayn_office.invitations(id,token_hash,email,workspace_id,role,parent_id,issued_at,expires_at,membership_expires_at)
      VALUES ('inv','${'a'.repeat(64)}','new@example.invalid','w','assistant','root',1,${exp+100},${exp+100})`)
    await pg.exec('SET ROLE ayn_staging_iam_agenda')
    // A forged role-change audit row must not suppress the genuine lifecycle revoke audit.
    await pg.exec(`INSERT INTO ayn_office.access_audit(action,actor_subject,target_id,occurred_at,previous_mandate_id)
      VALUES ('mandate.role_changed','owner','asst',ayn_office.epoch_seconds(),'asst')`)
    // Every lifecycle write the API makes as the runtime role: renew, revoke, withdraw an invitation.
    await pg.exec(`UPDATE ayn_office.mandates SET expires_at=${exp+550} WHERE id='asst'`)
    await pg.exec('UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds() WHERE id=\'asst\'')
    await pg.exec('UPDATE ayn_office.invitations SET revoked_at=ayn_office.epoch_seconds() WHERE id=\'inv\'')
    await pg.exec('RESET ROLE')
    expect((await pg.query("SELECT action FROM ayn_office.access_audit ORDER BY id")).rows.map(r=>(r as {action:string}).action))
      .toEqual(['invitation.issued','mandate.role_changed','mandate.renewed','mandate.revoked','invitation.revoked'])
    expect((await pg.query("SELECT action,actor_subject FROM ayn_office.access_audit WHERE target_id='asst' AND action='mandate.revoked'")).rows)
      .toEqual([{action:'mandate.revoked',actor_subject:'owner'}])
    expect((await pg.query("SELECT kind,recipient_subject FROM ayn_office.access_notifications WHERE mandate_id='asst' ORDER BY audit_id")).rows)
      .toEqual([{kind:'granted',recipient_subject:'pa'},{kind:'renewed',recipient_subject:'pa'},{kind:'revoked',recipient_subject:'pa'}])
  } finally { await pg.close() }
})


it('refuses a mandate revoked before the role transition and leaves no orphan role-change marker',async()=>{
  const pg=new PGlite()
  const exp=Math.floor(Date.now()/1000)+3600
  const cookie='4'.repeat(64),hash=await hashToken(cookie)
  const owner={subject:'owner',email:'owner@example.invalid',expiresAt:exp}
  try {
    for(const migration of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0022_staging_request_scope',
      '0053_mandate_role_change','0054_staging_mandate_role_change_role','0055_mandate_lifecycle_audit_definer',
      '0058_g09_access_hardening','0059_g09_mandate_transition_locking']) {
      await pg.exec(await baseline(migration+'.sql'))
    }
    await pg.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('w','Kantor sintetis');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1),('solo','solo@example.invalid',1);
      INSERT INTO ayn_office.access_events VALUES ('w','e','Event sintetis');
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('root','owner','w',NULL,NULL,'owner',NULL,1,${exp+600}),
        ('solo','solo','w','e',NULL,'event_lead','root',1,${exp+300});`)
    expect(await postgresSessions(pg).startSession(owner,hash,exp)).toBe(true)
    await pg.exec('SET ROLE ayn_staging_iam_agenda')
    const scoped=scopePostgres(pg,'owner',cookie,'root')
    await scoped.query("UPDATE ayn_office.mandates SET revoked_at=ayn_office.epoch_seconds() WHERE id='solo'")
    const result=await scoped.query<{outcome:string}>(
      "SELECT ayn_office.change_mandate_role('root','solo','event_lead','treasurer','replacement') AS outcome")
    expect(result.rows[0]?.outcome).toBe('not_found')
    await pg.exec('RESET ROLE')
    expect((await pg.query("SELECT count(*)::int AS n FROM ayn_office.mandates WHERE id='replacement'")).rows[0]).toEqual({n:0})
    expect((await pg.query("SELECT count(*)::int AS n FROM ayn_office.access_audit WHERE action='mandate.role_changed'")).rows[0]).toEqual({n:0})
    expect((await pg.query("SELECT count(*)::int AS n FROM ayn_office.mandate_role_change_context")).rows[0]).toEqual({n:0})
  } finally { await pg.close() }
},30000)





it('rolls back replacement, audit and marker when mandate revoke raises an error',async()=>{
  const pg=new PGlite()
  const exp=Math.floor(Date.now()/1000)+3600
  const cookie='5'.repeat(64),hash=await hashToken(cookie)
  const owner={subject:'owner',email:'owner@example.invalid',expiresAt:exp}
  try {
    for(const migration of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0022_staging_request_scope',
      '0053_mandate_role_change','0054_staging_mandate_role_change_role','0055_mandate_lifecycle_audit_definer',
      '0058_g09_access_hardening','0059_g09_mandate_transition_locking']) {
      await pg.exec(await baseline(migration+'.sql'))
    }
    await pg.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('w','Kantor sintetis');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1),('pa','pa@example.invalid',1),('solo','solo@example.invalid',1);
      INSERT INTO ayn_office.access_events VALUES ('w','e','Event sintetis');
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('root','owner','w',NULL,NULL,'owner',NULL,1,${exp+600}),
        ('asst','pa','w',NULL,NULL,'assistant','root',1,${exp+500}),
        ('solo','solo','w','e',NULL,'event_lead','asst',1,${exp+300});
      CREATE FUNCTION ayn_office.fail_test_revoke() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.id='solo' AND NEW.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'synthetic revoke failure'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER fail_test_revoke BEFORE UPDATE ON ayn_office.mandates
      FOR EACH ROW EXECUTE FUNCTION ayn_office.fail_test_revoke();`)
    expect(await postgresSessions(pg).startSession(owner,hash,exp)).toBe(true)
    await pg.exec('SET ROLE ayn_staging_iam_agenda')
    const scoped=scopePostgres(pg,'owner',cookie,'root')
    await expect(scoped.query(
      "SELECT ayn_office.change_mandate_role('root','solo','event_lead','treasurer','replacement')"
    )).rejects.toThrow('synthetic revoke failure')
    await pg.exec('RESET ROLE')
    expect((await pg.query("SELECT count(*)::int AS n FROM ayn_office.mandates WHERE id='replacement'")).rows[0]).toEqual({n:0})
    expect((await pg.query<{revoked_at:number|null}>("SELECT revoked_at FROM ayn_office.mandates WHERE id='solo'")).rows[0]?.revoked_at).toBeNull()
    expect((await pg.query("SELECT count(*)::int AS n FROM ayn_office.access_audit WHERE action='mandate.role_changed'")).rows[0]).toEqual({n:0})
    expect((await pg.query("SELECT count(*)::int AS n FROM ayn_office.mandate_role_change_context")).rows[0]).toEqual({n:0})
  } finally { await pg.close() }
},30000)

