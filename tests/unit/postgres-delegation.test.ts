import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect,it } from 'vitest'
import { postgresDelegation,postgresInvitationAcceptance } from '../../apps/api/src/access/postgres-delegation'
import { delegationRoutes } from '../../apps/api/src/access/delegation-routes'
import { sessionCookie } from '../../apps/api/src/access/auth'
import { hashToken } from '../../apps/api/src/access/repository'
import { scopePostgres } from '../../apps/api/src/postgres/request-scope'
import { postgresNotifications } from '../../apps/api/src/access/postgres-notifications'
import { postgresSessions } from '../../apps/api/src/access/postgres-sessions'

const baseline=(file:string)=>readFile(new URL('../../database/postgres/'+file,import.meta.url),'utf8')

it('ports one-time invitations, renewal, handover and revocation with transactional audit and notices',async()=>{
  const pg=new PGlite()
  const exp=Math.floor(Date.now()/1000)+3600
  const id=(subject:string,email=subject+'@example.invalid')=>({subject,email,expiresAt:exp})
  const owner=id('owner'),pa=id('pa'),recipient=id('next'),blocked=id('blocked')
  const hash='a'.repeat(64)
  const expiry=(seconds:number)=>new Date(seconds*1000).toISOString()
  try {
    await pg.exec(await baseline('0001_iam_foundation.sql'))
    await pg.exec(await baseline('0003_iam_lifecycle.sql'))
    await pg.exec(await baseline('0004_pora_events.sql'))
    await pg.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('w','Workspace sintetis'),('other','Workspace luar');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',1),('blocked','blocked@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at) VALUES
        ('root','owner','w','owner',1,${exp+300}),('outside','owner','other','owner',1,${exp+300});
      INSERT INTO ayn_office.access_events VALUES ('w','e','Event sintetis');
    `)
    expect(await postgresSessions(pg).startSession(owner,hash,exp)).toBe(true)
    const repo=postgresDelegation(pg,owner,hash,'root')
    const wrong=postgresDelegation(pg,owner,hash,'outside')
    const accept=postgresInvitationAcceptance(pg)
    const input={email:pa.email,role:'assistant' as const,scopeId:null,membershipExpiresAt:expiry(exp-200)}
    expect(await repo.issue({...input,membershipExpiresAt:expiry(exp+900)})).toBeNull()
    expect(await repo.issue({...input,scopeId:'e'})).toBeNull()
    const [first,second]=await Promise.all([repo.issue(input),repo.issue(input)])
    const invite=first??second
    expect([first,second].filter(Boolean)).toHaveLength(1)
    expect(invite).not.toBeNull()
    if (!invite) throw new Error('Missing invitation')
    expect(await wrong.revokeInvitation(invite.id)).toBe(false)
    expect(await accept(id('impostor'),invite.token)).toBe(false)
    expect(await accept({ ...blocked,email:pa.email },invite.token)).toBe(false)

    await pg.exec(`ALTER TABLE ayn_office.access_audit ADD CONSTRAINT reject_grant CHECK (action<>'invitation.accepted')`)
    await expect(accept(pa,invite.token)).rejects.toMatchObject({code:'23514'})
    expect((await pg.query("SELECT subject FROM ayn_office.identities WHERE subject='pa'")).rows).toEqual([])
    expect((await pg.query("SELECT accepted_at FROM ayn_office.invitations WHERE id=$1",[invite.id])).rows).toEqual([{accepted_at:null}])
    await pg.exec('ALTER TABLE ayn_office.access_audit DROP CONSTRAINT reject_grant')
    expect((await Promise.all([accept(pa,invite.token),accept(pa,invite.token)])).sort()).toEqual([false,true])

    const paHash='b'.repeat(64)
    expect(await postgresSessions(pg).startSession(pa,paHash,exp-220)).toBe(true)
    const inbox=postgresNotifications(pg,pa,paHash)
    const granted=(await inbox.list({}))?.entries[0]
    expect(granted).toMatchObject({kind:'granted',scope:{workspaceName:'Workspace sintetis'}})
    const mark=await inbox.markRead(granted!.id)
    expect(mark).toBeTruthy()
    expect(await inbox.markRead(granted!.id)).toBe(mark)
    expect(await postgresNotifications(pg,owner,hash).markRead(granted!.id)).toBeNull()
    await pg.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at)
      VALUES ('lead','blocked','w','e','event_lead',$1,1,$2)`,[invite.id,exp-300])
    expect(await wrong.revokeMandate(invite.id)).toBe(false)
    const renewal={expectedExpiresAt:invite.membershipExpiresAt,expiresAt:expiry(exp-100)}
    expect(await repo.renewMandate(invite.id,renewal)).toBe('renewed')
    expect(await repo.renewMandate(invite.id,renewal)).toBe('conflict')
    expect(await repo.issueHandover(invite.id,{email:recipient.email,expectedExpiresAt:invite.membershipExpiresAt})).toBeNull()
    const transfer=await repo.issueHandover(invite.id,{email:recipient.email,expectedExpiresAt:renewal.expiresAt})
    if (!transfer) throw new Error('Missing handover')
    expect(await repo.handoverContinuity(invite.id)).toBeNull()
    expect(await repo.handoverContinuity(transfer.id)).toMatchObject({
      invitationId:transfer.id,state:'awaiting_acceptance',activeUntil:null,
    })
    expect(await wrong.handoverContinuity(transfer.id)).toBeNull()
    expect(await postgresDelegation(pg,owner,'f'.repeat(64),'root').handoverContinuity(transfer.id)).toBeNull()
    expect(await accept(recipient,transfer.token)).toBe(true)
    expect(await repo.handoverContinuity(transfer.id)).toMatchObject({
      state:'accepted_active', activeUntil:transfer.membershipExpiresAt,
    })
    expect((await pg.query("SELECT id,parent_id FROM ayn_office.active_mandates WHERE id='lead'")).rows)
      .toEqual([{id:'lead',parent_id:transfer.id}])
    expect(await inbox.list({})).toBeNull()
    expect(await inbox.markRead(granted!.id)).toBeNull()
    expect(await repo.revokeMandate(transfer.id)).toBe(true)
    expect(await repo.revokeMandate(transfer.id)).toBe(false)
    expect(await repo.handoverContinuity(transfer.id)).toMatchObject({
      state:'accepted_inactive',activeUntil:null,
    })
    expect((await pg.query("SELECT id FROM ayn_office.active_mandates WHERE id='lead'")).rows).toEqual([])
    const revoked=await repo.issue({...input,email:'unused@example.invalid'})
    if (!revoked) throw new Error('Missing revocation fixture')
    expect(await repo.revokeInvitation(revoked.id)).toBe(true)
    expect(await accept(id('unused'),revoked.token)).toBe(false)
    expect((await pg.query<{action:string}>('SELECT action FROM ayn_office.access_audit ORDER BY id')).rows.map(({action})=>action))
      .toEqual(['session.started','invitation.issued','invitation.accepted','session.started','mandate.renewed','invitation.issued',
        'mandate.revoked','mandate.handover.accepted','mandate.revoked','invitation.issued','invitation.revoked'])
    expect((await pg.query('SELECT kind,recipient_subject FROM ayn_office.access_notifications ORDER BY audit_id')).rows)
      .toEqual([
        {kind:'granted',recipient_subject:'pa'},{kind:'renewed',recipient_subject:'pa'},{kind:'revoked',recipient_subject:'pa'},
        {kind:'handover',recipient_subject:'next'},{kind:'revoked',recipient_subject:'next'},
      ])
  } finally {await pg.close()}
},25000)


