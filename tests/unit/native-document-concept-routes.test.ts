import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {nativeDocumentConceptPage} from '../../packages/contracts/src/native-document-concept'
import {expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {nativeDocumentConceptRoutes} from '../../apps/api/src/secretariat/native-document-concept-routes'

it('rehearses native reviewed taxonomy retrieval at the exact current-version RLS boundary',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000)
  const expiresAt=now+3600
  const workspace='native-office'
  const other='native-other'
  const people=['owner','pa','foreign'] as const
  type Person=typeof people[number]
  const id=(n:number)=>'abf00000-0000-4000-8000-'+String(n).padStart(12,'0')
  const token=(who:Person)=>String(people.indexOf(who)+1).repeat(64)
  const subject=(who:Person)=>'native-subject-'+who
  const mandate=(who:Person)=>'native-mandate-'+who
  const email=(who:Person)=>who+'@example.invalid'
  const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
  try {
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
      '0022_staging_request_scope','0032_secretariat_documents','proposals/secretariat_document_concept_provenance']){
      await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
    }
    await db.transaction(async tx=>{
      await tx.query("INSERT INTO ayn_office.workspaces VALUES($1,'Synthetic A'),($2,'Synthetic B')",[workspace,other])
      for(const who of people){
        await tx.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[subject(who),email(who)])
        await tx.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
          [createHash('sha256').update(token(who)).digest('hex'),subject(who),expiresAt])
        await tx.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
          VALUES($1,$2,$3,$4,$5,1,$6)`,[mandate(who),subject(who),who==='foreign'?other:workspace,
            who==='pa'?'assistant':'owner',who==='pa'?mandate('owner'):null,expiresAt])
      }
      await tx.query(`INSERT INTO ayn_office.secretariat_concept_terms
        (workspace_id,taxonomy_version,concept_id,source_revision,reviewer_mandate_id)
        SELECT $1,'governed-taxonomy-v1',concept,'private-source-r1',$2
        FROM unnest(ARRAY['rekonsiliasi-kas','pelaporan-organisasi','unknown-label']) AS t(concept)`,[workspace,mandate('owner')])
      for(const [n,version,classification,kind,category] of [
        [1,1,'office','document','receipt'],[2,1,'office','document','receipt'],[3,1,'confidential','document','receipt'],
        [4,1,'office','document','receipt'],[4,2,'office','document','receipt'],[5,1,'office','document','receipt'],
        [6,1,'office','template','receipt'],[7,1,'office','document','budget'],[8,1,'office','document','receipt'],
      ] as const){
        await tx.query(`INSERT INTO ayn_office.secretariat_document_versions
          (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
          VALUES($1,$2,$3,$4,$5,$6,'PRIVATE TITLE','PRIVATE BODY','draft',$7)`,
          [workspace,id(n),version,kind,category,classification,mandate('owner')])
        if(n!==5&&version===1){
          for(const who of ['owner','pa'] as const)await tx.query(`INSERT INTO ayn_office.secretariat_concept_document_grants
            (workspace_id,document_id,document_version,mandate_id,granted_by_mandate_id) VALUES($1,$2,$3,$4,$5)`,
            [workspace,id(n),version,mandate(who),mandate('owner')])
        }
        if(n!==2&&version===1){
          await tx.query(`INSERT INTO ayn_office.secretariat_concept_facets
            (workspace_id,document_id,document_version,taxonomy_version,module,division,reviewed_evidence_ref,reviewer_mandate_id)
            VALUES($1,$2,$3,'governed-taxonomy-v1','finance','finance','private-review-ref',$4)`,
            [workspace,id(n),version,mandate('owner')])
        }
        if(n===1||n===3||n===5||n===8)await tx.query(`INSERT INTO ayn_office.secretariat_concept_labels
          (workspace_id,document_id,document_version,taxonomy_version,concept_id,reviewed_evidence_ref,reviewer_mandate_id)
          VALUES($1,$2,$3,'governed-taxonomy-v1',$5,'private-evidence',$4)`,
          [workspace,id(n),version,mandate('owner'),n===8?'unknown-label':'rekonsiliasi-kas'])
      }
      await tx.query(`INSERT INTO ayn_office.secretariat_concept_labels VALUES
        ($1,$2,1,'governed-taxonomy-v1','pelaporan-organisasi','private-evidence',$3,statement_timestamp())`,
        [workspace,id(7),mandate('owner')])
    })
    await expect(db.query(`INSERT INTO ayn_office.secretariat_concept_facets
      (workspace_id,document_id,document_version,taxonomy_version,module,division,reviewed_evidence_ref,reviewer_mandate_id)
      VALUES($1,$2,1,'governed-taxonomy-v1','finance','finance','private-review-ref',$3)`,[workspace,id(2),mandate('pa')]))
      .rejects.toMatchObject({code:'23514'})
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const router=nativeDocumentConceptRoutes(async name=>{
      const who=people.find(member=>member===name)
      return who?{subject:subject(who),email:email(who),expiresAt}:undefined
    },db)
    const filter='module=finance&division=finance&documentType=receipt&concept=rekonsiliasi-kas'
    const req=(who:Person,params=filter,scope=workspace,selected=who,mode='development',sessionWho=who)=>
      router.request('https://ayn-native.invalid/api/v1/workspaces/'+scope+'/mandates/'+mandate(selected)+'/document-concepts?'+params,{
        headers:{'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+token(sessionWho)},
      },{...env,APP_MODE:mode})
    const response=await req('pa')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const body=nativeDocumentConceptPage.parse(await response.json())
    expect(body).toEqual({
      taxonomyVersion:'governed-taxonomy-v1',coverage:'partial',unreviewedCount:2,next:null,
      entries:[{id:id(1),version:1,documentType:'receipt',classification:'office',module:'finance',division:'finance'}],
    })
    expect(JSON.stringify(body)).not.toMatch(/private|reviewer|evidence|title|content/i)
    const root='module=finance&concept=pelaporan-organisasi'
    const exact=nativeDocumentConceptPage.parse(await (await req('pa',root)).json())
    expect(exact.entries.map(x=>x.id)).toEqual([id(7)])
    expect(exact.entries[0]?.match).toBeUndefined()
    const expanded=nativeDocumentConceptPage.parse(await (await req('pa',root+'&includeNarrower=yes')).json())
    expect(expanded.entries.map(x=>[x.id,x.match])).toEqual([
      [id(1),{label:'rekonsiliasi-kas',relation:'narrower'}],
      [id(7),{label:'pelaporan-organisasi',relation:'exact'}],
    ])
    expect(expanded).toMatchObject({coverage:'partial',unreviewedCount:2})
    expect((await req('pa','module=finance&includeNarrower=yes')).status).toBe(400)
    expect((await req('pa',root+'&includeNarrower=no')).status).toBe(400)
    const owner=nativeDocumentConceptPage.parse(await (await req('owner',filter+'&classification=confidential')).json())
    expect(owner.entries.map(x=>x.id)).toEqual([id(3)])
    const forbidden=nativeDocumentConceptPage.parse(await (await req('pa',filter+'&classification=confidential')).json())
    expect(forbidden).toMatchObject({entries:[],coverage:'reviewed',unreviewedCount:0})
    for(const denied of [
      await req('pa',filter,other), await req('pa',filter,workspace,'owner'),
      await req('pa',filter,workspace,'pa','development','foreign'),
      await req('owner',filter,workspace,'owner','staging'),
    ])expect(denied.status).toBe(404)
    for(const invalid of [filter+'&text=body',filter+'&module=pora','module=invalid','']){
      expect((await req('pa',invalid)).status).toBe(400)
    }
    await expect(db.query('SELECT reviewed_evidence_ref FROM ayn_office.secretariat_concept_facets'))
      .rejects.toMatchObject({code:'42501'})
    await expect(db.query("UPDATE ayn_office.secretariat_concept_facets SET module='pora'"))
      .rejects.toMatchObject({code:'42501'})
    await db.exec('RESET ROLE')
    await db.query('UPDATE ayn_office.secretariat_concept_document_grants SET revoked_at=statement_timestamp() WHERE document_id=$1 AND mandate_id=$2',[id(1),mandate('pa')])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const revoked=nativeDocumentConceptPage.parse(await (await req('pa')).json())
    expect(revoked.entries).toEqual([])
    expect(revoked.unreviewedCount).toBe(2)
    const prefix='abf00000-0000-4000-8000-'
    async function addCatalog(from:number,to:number,tagged:boolean){
      await db.exec('RESET ROLE')
      await db.transaction(async tx=>{
        const args=[workspace,prefix,from,to,mandate('owner')]
        const ids="SELECT ($2||lpad(n::text,12,'0')) AS id FROM generate_series($3::int,$4::int) AS n"
        await tx.query(`INSERT INTO ayn_office.secretariat_document_versions
          (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
          SELECT $1,id,1,'document','general','office','PRIVATE TITLE','PRIVATE BODY','draft',$5 FROM (${ids}) docs`,args)
        await tx.query(`INSERT INTO ayn_office.secretariat_concept_document_grants
          (workspace_id,document_id,document_version,mandate_id,granted_by_mandate_id)
          SELECT $1,id,1,$5,$5 FROM (${ids}) docs`,args)
        if(tagged)await tx.query(`INSERT INTO ayn_office.secretariat_concept_facets
          (workspace_id,document_id,document_version,taxonomy_version,module,division,reviewed_evidence_ref,reviewer_mandate_id)
          SELECT $1,id,1,'governed-taxonomy-v1','secretariat','secretariat','private-review-ref',$5 FROM (${ids}) docs`,args)
      })
      await db.exec('SET ROLE ayn_staging_iam_agenda')
    }
    await addCatalog(100,121,true)
    const paged='module=secretariat&documentType=general'
    const first=nativeDocumentConceptPage.parse(await (await req('owner',paged)).json())
    expect(first.entries.map(x=>x.id)).toEqual(Array.from({length:20},(_,n)=>id(100+n)))
    expect(first.next).toBe(id(119))
    expect(first.coverage).toBe('reviewed')
    const last=nativeDocumentConceptPage.parse(await (await req('owner',paged+'&after='+first.next)).json())
    expect(last.entries.map(x=>x.id)).toEqual([id(120),id(121)])
    expect(last.next).toBeNull()
    await addCatalog(122,300,false)
    const tooLarge=await req('owner',paged)
    expect(tooLarge.status).toBe(503)
    expect(await tooLarge.json()).toEqual({error:{code:'unavailable'}})
  }finally{
    await db.close()
  }
},45_000)
