import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {evaluateNativeConceptFixture} from '../../apps/api/test-support/fixture-native-concept-reader'

it('combines exact native document RLS and semantic fixture matches without extracting text or counting hidden documents',async()=>{
  const db=new PGlite()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  const token=(subject:string)=>({owner:'1',pa:'2',foreign:'3'}[subject]??'4').repeat(64)
  const subject=(id:string)=>'fixture-'+id
  const mandate=(id:string)=>'fixture-mandate-'+id
  const workspace='fixture-office'
  const foreign='fixture-other'
  try {
    for(const migration of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda',
      '0009_staging_iam_agenda_role','0022_staging_request_scope','0032_secretariat_documents',
      'proposals/secretariat_document_concept_provenance']) {
      await db.exec(await readFile(new URL('../../database/postgres/'+migration+'.sql',import.meta.url),'utf8'))
    }
    await db.transaction(async tx=>{
      await tx.query("INSERT INTO ayn_office.workspaces VALUES ($1,'Synthetic A'),($2,'Synthetic B')",[workspace,foreign])
      for(const id of ['owner','pa','foreign']){
        await tx.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[subject(id),id+'@example.invalid'])
        await tx.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
          [createHash('sha256').update(token(id)).digest('hex'),subject(id),expiresAt])
        await tx.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
          VALUES($1,$2,$3,$4,$5,1,$6)`,
        [mandate(id),subject(id),id==='foreign'?foreign:workspace,id==='pa'?'assistant':'owner',id==='pa'?mandate('owner'):null,expiresAt])
      }
      for(const version of ['fixture-taxonomy-v1','fixture-taxonomy-v0'])for(const concept of ['pelaporan-organisasi','rekonsiliasi-kas'])
        await tx.query(`INSERT INTO ayn_office.secretariat_concept_terms
          (workspace_id,taxonomy_version,concept_id,source_revision,reviewer_mandate_id) VALUES($1,$2,$3,'review-r1',$4)`,
        [workspace,version,concept,mandate('owner')])
      for(const [id,version,confidential] of [
        ['exact',1,false],['narrower',1,false],['unindexed',1,false],['stale',1,false],['stale',2,false],
        ['private',1,true],['ungranted',1,false],
      ] as const) {
        await tx.query(`INSERT INTO ayn_office.secretariat_document_versions
          (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
          VALUES($1,$2,$3,'document','general',$4,'PRIVATE LABEL','PRIVATE BODY','draft',$5)`,
        [workspace,subject(id),version,confidential?'confidential':'office',mandate('owner')])
        if(id!=='ungranted'&&(id!=='stale'||version===1))
          await tx.query(`INSERT INTO ayn_office.secretariat_concept_document_grants
            (workspace_id,document_id,document_version,mandate_id,granted_by_mandate_id) VALUES($1,$2,$3,$4,$5)`,
          [workspace,subject(id),version,mandate('pa'),mandate('owner')])
        if(['exact','narrower','private','ungranted','stale'].includes(id))
          await tx.query(`INSERT INTO ayn_office.secretariat_concept_labels
            (workspace_id,document_id,document_version,taxonomy_version,concept_id,reviewed_evidence_ref,reviewer_mandate_id)
            VALUES($1,$2,$3,$4,$5,'private-review-ref',$6)`,
          [workspace,subject(id),version,id==='stale'?'fixture-taxonomy-v0':'fixture-taxonomy-v1',
            id==='narrower'?'rekonsiliasi-kas':'pelaporan-organisasi',mandate('owner')])
      }
    })
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const access={
      identity:{subject:subject('pa'),email:'pa@example.invalid',expiresAt},sessionToken:token('pa'),workspaceId:workspace,mandateId:mandate('pa'),
    }
    const query={conceptId:'pelaporan-organisasi',includeNarrower:true}
    const report=await evaluateNativeConceptFixture(db,access,query)
    expect(report).toMatchObject({status:'ok',synthetic:true,matchCount:2,coverage:'partial',unindexedDocumentCount:1,
      matches:[{documentId:'fixture-exact',relation:'exact',distance:0,documentVersion:1},
        {documentId:'fixture-narrower',relation:'narrower',distance:2,documentVersion:1}]})
    expect(JSON.stringify(report)).not.toMatch(/body|subject|review-ref|fixture-private|fixture-stale|fixture-ungranted/i)
    expect(await evaluateNativeConceptFixture(db,access,{...query,includeNarrower:false})).toMatchObject({matchCount:1})
    for(const mismatch of [
      {...access,workspaceId:foreign},{...access,mandateId:mandate('owner')},
      {...access,sessionToken:token('foreign')},{...access,identity:{...access.identity,email:'owner@example.invalid'}},
    ]) expect(await evaluateNativeConceptFixture(db,mismatch,query)).toEqual({status:'not_found'})
    await db.exec('RESET ROLE')
    await db.query('UPDATE ayn_office.secretariat_concept_document_grants SET revoked_at=statement_timestamp() WHERE document_id=$1',[subject('exact')])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect(await evaluateNativeConceptFixture(db,access,query)).toMatchObject({matchCount:1,matches:[{documentId:'fixture-narrower'}]})
  } finally {
    await db.close()
  }
},45_000)
