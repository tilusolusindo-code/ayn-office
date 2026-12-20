import {Buffer} from 'node:buffer'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {createRequire} from 'node:module'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {annualExecutiveArtifactsFixture} from '../../apps/api/src/analytics/annual-executive-artifacts'
import {exportAnnualExecutiveArtifactPdfFixture} from '../../apps/api/src/analytics/annual-executive-artifacts-pdf'
import {wibRehearsalSchedule} from '../../apps/api/src/analytics/wib-snapshot-rehearsal'

const {PDFArray,PDFDocument,PDFRawStream,decodePDFRawStream}
  =createRequire(new URL('../../apps/api/package.json',import.meta.url))('pdf-lib') as {
    PDFArray:new (...args:never[])=>{asArray:()=>unknown[]};
    PDFRawStream:new (...args:never[])=>object;
    decodePDFRawStream:(stream:object)=>{decode:()=>Uint8Array};
    PDFDocument:{load:(bytes:Uint8Array,options:{updateMetadata:boolean})=>Promise<{
      getPageCount:()=>number;getCreationDate:()=>Date|undefined;
      getPages:()=>{node:{Contents:()=>unknown}}[];context:{lookup:(ref:unknown)=>unknown};
    }>};
  }
let db:PGlite
const workspace='fixture-office'
const clock=wibRehearsalSchedule('2027-01-01').reportAtMs
const fixture={year:'2026',metricVersion:'v1'}
const roles={owner:'a',assistant:'b',outsider:'c'} as const
const expiresAt=4102444800
const lifecycle=(who:keyof typeof roles,at=clock,scope=workspace)=>annualExecutiveArtifactsFixture(
  db,{subject:who,email:who+'@example.invalid',expiresAt},roles[who].repeat(64),scope,()=>at,
)
beforeAll(async()=>{
  db=new PGlite()
  for(const f of ['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role'])
    await db.exec(await readFile(new URL('../../database/postgres/'+f+'.sql',import.meta.url),'utf8'))
  for(const f of ['wib-analytics-rehearsal','annual-executive-artifacts'])
    await db.exec(await readFile(new URL('../fixtures/'+f+'.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Fixture'),('fixture-other','Other');")
  for(const [who,key] of Object.entries(roles)){
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[who,who+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',[key.repeat(64),who,expiresAt])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
    ('fixture-owner','owner','fixture-office','owner',NULL,1,$1),
    ('fixture-assistant','assistant','fixture-office','assistant','fixture-owner',1,$1),
    ('fixture-other','outsider','fixture-other','owner',NULL,1,$1)
  `,[expiresAt])
  await db.exec(`
    INSERT INTO ayn_analytics_rehearsal.snapshots
    SELECT 'fixture-office',d::date,'v1',
      extract(epoch FROM d-interval '31 hour')::bigint*1000,extract(epoch FROM d-interval '7 hour')::bigint*1000,
      extract(epoch FROM d-interval '4 hour')::bigint*1000,extract(epoch FROM d-interval '7 hour')::bigint*1000,
      'fixture-rev-1',CASE WHEN d::date='2027-01-01' THEN 5 ELSE 0 END
    FROM generate_series(timestamp '2026-01-02',timestamp '2027-01-01',interval '1 day') series(d);
    INSERT INTO ayn_analytics_rehearsal.reports
    SELECT workspace_id,business_date,metric_version,captured_at_ms+10800000 FROM ayn_analytics_rehearsal.snapshots;
    GRANT SELECT ON ayn_analytics_rehearsal.snapshots,ayn_analytics_rehearsal.reports TO ayn_staging_iam_agenda;
    SET ROLE ayn_staging_iam_agenda;
  `)
},20000)
afterAll(()=>db?.close())

const readPdf=(who:keyof typeof roles,id:string,checkedAt=clock+5000)=>exportAnnualExecutiveArtifactPdfFixture(
  db,{subject:who,email:who+'@example.invalid',expiresAt},roles[who].repeat(64),workspace,id,()=>checkedAt,
)

it('renders only an authorized archived final, with stable totals, coverage and redacted provenance',async()=>{
  const id='fixture-pdf-final'
  const pa=lifecycle('assistant')
  const owner=lifecycle('owner',clock+1000)
  expect(await readPdf('owner',id)).toBeNull()
  expect(await pa.draft(id,fixture)).toBe(true)
  expect(await readPdf('owner',id)).toBeNull()
  expect(await owner.review(id,'approve')).toBe(true)
  expect(await readPdf('owner',id)).toBeNull()
  expect(await owner.finalize(id)).toBe(true)
  expect(await readPdf('owner',id,clock+999)).toBeNull()
  expect(await readPdf('outsider',id)).toBeNull()
  const result=await readPdf('assistant',id)
  expect(result).not.toBeNull()
  if(!result)throw new Error('Missing final PDF')
  expect(result).toMatchObject({filename:'ayn-agenda-fixture-2026-v1.pdf',contentType:'application/pdf'})
  const rendered=await PDFDocument.load(result.bytes,{updateMetadata:false})
  expect(rendered.getPageCount()).toBeGreaterThan(1)
  expect(rendered.getCreationDate()?.toISOString()).toBe(new Date(clock+1000).toISOString())
  const captions=rendered.getPages().flatMap(page=>{
    const content=page.node.Contents()
    const streams=content instanceof PDFArray?content.asArray().map(ref=>rendered.context.lookup(ref)):[content]
    return streams.flatMap(stream=>{
      if(!(stream instanceof PDFRawStream))return []
      const text=new TextDecoder().decode(decodePDFRawStream(stream).decode())
      return [...text.matchAll(/<([\dA-F]+)> Tj/g)].map(([,caption])=>{
        if(caption===undefined)throw new Error('Missing PDF text capture')
        return Buffer.from(caption,'hex').toString('latin1')
      })
    })
  }).join('\n')
  expect(captions).toContain('Total tahunan: 2026-01-01 sampai < 2027-01-01: 5 (365/365 hari)')
  expect(captions).toContain('2027-01-01 | fixture-rev-1 | 5')
  expect(captions).not.toMatch(/example\.invalid|fixture-office|fixture-pdf-final/)
  await db.exec(`RESET ROLE;
    INSERT INTO ayn_analytics_rehearsal.source_manifests VALUES
      ('fixture-office','2027-01-01',99,${clock+2000},${clock},'[]');
    SET ROLE ayn_staging_iam_agenda`)
  expect((await readPdf('owner',id,clock+10000))?.bytes).toEqual(result.bytes)
})
