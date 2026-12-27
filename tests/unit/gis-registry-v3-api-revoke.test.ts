import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect,it } from 'vitest'
import { delegationRoutes } from '../../apps/api/src/access/delegation-routes'
import { postgresDelegation } from '../../apps/api/src/access/postgres-delegation'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { postgresSessions } from '../../apps/api/src/access/postgres-sessions'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'

const baseline=(file:string)=>readFile(new URL('../../database/postgres/'+file,import.meta.url),'utf8')

it('revokes a delegated mandate through the authenticated PostgreSQL Worker API route with workspace serialization, audit and notification',async()=>{
  const pg=new PGlite()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  const cookie='7'.repeat(64)
  const hash=await hashToken(cookie)
  const owner={subject:'gis-api-owner',email:'gis-api-owner@example.invalid',expiresAt}
  try {
    for(const migration of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0022_staging_request_scope',
      '0053_mandate_role_change','0054_staging_mandate_role_change_role',
      '0055_mandate_lifecycle_audit_definer','0058_g09_access_hardening','0059_g09_mandate_transition_locking']) {
      await pg.exec(await baseline(migration+'.sql'))
    }
    await pg.exec(await baseline('proposals/gis_registry_v3_schema.sql'))
    await pg.exec(await baseline('proposals/gis_registry_v3_commands.sql'))
    await pg.exec(await baseline('proposals/gis_migration_a_registry_scope_commands_v1.sql'))
    await pg.exec(await baseline('proposals/gis_registry_v3_read_authorization.sql'))
    await pg.exec(await baseline('proposals/gis_registry_v3_geometry_storage.sql'))
    await pg.exec(await baseline('proposals/gis_registry_v3_security_owners.sql'))
    await pg.exec(await readFile(new URL('../postgres/gis-registry-v3-definer-role.sql',import.meta.url),'utf8'))

    await pg.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('gis-api-workspace','GIS API fixture');
      INSERT INTO ayn_office.identities VALUES
        ('gis-api-owner','gis-api-owner@example.invalid',1),
        ('gis-api-target','gis-api-target@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
        ('gis-api-root','gis-api-owner','gis-api-workspace',NULL,NULL,'owner',NULL,1,${expiresAt+600}),
        ('gis-api-child','gis-api-target','gis-api-workspace',NULL,NULL,'assistant','gis-api-root',1,${expiresAt+300});
    `)
    expect(await postgresSessions(pg).startSession(owner,hash,expiresAt)).toBe(true)

    await pg.exec('SET ROLE ayn_staging_iam_agenda')

    const router=delegationRoutes(
      async assertion=>assertion===owner.subject?owner:undefined,
      (_env,identity,idHash,mandate)=>{
        const scoped=scopePostgres(pg,identity.subject,cookie,mandate)
        const delegation=postgresDelegation(scoped,identity,idHash,mandate)
        return {
          ...delegation,
          revoke:(invitationId:string)=>delegation.revokeInvitation(invitationId),
          issueHandover:async (childId,input)=>{
            const invitation=await delegation.issueHandover(childId,input)
            if(invitation)return {outcome:'issued',invitation}
            return {outcome:await delegation.canManageChild(childId)?'conflict':'not_found'}
          },
        }
      },
    )
    const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
    const headers={'Cf-Access-Jwt-Assertion':owner.subject,Cookie:sessionCookie+'='+cookie,Origin:'http://localhost'}
    await pg.exec('BEGIN')
    await pg.exec(`
      SET LOCAL ROLE ayn_gis_registry_definer;
      SELECT set_config('ayn.subject','gis-api-owner',true);
      SELECT set_config('ayn.session_token',${"'"+"7".repeat(64)+"'"},true);
      SELECT set_config('ayn.mandate','gis-api-root',true);
    `)
    expect((await pg.query("SELECT mandate_id,actor_subject FROM ayn_office.gis_require_registry_actor_pair('gis-api-workspace','gis-api-child')")).rows)
      .toEqual([{mandate_id:'gis-api-root',actor_subject:'gis-api-owner'}])
    await pg.exec('ROLLBACK')

    const response=await router.request(
      '/api/v1/access/delegation/gis-api-root/mandates/gis-api-child',
      {method:'DELETE',headers},
      env,
    )
    expect(response.status).toBe(204)

    await pg.exec('RESET ROLE')
    expect((await pg.query("SELECT id FROM ayn_office.active_mandates WHERE id='gis-api-child'")).rows).toEqual([])

    await pg.exec('BEGIN')
    await pg.exec(`
      SET LOCAL ROLE ayn_gis_registry_definer;
      SELECT set_config('ayn.subject','gis-api-owner',true);
      SELECT set_config('ayn.session_token',${"'"+"7".repeat(64)+"'"},true);
      SELECT set_config('ayn.mandate','gis-api-root',true);
    `)
    await expect(pg.query("SELECT * FROM ayn_office.gis_require_registry_actor_pair('gis-api-workspace','gis-api-child')"))
      .rejects.toThrow(/GIS target mandate unavailable|GIS target delegation chain inactive/)
    await pg.exec('ROLLBACK')
    expect((await pg.query("SELECT revoked_at IS NOT NULL AS revoked FROM ayn_office.mandates WHERE id='gis-api-child'")).rows)
      .toEqual([{revoked:true}])
    expect((await pg.query("SELECT action,actor_subject,target_id FROM ayn_office.access_audit WHERE action='mandate.revoked'")).rows)
      .toEqual([{action:'mandate.revoked',actor_subject:'gis-api-owner',target_id:'gis-api-child'}])
    expect((await pg.query("SELECT kind,recipient_subject,mandate_id FROM ayn_office.access_notifications WHERE mandate_id='gis-api-child'")).rows)
      .toEqual([{kind:'revoked',recipient_subject:'gis-api-target',mandate_id:'gis-api-child'}])

    const replay=await router.request(
      '/api/v1/access/delegation/gis-api-root/mandates/gis-api-child',
      {method:'DELETE',headers},
      env,
    )
    expect(replay.status).toBe(404)
    expect((await pg.query("SELECT count(*)::int AS n FROM ayn_office.access_audit WHERE action='mandate.revoked'")).rows)
      .toEqual([{n:1}])
  } finally {
    await pg.close()
  }
},30000)
