import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import process from 'node:process'
import {PGlite} from '@electric-sql/pglite'
import {chromium} from '@playwright/test'
import {expect,it} from 'vitest'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {nativeDocumentConceptRoutes} from '../../apps/api/src/secretariat/native-document-concept-routes'

const origin='https://ayn-concepts-preview.invalid'
const workspace='preview-office'
const ownerMandate='preview-owner-mandate'
const paMandate='preview-pa-mandate'
const syntheticToken='2'.repeat(64)
const id=(n:number)=>'2be00000-0000-4000-8000-'+String(n).padStart(12,'0')
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'ayn-fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const resource=(path:string)=>readFile(new URL(path,import.meta.url),'utf8')

it('searches the native scoped metadata route from the standalone local UI',async()=>{
  const db=new PGlite()
  const expiresAt=Math.floor(Date.now()/1000)+3600
  let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined
  try{
    for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
      '0022_staging_request_scope','0032_secretariat_documents','proposals/secretariat_document_concept_provenance']){
      await db.exec(await resource('../../database/postgres/'+name+'.sql'))
    }
    await db.transaction(async tx=>{
      await tx.query("INSERT INTO ayn_office.workspaces VALUES($1,'Rehearsal')",[workspace])
      await tx.exec("INSERT INTO ayn_office.identities VALUES('preview-owner','owner@example.invalid',1),('preview-pa','pa@example.invalid',1)")
      await tx.query("INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,'preview-pa',1,$2)",
        [createHash('sha256').update(syntheticToken).digest('hex'),expiresAt])
      await tx.query("INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES($1,'preview-owner',$2,'owner',NULL,1,$4),($3,'preview-pa',$2,'assistant',$1,1,$4)",
        [ownerMandate,workspace,paMandate,expiresAt])
      await tx.query("INSERT INTO ayn_office.secretariat_concept_terms(workspace_id,taxonomy_version,concept_id,source_revision,reviewer_mandate_id) VALUES($1,'governed-taxonomy-v1','rekonsiliasi-kas','private-source-ref',$2)",
        [workspace,ownerMandate])
      for(const number of [1,2,3]){
        await tx.query("INSERT INTO ayn_office.secretariat_document_versions(workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id) VALUES($1,$2,1,'document','receipt',$3,'PRIVATE TITLE','PRIVATE BODY','draft',$4)",
          [workspace,id(number),number===3?'confidential':'office',ownerMandate])
        await tx.query("INSERT INTO ayn_office.secretariat_concept_document_grants(workspace_id,document_id,document_version,mandate_id,granted_by_mandate_id) VALUES($1,$2,1,$3,$4)",
          [workspace,id(number),paMandate,ownerMandate])
        if(number!==2){
          await tx.query("INSERT INTO ayn_office.secretariat_concept_facets(workspace_id,document_id,document_version,taxonomy_version,module,division,reviewed_evidence_ref,reviewer_mandate_id) VALUES($1,$2,1,'governed-taxonomy-v1','finance','finance','private-review-ref',$3)",
            [workspace,id(number),ownerMandate])
          await tx.query("INSERT INTO ayn_office.secretariat_concept_labels(workspace_id,document_id,document_version,taxonomy_version,concept_id,reviewed_evidence_ref,reviewer_mandate_id) VALUES($1,$2,1,'governed-taxonomy-v1','rekonsiliasi-kas','private-label-ref',$3)",
            [workspace,id(number),ownerMandate])
        }
      }
    })
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const router=nativeDocumentConceptRoutes(async assertion=>assertion==='fixture-only'
      ?{subject:'preview-pa',email:'pa@example.invalid',expiresAt}:undefined,db)
    const ui=await resource('../fixtures/native-document-concept-preview.html')
    browser=await chromium.launch({executablePath:process.env.AYN_CHROMIUM_EXECUTABLE||undefined,timeout:8_000,args:['--single-process','--no-zygote','--disable-gpu','--disable-dev-shm-usage','--use-gl=disabled']})
    const page=await browser.newPage({viewport:{width:320,height:750}})
    page.setDefaultTimeout(8_000)
    const requests:URL[]=[]
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      if(url.origin!==origin)return route.abort()
      if(url.pathname==='/')return route.fulfill({body:ui,contentType:'text/html; charset=utf-8'})
      if(!url.pathname.endsWith('/document-concepts'))return route.abort()
      requests.push(url)
      const result=await router.request(url,{
        headers:{'Cf-Access-Jwt-Assertion':'fixture-only',Cookie:sessionCookie+'='+syntheticToken},
      },env)
      expect(result.headers.get('Cache-Control')).toBe('no-store')
      const body=await result.text()
      expect(body).not.toMatch(/PRIVATE BODY|PRIVATE TITLE|private-label-ref|private-review-ref|private-source-ref/)
      await route.fulfill({status:result.status,body,contentType:'application/json'})
    })
    await page.goto(origin,{waitUntil:'domcontentloaded',timeout:8_000})
    expect(await page.getByRole('heading',{name:'Pencarian taksonomi dokumen'}).isVisible()).toBe(true)
    await page.getByRole('button',{name:'Cari metadata'}).click()
    expect(requests).toHaveLength(0)
    await page.getByLabel('Modul',{exact:true}).selectOption('finance')
    await page.getByLabel('Divisi',{exact:true}).selectOption('finance')
    await page.getByLabel('Jenis dokumen',{exact:true}).selectOption('receipt')
    await page.getByLabel('Klasifikasi akses',{exact:true}).selectOption('office')
    await page.getByLabel('Konsep ditinjau',{exact:true}).selectOption('rekonsiliasi-kas')
    await page.getByRole('button',{name:'Cari metadata'}).click()
    await page.getByText(/1 hasil pada halaman ini.*Cakupan parsial/).waitFor()
    const results=page.getByRole('list',{name:'Dokumen yang sesuai'})
    expect(await results.innerText()).toContain(id(1))
    expect(await results.innerText()).not.toContain(id(2))
    expect(await results.innerText()).not.toContain(id(3))
    expect(Object.fromEntries(requests[0]!.searchParams)).toEqual({
      module:'finance',division:'finance',documentType:'receipt',classification:'office',concept:'rekonsiliasi-kas',
    })
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    await page.getByLabel('Konsep ditinjau',{exact:true}).selectOption('pelaporan-organisasi')
    await page.getByLabel('Sertakan subkonsep').check()
    await page.getByRole('button',{name:'Cari metadata'}).click()
    await page.getByText('Subkonsep: Rekonsiliasi kas',{exact:false}).waitFor()
    expect(await results.innerText()).not.toContain(id(3))
    expect(requests[1]?.searchParams.get('includeNarrower')).toBe('yes')
    await page.getByLabel('Klasifikasi akses',{exact:true}).selectOption('confidential')
    expect(await results.innerText()).toBe('')
    await page.getByRole('button',{name:'Cari metadata'}).click()
    await page.getByText('Tidak ada hasil terverifikasi.',{exact:true}).waitFor()
    expect(await results.innerText()).toBe('')
    expect(requests).toHaveLength(3)
  }finally{
    await browser?.close()
    await db.close()
  }
},45_000)
