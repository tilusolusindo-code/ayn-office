import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { expect,it } from 'vitest'
import { postgresSessions } from '../../apps/api/src/access/postgres-sessions'

const migration = (name:string)=>readFile(new URL('../../database/postgres/'+name,import.meta.url),'utf8')

it('menyaring mandat serta undangan PostgreSQL dan menutup akses role publik', async ()=>{
  const pg = new PGlite()
  try {
    await pg.exec(await migration('0001_iam_foundation.sql'))
    await pg.exec(`
      SET search_path TO ayn_office, public;
      INSERT INTO workspaces VALUES ('inside','Kantor sintetis'),('outside','Luar');
      INSERT INTO identities VALUES
        ('owner','owner@example.invalid',epoch_seconds()),('pa','pa@example.invalid',epoch_seconds());
      INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
        ('root','owner','inside','owner',NULL,epoch_seconds()-100,epoch_seconds()+900),
        ('pa-valid','pa','inside','assistant','root',epoch_seconds()-100,epoch_seconds()+800),
        ('pa-cross','pa','outside','assistant','root',epoch_seconds()-100,epoch_seconds()+800),
        ('pa-too-long','pa','inside','assistant','root',epoch_seconds()-100,epoch_seconds()+950);
      INSERT INTO invitations(id,token_hash,email,workspace_id,role,parent_id,issued_at,expires_at,membership_expires_at,replaces_mandate_id) VALUES
        ('handover',repeat('1',64),'new@example.invalid','inside','assistant','root',epoch_seconds()-100,epoch_seconds()+100,
          (SELECT expires_at FROM mandates WHERE id='pa-valid'),'pa-valid'),
        ('outside-attempt',repeat('2',64),'new@example.invalid','outside','assistant','root',epoch_seconds()-100,epoch_seconds()+100,epoch_seconds()+200,NULL);
    `)
    expect((await pg.query('SELECT id FROM active_mandates ORDER BY id')).rows).toEqual([{id:'pa-valid'},{id:'root'}])
    expect((await pg.query('SELECT id FROM redeemable_invitations')).rows).toEqual([{id:'handover'}])
    await pg.exec(`
      CREATE ROLE public_client;
      GRANT USAGE ON SCHEMA ayn_office TO public_client;
      GRANT SELECT ON mandates,active_mandates,access_delegation_rules TO public_client;
      GRANT EXECUTE ON FUNCTION epoch_seconds() TO public_client;
      SET ROLE public_client;
    `)
    expect((await pg.query('SELECT id FROM mandates')).rows).toEqual([])
    expect((await pg.query('SELECT id FROM active_mandates')).rows).toEqual([])
    await expect(pg.exec("INSERT INTO workspaces VALUES ('x','Luar')")).rejects.toMatchObject({code:'42501'})
    await pg.exec("RESET ROLE; UPDATE mandates SET revoked_at=epoch_seconds() WHERE id='root'")
    expect((await pg.query('SELECT id FROM active_mandates')).rows).toEqual([])
    expect((await pg.query('SELECT id FROM redeemable_invitations')).rows).toEqual([])
  } finally { await pg.close() }
},20000)

it('membuat bucket privat dan memblokir akses klien bahkan jika ada kebijakan luas',async()=>{
  const pg = new PGlite()
  try {
    await pg.exec(`
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE SCHEMA storage;
      CREATE TABLE storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      CREATE TABLE storage.objects(bucket_id text,name text);
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO authenticated,anon;
      GRANT SELECT ON storage.objects TO authenticated,anon;
      CREATE POLICY unrelated_policy ON storage.objects TO authenticated,anon USING (true);
    `)
    await pg.exec(await migration('0002_private_storage_bucket.sql'))
    expect((await pg.query("SELECT public,file_size_limit FROM storage.buckets WHERE id='ayn-office-private'")).rows)
      .toEqual([{public:false,file_size_limit:5242880}])
    await pg.exec("INSERT INTO storage.objects VALUES ('ayn-office-private','private-file'),('other','other-file'); SET ROLE authenticated;")
    expect((await pg.query("SELECT name FROM storage.objects")).rows).toEqual([{name:'other-file'}])
  } finally { await pg.close() }
},20000)

it('mencatat dan mencabut sesi PostgreSQL atomik, dengan akses yang dibatasi workspace',async()=>{
  const pg = new PGlite()
  try {
    await pg.exec(await migration('0001_iam_foundation.sql'))
    await pg.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('inner','Kantor sintetis'),('outside','Luar');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',ayn_office.epoch_seconds());
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,starts_at,expires_at) VALUES
        ('root','owner','inner','owner',ayn_office.epoch_seconds()-100,ayn_office.epoch_seconds()+600);
      INSERT INTO ayn_office.access_events VALUES ('inner','meeting','Rapat sintetis'),('outside','external','Luar');
      INSERT INTO ayn_office.access_divisions VALUES ('inner','meeting','team','Tim sintetis');
    `)
    const sessions=postgresSessions(pg)
    const expiresAt=Math.floor(Date.now()/1000)+480
    const identity={subject:'owner',email:'owner@example.invalid',expiresAt}
    const id='a'.repeat(64)
    const failed='b'.repeat(64)
    await pg.exec("ALTER TABLE ayn_office.access_audit ADD CONSTRAINT test_audit_failure CHECK (action<>'session.started')")
    await expect(sessions.startSession(identity,failed,expiresAt)).rejects.toMatchObject({code:'23514'})
    expect((await pg.query('SELECT id_hash FROM ayn_office.sessions')).rows).toEqual([])
    await pg.exec('ALTER TABLE ayn_office.access_audit DROP CONSTRAINT test_audit_failure')
    expect(await sessions.startSession({...identity,email:'wrong@example.invalid'},id,expiresAt)).toBe(false)
    expect((await Promise.all([sessions.startSession(identity,id,expiresAt),sessions.startSession(identity,id,expiresAt)])).sort())
      .toEqual([false,true])
    expect(await sessions.listMandates(identity,id)).toMatchObject([{id:'root',workspaceId:'inner',eventId:null,role:'owner'}])
    expect(await sessions.canReadScope(identity,id,'inner','meeting','team')).toBe(true)
    expect(await sessions.canReadScope(identity,id,'inner','external',null)).toBe(false)
    expect(await sessions.canReadScope(identity,id,'outside','external',null)).toBe(false)
    expect(await sessions.canReadScope(identity,id,'inner','meeting','missing')).toBe(false)
    await Promise.all([sessions.revokeSession(id),sessions.revokeSession(id)])
    expect(await sessions.listMandates(identity,id)).toEqual([])
    expect(await sessions.canReadScope(identity,id,'inner','meeting','team')).toBe(false)
    expect((await pg.query('SELECT action FROM ayn_office.access_audit ORDER BY id')).rows)
      .toEqual([{action:'session.started'},{action:'session.revoked'}])
  } finally {await pg.close()}
},20000)
