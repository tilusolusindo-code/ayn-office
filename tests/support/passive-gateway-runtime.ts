import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {sessionCookie} from '../../apps/api/src/access/auth'
import {hashToken} from '../../apps/api/src/access/repository'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'

/**
 * Disposable loopback runtime for the passive attachment gateway UI: fresh PGlite, the restricted
 * staging role, the real native routes and an in-process fake of private Storage. No port, Worker
 * mount, Supabase project, credential or network is involved; the browser is bridged in-process.
 */
export type Who='owner'|'pa'
const project='abcdefghijklmnopqrst'
export const mandateOf=(who:Who)=>'fixture-mandate-'+who
const tokenOf=(who:Who)=>(who==='owner'?'a':'b').repeat(64)
export const officeDoc='ad100000-0000-4000-8000-000000000004'
export const sample='Notula sintetis rapat AYN.\nTindak lanjut diperlukan.\n'

export async function openPassiveGatewayRuntime(){
  const db=new PGlite()
  const now=Math.floor(Date.now()/1000),expiry=now+86_400
  const objects=new Map<string,Uint8Array>()
  const control={failSeal:false,quarantineEntered:undefined as undefined|(()=>void),holdQuarantine:undefined as undefined|Promise<void>}
  const env={APP_MODE:'development',ACCESS_TEAM_DOMAIN:'fixture.cloudflareaccess.com',ACCESS_AUDIENCE:'a'.repeat(64),
    AYN_HYPERDRIVE:{connectionString:'isolated-fixture'},ATTACHMENT_PROVIDER:'supabase',
    SUPABASE_PROJECT_REF:project,SUPABASE_STORAGE_SECRET_KEY:'sb_secret_fixture_only'}
  const storage:typeof fetch=async(input,init)=>{
    const request=new Request(input,init),url=new URL(request.url)
    if(url.origin!=='https://'+project+'.supabase.co'||request.redirect!=='manual'
      ||request.headers.get('apikey')!==env.SUPABASE_STORAGE_SECRET_KEY)throw new Error('Unexpected storage request')
    const key=url.pathname.split('/ayn-office-private/')[1]!
    if(!/^gate-(quarantine|sealed)\/[a-f0-9-]{36}$/.test(key))throw new Error('Unexpected storage key')
    if(request.method==='POST'){
      if(request.headers.get('x-upsert')!=='false'||objects.has(key))throw new Error('Storage overwrite attempted')
      if(control.failSeal&&key.startsWith('gate-sealed/'))return new Response(null,{status:503})
      objects.set(key,new Uint8Array(await request.arrayBuffer()))
      if(key.startsWith('gate-quarantine/')&&control.holdQuarantine){
        control.quarantineEntered?.()
        await control.holdQuarantine
      }
      return new Response(null,{status:201})
    }
    const bytes=objects.get(key)
    return bytes?new Response(Uint8Array.from(bytes),{status:200}):new Response(null,{status:404})
  }
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
    '0009_staging_iam_agenda_role','0018_pora_report_metadata','0022_staging_request_scope','0031_secretariat_letters',
    '0032_secretariat_documents','0033_archive_attachments','proposals/passive_archive_gateway','proposals/passive_archive_hold_reseal']){
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  }
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic')")
  for(const who of ['owner','pa'] as const){
    await db.query('INSERT INTO ayn_office.identities VALUES($1,$2,1)',[who,who+'@example.invalid'])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,1,$3)',
      [await hashToken(tokenOf(who)),who,expiry])
    await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
      VALUES($1,$2,'fixture-office',$3,$4,1,$5)`,[mandateOf(who),who,who==='pa'?'assistant':'owner',
      who==='pa'?mandateOf('owner'):null,expiry])
  }
  await db.query(`INSERT INTO ayn_office.secretariat_document_versions
    (workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id)
    VALUES('fixture-office',$1,1,'document','general','office','Dokumen gateway sintetis','Isi awal sintetis','draft',$2)`,
    [officeDoc,mandateOf('owner')])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  const worker=createPostgresStaging(async assertion=>assertion==='owner'||assertion==='pa'
    ?{subject:assertion,email:assertion+'@example.invalid',expiresAt:expiry}:undefined,
    ()=>({query:db.query.bind(db),transaction:db.transaction.bind(db),close:async()=>{}}),
    undefined,storage,'development',{passiveArchiveGateway:true})
  return {
    db,control,expiry,objects,
    mandates:(who:Who)=>[{id:mandateOf(who),workspaceId:'fixture-office',workspaceName:'Synthetic',role:who==='pa'?'assistant':'owner',
      eventId:null,eventName:null,divisionId:null,divisionName:null,expiresAt:new Date(expiry*1000).toISOString()}],
    /** Forward a browser request to the real native runtime as the given synthetic identity. */
    async forward(url:URL,method:string,headers:Record<string,string>,body:Buffer|null,who:Who){
      return worker.fetch(new Request(url,{method,body:body?new Uint8Array(body):undefined,headers:{
        ...(headers.origin?{Origin:headers.origin}:{}),
        ...(headers['content-type']?{'Content-Type':headers['content-type']}:{}),
        'Cf-Access-Jwt-Assertion':who,Cookie:sessionCookie+'='+tokenOf(who),
      }}),env)
    },
    async revoke(who:Who){
      await db.exec('RESET ROLE')
      await db.query('UPDATE ayn_office.sessions SET revoked_at=$1 WHERE id_hash=$2',[now,await hashToken(tokenOf(who))])
      await db.exec('SET ROLE ayn_staging_iam_agenda')
    },
    async audit(){
      await db.exec('RESET ROLE')
      const rows=(await db.query('SELECT action,count(*)::int AS n FROM ayn_office.passive_archive_audit GROUP BY action ORDER BY action')).rows as {action:string;n:number}[]
      await db.exec('SET ROLE ayn_staging_iam_agenda')
      return Object.fromEntries(rows.map(row=>[row.action,row.n]))
    },
    async dispose(){await db.exec('RESET ROLE').catch(()=>undefined);await db.close()},
  }
}
