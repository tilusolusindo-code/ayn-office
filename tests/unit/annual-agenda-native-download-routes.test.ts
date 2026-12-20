import {execFileSync} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {annualAgendaArtifactPath} from '../../packages/contracts/src/annual-agenda-runtime'
import {annualAgendaDownloadPath,annualAgendaManifestPath,annualAgendaManifestResponse} from '../../packages/contracts/src/annual-agenda-download'
import type {AnnualAgendaDownloadFormat} from '../../packages/contracts/src/annual-agenda-download'
import {annualAgendaRuntimeRoutes} from '../../apps/api/src/analytics/annual-agenda-runtime-routes'
import {annualAgendaNativeDownloadRoutes} from '../../apps/api/src/analytics/annual-agenda-native-download-routes'
import {hashToken} from '../../apps/api/src/access/repository'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'

const {strFromU8,unzipSync}=createRequire(new URL('../../apps/api/package.json',import.meta.url))('fflate') as {
  strFromU8:(bytes:Uint8Array)=>string;unzipSync:(bytes:Uint8Array)=>Record<string,Uint8Array>;
}
const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'annual-test.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const origin='https://annual-download.example.invalid'
const users={owner:'1',pa:'2',outside:'3'} as const
type Actor=keyof typeof users
const token=(a:Actor)=>users[a].repeat(64)
const migrations=['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
  '0022_staging_request_scope','0041_annual_agenda_runtime','0043_annual_agenda_download_audit']
const workspace='annual-office',artifact='annual-art'

