import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import type {QueryClient} from '../../apps/api/src/access/postgres-delegation'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import type {PostgresStagingBindings} from '../../apps/api/src/postgres-staging'

it('returns no Secretariat PDF until an audit for the exact final version commits under a current session',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000), expiry=now+3600
  const origin='https://office-fixture.example.invalid'
  const env:PostgresStagingBindings={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',
    ACCESS_AUDIENCE:'a'.repeat(64),AYN_HYPERDRIVE:{connectionString:'synthetic-local'}}
  const identity={subject:'fixture-owner',email:'fixture-owner@example.invalid',expiresAt:expiry}
  const token='1'.repeat(64), second='2'.repeat(64), digest=await hashToken(token)
  const documents='/api/v1/secretariat/fixture-owner/documents'
  const id=crypto.randomUUID()
  const title='Synthetic working paper'
  const body='Only a synthetic final record.'
  let attempts=0
  let acceptedStatements=0
  let revokeAfterRead=false
  let didRevoke=false
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
      '0009_staging_iam_agenda_role','0022_staging_request_scope','0032_secretariat_documents']){
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.exec(`INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Private fixture');
      INSERT INTO ayn_office.identities VALUES ('fixture-owner','fixture-owner@example.invalid',1);
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at)
        VALUES ('fixture-owner','fixture-owner','fixture-office','owner',1,${expiry});
      CREATE TABLE ayn_office.synthetic_allowed_export (id text PRIMARY KEY);
      ALTER TABLE ayn_office.secretariat_document_exports ADD CONSTRAINT synthetic_audit_outage
        FOREIGN KEY (id) REFERENCES ayn_office.synthetic_allowed_export(id) DEFERRABLE INITIALLY DEFERRED;`)
    for(const hash of [digest,await hashToken(second)]) await db.query(
      'INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,$3,$4)',
      [hash,identity.subject,now-1,expiry])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const worker=createPostgresStaging(async assertion=>assertion===identity.subject?identity:undefined,
      ()=>({query:db.query.bind(db),close:async()=>{},async transaction(operation){
        let readDetail=false
        const result=await db.transaction(tx=>operation({
          async query<Row>(sql:string,params?:Parameters<QueryClient['query']>[1]){
            if (sql.includes('d.content,d.source_template_id')) readDetail=true
            const audit=sql.includes('INSERT INTO ayn_office.secretariat_document_exports')
            if (audit) attempts++
            const result=await tx.query<Row>(sql,params)
            if (audit&&result.rows.length) acceptedStatements++
            return result
          },
        }))
        if (revokeAfterRead&&readDetail) {
          // The read has completed; make the genuine audit statement reauthorize against a revoked session.
          revokeAfterRead=false
          await db.exec('RESET ROLE')
          try {
            await db.query('UPDATE ayn_office.sessions SET revoked_at=$1 WHERE id_hash=$2',[now,digest])
            didRevoke=true
          } finally {await db.exec('SET ROLE ayn_staging_iam_agenda')}
        }
        return result
      }}))
    const request=(path:string,method='GET',input?:unknown,cookie=token)=>worker.fetch(new Request(origin+path,{
      method,headers:{Origin:origin,'Cf-Access-Jwt-Assertion':identity.subject,Cookie:sessionCookie+'='+cookie,
        ...(input===undefined?{}:{'Content-Type':'application/json'})},
      body:input===undefined?undefined:JSON.stringify(input),
    }),env)
    const record=documents+'/'+id
    const blockedPdf=async(response:Response,status:number,code:string)=>{
      expect(response.status).toBe(status)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(response.headers.get('Content-Type')).toContain('application/json')
      expect(response.headers.get('Content-Disposition')).toBeNull()
      expect(await response.text()).toBe(JSON.stringify({error:{code}}))
    }
    expect((await request(documents,'POST',{id,title,content:body,kind:'document',category:'minutes',confidentiality:'confidential'})).status).toBe(201)
    expect((await request(record+'/finalize','POST',{version:1})).status).toBe(204)
    await blockedPdf(await request(record+'/pdf','POST',{version:1}),409,'conflict')
    expect(attempts).toBe(0)
    await blockedPdf(await request(record+'/pdf','POST',{version:2}),503,'unavailable')
    expect(attempts).toBe(1)
    expect(acceptedStatements).toBe(1) // INSERT returned; the deferred constraint failed only at COMMIT.
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT document_id FROM ayn_office.secretariat_document_exports')).rows).toEqual([])
    await db.exec(`ALTER TABLE ayn_office.secretariat_document_exports DROP CONSTRAINT synthetic_audit_outage;
      SET ROLE ayn_staging_iam_agenda;`)

    revokeAfterRead=true
    await blockedPdf(await request(record+'/pdf','POST',{version:2}),404,'not_found')
    expect(didRevoke).toBe(true)
    expect(attempts).toBe(2)
    expect(acceptedStatements).toBe(1)
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT document_id FROM ayn_office.secretariat_document_exports')).rows).toEqual([])
    await db.exec('SET ROLE ayn_staging_iam_agenda')

    const authorized=await request(record+'/pdf','POST',{version:2},second)
    expect(authorized.status).toBe(200)
    expect(authorized.headers.get('Cache-Control')).toBe('no-store')
    expect(authorized.headers.get('Content-Type')).toBe('application/pdf')
    expect(authorized.headers.get('Content-Disposition')).toBe('attachment; filename="dokumen-v2.pdf"')
    expect((await authorized.text()).startsWith('%PDF-')).toBe(true)
    expect(attempts).toBe(3)
    expect(acceptedStatements).toBe(2)
    await db.exec('RESET ROLE')
    expect((await db.query(`SELECT document_id,version::int,actor_mandate_id
      FROM ayn_office.secretariat_document_exports`)).rows).toEqual([
      {document_id:id,version:2,actor_mandate_id:'fixture-owner'},
    ])
  }finally {await db.close()}
},60_000)
