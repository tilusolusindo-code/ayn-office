import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'

const roles={owner:'1',assistant:'2',outsider:'3',revoked:'4'} as const
type Person=keyof typeof roles
const token=(person:Person)=>roles[person].repeat(64)
const scope=(who:Person,mandate:string,cookie=token(who))=>({who,mandate,cookie})
const ownerA=scope('owner','fixture-owner-a')
const assistantA=scope('assistant','fixture-assistant-a')
const ownerB=scope('outsider','fixture-owner-b')
const expiresAt=Math.floor(Date.now()/1000)+3600
let db:PGlite

const fixtureDoc=(workspace:string,id:string,actor:string,classification='office',version=1,kind='document')=>
  db.query(`INSERT INTO ayn_office.secretariat_document_versions
    (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
    VALUES($1,$2,$3,$4,'general',$5,'Synthetic document','Fixture text is not queried','draft',$6)`,
    [workspace,id,version,kind,classification,actor])

const label=(workspace:string,id:string,reviewer:string,version=1,concept='fixture-budget')=>
  db.query(`INSERT INTO ayn_office.secretariat_concept_labels
    (workspace_id,document_id,document_version,taxonomy_version,concept_id,reviewed_evidence_ref,reviewer_mandate_id)
    VALUES($1,$2,$3,'fixture-v1',$4,'test-evidence',$5)`,[workspace,id,version,concept,reviewer])

const grant=(workspace:string,id:string,mandate:string,grantor:string,version=1,revoked=false)=>
  db.query(`INSERT INTO ayn_office.secretariat_concept_document_grants
    (workspace_id,document_id,document_version,mandate_id,granted_by_mandate_id,revoked_at)
    VALUES($1,$2,$3,$4,$5,CASE WHEN $6::boolean THEN statement_timestamp() END)`,
    [workspace,id,version,mandate,grantor,revoked])

const read=(actor=assistantA,statement=`SELECT workspace_id,document_id,document_version::int,taxonomy_version,concept_id
  FROM ayn_office.secretariat_concept_labels ORDER BY workspace_id,document_id`)=>db.transaction(async tx=>{
  await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.session_token',$2,true),set_config('ayn.mandate',$3,true)",
    [actor.who,actor.cookie,actor.mandate])
  return (await tx.query(statement)).rows
})