it('serves the signed-off native archive only; logs each finite download without exposing sensitive data',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000)
  const year=new Date(Date.now()+25_200_000).getUTCFullYear()-1
  try {
    for(const m of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+m+'.sql',import.meta.url),'utf8'))
    await db.exec("INSERT INTO ayn_office.workspaces VALUES ('annual-office','Office'),('annual-other','Other');")
    for(const role of Object.keys(users) as Actor[]){
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[role,role+'@example.invalid'])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
        [await hashToken(token(role)),role,now+7200])
    }
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
      VALUES ('annual-owner','owner','annual-office','owner',NULL,1,$1),
      ('annual-pa','pa','annual-office','assistant','annual-owner',1,$1),
      ('annual-outside','outside','annual-other','owner',NULL,1,$1)`,[now+7200])
    const row=async(id:string,start:number,visibility='office')=>db.query(`
      INSERT INTO ayn_office.agenda_entries
        (workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
        VALUES ($1,$2,'owner',$3,'Rahasia dan =FORMULA()','Sensitive location','Private memo',$4,$5,'scheduled',1,1,1,'owner')
    `,[workspace,id,visibility,start,start+3600000])
    await row('first',Date.parse(year+'-01-01T00:00:00+07:00'))
    await row('last',Date.parse((year+1)+'-01-01T00:00:00+07:00')-1)
    await row('personal',Date.parse(year+'-01-01T00:00:00+07:00'),'principal')
    await db.exec('SET ROLE ayn_staging_iam_agenda')

    const verify=async (a?:string)=>a&&Object.hasOwn(users,a)?{subject:a,email:a+'@example.invalid',expiresAt:now+7000}:undefined
    const lifecycle=annualAgendaRuntimeRoutes(verify,()=>db,()=>true)
    const downloads=annualAgendaNativeDownloadRoutes(verify,()=>db,()=>true)
    const launch=(actor:Actor,command:unknown)=>lifecycle.request(origin+annualAgendaArtifactPath(workspace,artifact)+'?mandateId=annual-'+actor,{
      method:'POST',headers:{'Cf-Access-Jwt-Assertion':actor,Cookie:sessionCookie+'='+token(actor),Origin:origin,'Content-Type':'application/json'},
      body:JSON.stringify(command),
    },env)
    const fetchFile=(format:AnnualAgendaDownloadFormat,actor:Actor,opts:{
      ws?:string;from?:string;mandate?:string;mode?:string;disabled?:boolean;body?:string;
    }={})=>{
      const app=opts.disabled?annualAgendaNativeDownloadRoutes(verify,()=>{throw new Error('unreachable')}):downloads
      return app.request(origin+annualAgendaDownloadPath(opts.ws??workspace,artifact,format,opts.mandate??('annual-'+actor)),{
        method:'POST',headers:{'Cf-Access-Jwt-Assertion':actor,Cookie:sessionCookie+'='+token(actor),Origin:opts.from??origin},
        body:opts.body,
      },{...env,APP_MODE:opts.mode??env.APP_MODE})
    }
    const worker=createPostgresStaging(verify,()=>({
      query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{},
    }))
    const fetchManifest=(actor:Actor,ws=workspace,mandate='annual-'+actor,enabled=true)=>worker.fetch(
      new Request(origin+annualAgendaManifestPath(ws,artifact,mandate),
        {headers:{'Cf-Access-Jwt-Assertion':actor,Cookie:sessionCookie+'='+token(actor)}}),
      {...env,AYN_HYPERDRIVE:{connectionString:'postgresql://fixture.invalid/staging'},
        ...(enabled?{ENABLE_POSTGRES_STAGING_V33:'true'}:{})},
    )
    expect((await launch('pa',{action:'capture',year})).status).toBe(204)
    expect((await fetchManifest('pa')).status).toBe(404)
    expect((await fetchFile('pdf','pa')).status).toBe(404)
    expect((await launch('pa',{action:'request_review'})).status).toBe(204)
    expect((await launch('owner',{action:'review',decision:'approve'})).status).toBe(204)
    expect((await fetchFile('xlsx','owner')).status).toBe(404)
    expect((await launch('owner',{action:'finalize'})).status).toBe(204)
    expect((await fetchManifest('pa','annual-other')).status).toBe(404)
    expect((await fetchManifest('pa',workspace,'annual-owner')).status).toBe(404)
    expect((await fetchManifest('outside')).status).toBe(404)
    expect((await fetchManifest('pa',workspace,'annual-pa',false)).status).toBe(404)
    const manifest=await fetchManifest('pa')
    expect(manifest.status).toBe(200)
    expect(manifest.headers.get('cache-control')).toBe('private, no-store')
    const rawManifest=await manifest.text()
    expect(rawManifest).not.toMatch(/example\.invalid|Sensitive location|Private memo|FORMULA|annual-owner|annual-pa/)
    const sealed=annualAgendaManifestResponse.parse(JSON.parse(rawManifest))
    expect(sealed).toMatchObject({
      annual:2,quarterly:[1,0,0,1],approvedByRole:'owner',separationOfDuties:true,
      sourceRecordVersions:'not_recorded',attachments:'not_included',lateDataPolicy:'final_not_recomputed',
    })

    for(const options of [
      {disabled:true},{mode:'production'},{ws:'annual-other'},{mandate:'annual-owner'},
    ])expect((await fetchFile('pdf','pa',options)).status).toBe(404)
    expect((await fetchFile('xlsx','outside')).status).toBe(404)
    expect((await fetchFile('pdf','pa',{from:'https://foreign.example.invalid'})).status).toBe(403)
    expect((await fetchFile('pdf','pa',{body:'change values'})).status).toBe(400)

    const pdf=await fetchFile('pdf','pa')
    expect(pdf.status).toBe(200)
    expect(pdf.headers.get('content-type')).toBe('application/pdf')
    expect(pdf.headers.get('cache-control')).toContain('no-store')
    expect(pdf.headers.get('x-content-type-options')).toBe('nosniff')
    expect(pdf.headers.get('content-disposition')).toBe(`attachment; filename="ayn-agenda-tahunan-${year}.pdf"`)
    const pdfBytes=new Uint8Array(await pdf.arrayBuffer())
    expect(new TextDecoder().decode(pdfBytes.slice(0,4))).toBe('%PDF')

    const xlsx=await fetchFile('xlsx','owner')
    expect(xlsx.status).toBe(200)
    expect(xlsx.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(xlsx.headers.get('content-disposition')).toBe(`attachment; filename="ayn-agenda-tahunan-${year}.xlsx"`)
    const xlsxBytes=new Uint8Array(await xlsx.arrayBuffer())
    const zip=unzipSync(xlsxBytes)
    const firstSheet=zip['xl/worksheets/sheet1.xml'], secondSheet=zip['xl/worksheets/sheet2.xml']
    if(!firstSheet||!secondSheet)throw new Error('Missing workbook sheets')
    const summary=strFromU8(firstSheet)
    const source=strFromU8(secondSheet)
    expect(summary).toContain('<c r="B7" t="n"><v>2</v></c>')
    expect(source).toContain('Tidak mencakup agenda pribadi, kas, dampak')
    expect(source).toContain('agenda-scheduled-wib-start-v1')
    expect(source).toContain('Disahkan Pimpinan berbeda')
    expect(summary+source).not.toMatch(/<f[\s>]|example\.invalid|annual-office|annual-art|Sensitive location|Private memo|FORMULA/)

    // Opt-in workstation check only. Read this exact authorized HTTP response in two
    // independent offline readers; no files, network, or new dependency in the app.
    if(process.env.AYN_CHECK_OFFLINE_ANNUAL_EXPORT==='1'){
      const text=execFileSync('pdftotext',['-layout','-','-'],{input:pdfBytes,encoding:'utf8',timeout:5000,maxBuffer:262144})
      const lines=text.split(/\r?\n/).map(line=>line.trim())
      const totals=[
        ['Total entri',sealed.annual],
        ...sealed.quarterly.map((n,i)=>['Kuartal '+(i+1),n]),
        ...sealed.monthly.map((n,i)=>['Bulan '+(i+1),n]),
      ]
      for(const [label,n] of totals)expect(lines).toContain(label+': '+n)
      expect(lines).toContain('Awal inklusif WIB: '+sealed.fromInclusive)
      expect(lines).toContain('Akhir eksklusif WIB: '+sealed.toExclusive)
      expect(lines).toContain('Definisi: '+sealed.definitionVersion)
      expect(text).not.toMatch(/example\.invalid|Sensitive location|Private memo|FORMULA/)
      const nativeExcel=execFileSync('python',['-c',`
import io,json,sys
from openpyxl import load_workbook
with io.BytesIO(sys.stdin.buffer.read()) as data:
    wb=load_workbook(data,read_only=True,data_only=False,keep_links=True)
    print(json.dumps({
        "names":wb.sheetnames,
        "links":len(wb._external_links),
        "formula":any(c.data_type=="f" for ws in wb for row in ws.iter_rows() for c in row),
        "summary":list(wb["Ringkasan"].values),
        "sources":list(wb["Sumber"].values),
    }))
    wb.close()
`],{input:xlsxBytes,encoding:'utf8',timeout:5000,maxBuffer:262144})
      const workbook=JSON.parse(nativeExcel)
      expect(workbook).toMatchObject({names:['Ringkasan','Sumber'],links:0,formula:false})
      expect(workbook.summary).toEqual(expect.arrayContaining(totals))
      expect(workbook.sources).toEqual(expect.arrayContaining([['Definisi',sealed.definitionVersion]]))
      expect(nativeExcel).not.toMatch(/example\.invalid|Sensitive location|Private memo|FORMULA/)
    }

    await expect(db.query("UPDATE ayn_office.annual_agenda_download_audit SET format='pdf'")).rejects.toMatchObject({code:'42501'})
    await db.exec('RESET ROLE')
    const {rows}=await db.query(`SELECT workspace_id,artifact_id,actor_subject,mandate_id,format
      FROM ayn_office.annual_agenda_download_audit ORDER BY id`)
    expect(rows).toEqual([
      {workspace_id:workspace,artifact_id:artifact,actor_subject:'pa',mandate_id:'annual-pa',format:'pdf'},
      {workspace_id:workspace,artifact_id:artifact,actor_subject:'owner',mandate_id:'annual-owner',format:'xlsx'},
    ])
    await row('after-capture',Date.parse(year+'-01-02T00:00:00+07:00'))
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    expect(await (await fetchManifest('pa')).text()).toBe(rawManifest)
    expect(new Uint8Array(await (await fetchFile('pdf','pa')).arrayBuffer())).toEqual(pdfBytes)
    expect(new Uint8Array(await (await fetchFile('xlsx','owner')).arrayBuffer())).toEqual(xlsxBytes)

    await db.exec('RESET ROLE; REVOKE INSERT(workspace_id,artifact_id,actor_subject,mandate_id,format) ON ayn_office.annual_agenda_download_audit FROM ayn_staging_iam_agenda; SET ROLE ayn_staging_iam_agenda')
    const unaudited=await fetchFile('xlsx','owner')
    expect(unaudited.status).toBe(503)
    expect(unaudited.headers.get('content-disposition')).toBeNull()
    expect(await unaudited.json()).toEqual({error:{code:'unavailable'}})
  } finally {await db.close()}
},25000)