it('serves the live successor state through the PostgreSQL delegation route without identity leakage',async()=>{
  const pg=new PGlite()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  const id=(subject:string)=>({subject,email:subject+'@example.invalid',expiresAt})
  const cookie='1'.repeat(64)
  const hash=await hashToken(cookie)
  const owner=id('fixture-owner')
  const next=id('fixture-next')
  try {
    for(const migration of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0011_staging_delegation_role','0022_staging_request_scope']) {
      await pg.exec(await baseline(migration+'.sql'))
    }
    await pg.exec(`INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Private fixture'),('fixture-other','Other');
      INSERT INTO ayn_office.identities VALUES ('fixture-owner','fixture-owner@example.invalid',1),('fixture-old','fixture-old@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('fixture-root','fixture-owner','fixture-office','owner',NULL,1,${expiresAt+600}),
        ('fixture-other-root','fixture-owner','fixture-other','owner',NULL,1,${expiresAt+600}),
        ('fixture-original','fixture-old','fixture-office','assistant','fixture-root',1,${expiresAt+200});`)
    expect(await postgresSessions(pg).startSession(owner,hash,expiresAt)).toBe(true)
    const repo=postgresDelegation(pg,owner,hash,'fixture-root')
    const transfer=await repo.issueHandover('fixture-original',{
      email:next.email,expectedExpiresAt:new Date((expiresAt+200)*1000).toISOString(),
    })
    if(!transfer)throw new Error('Missing synthetic handover')
    expect(await repo.handoverContinuity(transfer.id,true)).toMatchObject({
      state:'awaiting_acceptance',transition:{acceptedAt:null,
        predecessor:{mandateId:'fixture-original',state:'active',expiresAt:transfer.membershipExpiresAt}},
    })
    expect(await postgresInvitationAcceptance(pg)(next,transfer.token)).toBe(true)
    const audit=await pg.query('SELECT action,target_id FROM ayn_office.access_audit ORDER BY id')
    expect(audit.rows).toContainEqual({action:'mandate.handover.accepted',target_id:transfer.id})
    await pg.exec('SET ROLE ayn_staging_iam_agenda')
    const router=delegationRoutes(async assertion=>assertion===owner.subject?owner:undefined,
      (_env,identity,idHash,mandate)=>{
        const scope=postgresDelegation(scopePostgres(pg,identity.subject,cookie,mandate),identity,idHash,mandate)
        return {...scope,revoke:scope.revokeInvitation,async issueHandover(childId,input){
          const invitation=await scope.issueHandover(childId,input)
          return invitation?{outcome:'issued',invitation}:{outcome:'not_found'}
        }}
      })
    const path=(mandate:string)=>'/api/v1/access/delegation/'+mandate+'/invitations/'+transfer.id+'/continuity'
    const headers={'Cf-Access-Jwt-Assertion':owner.subject,Cookie:sessionCookie+'='+cookie}
    const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
    const response=await router.request(path('fixture-root'),{headers},env)
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const result=await response.json()
    expect(result).toMatchObject({invitationId:transfer.id,state:'accepted_active',activeUntil:transfer.membershipExpiresAt})
    expect(JSON.stringify(result)).not.toContain('@example.invalid')
    expect(result).not.toHaveProperty('transition')
    const optIn=path('fixture-root')+'?includePredecessor=yes'
    const withPredecessor=await router.request(optIn,{headers},env)
    expect(withPredecessor.status).toBe(200)
    expect(withPredecessor.headers.get('Cache-Control')).toBe('no-store')
    const transition=await withPredecessor.json()
    expect(transition).toMatchObject({state:'accepted_active',transition:{acceptedAt:expect.any(String),
      predecessor:{mandateId:'fixture-original',state:'replaced',expiresAt:transfer.membershipExpiresAt},
    }})
    expect(JSON.stringify(transition)).not.toContain('@example.invalid')
    expect(JSON.stringify(transition)).not.toContain(transfer.token)
    expect((await router.request(path('fixture-other-root')+'?includePredecessor=yes',{headers},env)).status).toBe(404)
    expect((await router.request(path('fixture-root')+'?identity=1',{headers},env)).status).toBe(400)
    expect((await router.request(optIn+'&includePredecessor=yes',{headers},env)).status).toBe(400)
    expect((await router.request(optIn,undefined,env)).status).toBe(401)
    await pg.exec('RESET ROLE')
    expect((await pg.query('SELECT action,target_id FROM ayn_office.access_audit ORDER BY id')).rows).toEqual(audit.rows)
    expect(await repo.revokeMandate(transfer.id)).toBe(true)
    expect(await repo.handoverContinuity(transfer.id,true)).toMatchObject({
      state:'accepted_inactive',activeUntil:null,transition:{predecessor:{state:'replaced'}},
    })
  } finally {await pg.close()}
},40000)