beforeAll(async()=>{
  db=new PGlite()
  const migrations=['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
    '0022_staging_request_scope','0032_secretariat_documents','proposals/secretariat_document_concept_provenance']
  for(const migration of migrations)
    await db.exec(await readFile(new URL('../../database/postgres/'+migration+'.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-a','Fixture A'),('fixture-b','Fixture B')")
  for(const who of Object.keys(roles) as Person[]) {
    await db.query("INSERT INTO ayn_office.identities VALUES($1,$2,1)",[who,who+'@example.invalid'])
    await db.query(`INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at,revoked_at)
      VALUES($1,$2,1,$3,$4)`,[createHash('sha256').update(token(who)).digest('hex'),who,expiresAt,who==='revoked'?2:null])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner-a','owner','fixture-a','owner',NULL,1,$1),
    ('fixture-assistant-a','assistant','fixture-a','assistant','fixture-owner-a',1,$1),
    ('fixture-assistant-other','assistant','fixture-a','assistant','fixture-owner-a',1,$1),
    ('fixture-revoked','revoked','fixture-a','assistant','fixture-owner-a',1,$1),
    ('fixture-owner-b','outsider','fixture-b','owner',NULL,1,$1)`,[expiresAt])
  await db.exec(`INSERT INTO ayn_office.secretariat_concept_terms
     (workspace_id,taxonomy_version,concept_id,source_revision,reviewer_mandate_id)
     VALUES('fixture-a','fixture-v1','fixture-budget','fixture-rev-a','fixture-owner-a'),
           ('fixture-b','fixture-v1','fixture-budget','fixture-rev-b','fixture-owner-b')`)
  await fixtureDoc('fixture-a','document-main','fixture-owner-a')
  await fixtureDoc('fixture-a','document-private','fixture-owner-a','confidential')
  await fixtureDoc('fixture-a','document-no-grant','fixture-owner-a')
  await fixtureDoc('fixture-a','document-versioned','fixture-owner-a')
  await fixtureDoc('fixture-a','document-versioned','fixture-owner-a','office',2)
  await fixtureDoc('fixture-a','document-revoked','fixture-owner-a')
  await fixtureDoc('fixture-a','template','fixture-owner-a','office',1,'template')
  await fixtureDoc('fixture-b','document-main','fixture-owner-b')
  for(const id of ['document-main','document-private','document-versioned','document-revoked','document-no-grant','template'])
    await label('fixture-a',id,'fixture-owner-a')
  await label('fixture-a','document-versioned','fixture-owner-a',2)
  await label('fixture-b','document-main','fixture-owner-b')
  for(const id of ['document-main','document-private','document-versioned','template'])
    await grant('fixture-a',id,'fixture-assistant-a','fixture-owner-a')
  await grant('fixture-a','document-revoked','fixture-assistant-a','fixture-owner-a',1,true)
  await grant('fixture-a','document-main','fixture-revoked','fixture-owner-a')
  await grant('fixture-a','document-versioned','fixture-owner-a','fixture-owner-a',2)
  await grant('fixture-b','document-main','fixture-owner-b','fixture-owner-b')

  await expect(label('fixture-a','document-main','fixture-owner-b')).rejects.toMatchObject({code:'23514'})
  await expect(label('fixture-a','document-no-grant','fixture-owner-a',1,'unapproved')).rejects.toMatchObject({code:'23503'})
  await expect(grant('fixture-a','document-no-grant','fixture-owner-b','fixture-owner-a')).rejects.toMatchObject({code:'23514'})
  await expect(grant('fixture-a','document-no-grant','fixture-assistant-a','fixture-assistant-a')).rejects.toMatchObject({code:'23514'})
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20000)
afterAll(async()=>{await db?.close()})

it('shows only exact-mandate grants that intersect current native document RLS and version',async()=>{
  expect(await read(assistantA)).toEqual([{
    workspace_id:'fixture-a',document_id:'document-main',document_version:1,taxonomy_version:'fixture-v1',concept_id:'fixture-budget',
  }])
  expect(await read(ownerA)).toEqual([{
    workspace_id:'fixture-a',document_id:'document-versioned',document_version:2,taxonomy_version:'fixture-v1',concept_id:'fixture-budget',
  }])
  expect(await read(ownerB)).toEqual([{
    workspace_id:'fixture-b',document_id:'document-main',document_version:1,taxonomy_version:'fixture-v1',concept_id:'fixture-budget',
  }])
})

it('fails closed for the same subject with another mandate, foreign cookie, revoked session and missing identity',async()=>{
  for(const actor of [
    scope('assistant','fixture-assistant-other'),scope('assistant','fixture-owner-b'),
    scope('assistant','fixture-assistant-a',token('owner')),scope('assistant','',token('assistant')),
    scope('revoked','fixture-revoked'),scope('assistant','fixture-assistant-a',''),
  ])expect(await read(actor)).toEqual([])
})

it('keeps unapproved governance, PII-bearing reviewer columns, and mutations inaccessible to the application role',async()=>{
  for(const statement of [
    'SELECT reviewer_mandate_id,reviewed_evidence_ref FROM ayn_office.secretariat_concept_labels',
    'SELECT granted_by_mandate_id FROM ayn_office.secretariat_concept_document_grants',
    'SELECT * FROM ayn_office.secretariat_concept_terms',
    'UPDATE ayn_office.secretariat_concept_document_grants SET revoked_at=NULL',
    'DELETE FROM ayn_office.secretariat_concept_labels',
  ])await expect(read(assistantA,statement)).rejects.toMatchObject({code:'42501'})
})
