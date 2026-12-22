import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {expect,it} from 'vitest'
import {annualAgendaArtifactPath} from '../../packages/contracts/src/annual-agenda-runtime'
import {annualAgendaDownloadPath,annualAgendaManifestPath} from '../../packages/contracts/src/annual-agenda-download'
import {annualAgendaRuntimeRoutes} from '../../apps/api/src/analytics/annual-agenda-runtime-routes'
import {annualAgendaNativeDownloadRoutes} from '../../apps/api/src/analytics/annual-agenda-native-download-routes'
import {hashToken} from '../../apps/api/src/access/repository'
import {sessionCookie} from '../../apps/api/src/access/auth'
import type {QueryClient,TransactionClient} from '../../apps/api/src/access/postgres-delegation'

const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'annual-test.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64)}
const origin='https://annual-audit.example.invalid'
const migrations=['0001_iam_foundation','0003_iam_lifecycle','0005_agenda','0009_staging_iam_agenda_role',
  '0022_staging_request_scope','0041_annual_agenda_runtime','0043_annual_agenda_download_audit']
type Person='owner'|'pa'
const token=(p:Person)=>(p==='owner'?'1':'2').repeat(64)

it('does not send or audit bytes if the same-ID valid approval chain changes during rendering',async()=>{
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000)
  const year=new Date(Date.now()+25_200_000).getUTCFullYear()-1
  try {
    for(const m of migrations)await db.exec(await readFile(new URL('../../database/postgres/'+m+'.sql',import.meta.url),'utf8'))
    await db.exec("INSERT INTO ayn_office.workspaces VALUES ('annual-office','Office')")
    for(const person of ['owner','pa'] as const) {
      await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[person,person+'@example.invalid'])
      await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
        [await hashToken(token(person)),person,now+7200])
    }
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
      ('annual-owner','owner','annual-office','owner',NULL,1,$1),
      ('annual-pa','pa','annual-office','assistant','annual-owner',1,$1)`,[now+7200])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const verify=async (a?:string)=>a==='owner'||a==='pa'
      ?{subject:a,email:a+'@example.invalid',expiresAt:now+7000}:undefined
    const request=(path:string,person:Person,method:'POST'|'GET',body?:unknown)=>new Request(origin+path,{
      method,headers:{'Cf-Access-Jwt-Assertion':person,Cookie:sessionCookie+'='+token(person),Origin:origin,
        ...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,
    })
    const lifecycle=annualAgendaRuntimeRoutes(verify,()=>db,()=>true)
    const archive=(person:Person)=>annualAgendaArtifactPath('annual-office','stable')+'?mandateId=annual-'+person
    for(const [person,command] of [
      ['pa',{action:'capture',year}],['pa',{action:'request_review'}],
      ['owner',{action:'review',decision:'approve'}],['owner',{action:'finalize'}],
    ] as const)expect((await lifecycle.fetch(request(archive(person),person,'POST',command),env)).status).toBe(204)

    let phase=-1
    const database:QueryClient&TransactionClient={query:db.query.bind(db),transaction:async op=>{
      if(phase>=0&&++phase===2) {
        await db.exec(`RESET ROLE;
          UPDATE ayn_office.annual_agenda_finals
          SET finalized_at=finalized_at + CASE WHEN extract(microseconds FROM finalized_at)::bigint % 1000=999
            THEN interval '-1 microsecond' ELSE interval '1 microsecond' END
          WHERE workspace_id='annual-office' AND artifact_id='stable';
          SET ROLE ayn_staging_iam_agenda`)
      }
      return db.transaction(op)
    }}
    const downloads=annualAgendaNativeDownloadRoutes(verify,()=>database,()=>true)
    const manifestPath=annualAgendaManifestPath('annual-office','stable','annual-pa')
    const read=async()=>downloads.fetch(request(manifestPath,'pa','GET'),env)
    const initial=await read()
    expect(initial.status).toBe(200)
    const initialJson=await initial.json()
    const output=annualAgendaDownloadPath('annual-office','stable','xlsx','annual-pa')
    phase=0
    const denied=await downloads.fetch(request(output,'pa','POST'),env)
    expect(phase).toBe(2)
    expect(denied.status).toBe(404)
    expect(denied.headers.get('Content-Disposition')).toBeNull()
    expect(await denied.json()).toEqual({error:{code:'not_found'}})
    phase=-1
    const changed=await read()
    expect(changed.status).toBe(200)
    expect(await changed.json()).toEqual(initialJson) // JS renders both timestamps in the same millisecond.
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT format FROM ayn_office.annual_agenda_download_audit')).rows).toEqual([])
    await db.exec('SET ROLE ayn_staging_iam_agenda')
    const permitted=await downloads.fetch(request(output,'pa','POST'),env)
    expect(permitted.status).toBe(200)
    await db.exec('RESET ROLE')
    expect((await db.query('SELECT format FROM ayn_office.annual_agenda_download_audit')).rows).toEqual([{format:'xlsx'}])
  } finally {await db.close()}
},25000)
