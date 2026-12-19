import {createLocalJWKSet,exportJWK,generateKeyPair,SignJWT} from 'jose'
import type {ExecutionContext,ScheduledController} from '@cloudflare/workers-types'
import {createAccessVerifier} from '../../apps/api/src/access/identity'
import {attachmentStore} from '../../apps/api/src/attachment-store'
import {openHyperdrivePostgres} from '../../apps/api/src/postgres/client'
import {createPostgresStaging} from '../../apps/api/src/postgres-staging'
import type {PostgresStagingBindings} from '../../apps/api/src/postgres-staging'

type ProbeBindings = PostgresStagingBindings & {AYN_STORAGE_SMOKE_UNTIL?:string;AYN_STORAGE_SMOKE_AFTER?:string}
const task='b77daf20-11ab-4f76-8190-6cba3156a7bb'
const upload='ced1814a-b759-45fe-81cd-cc5d76a6fe3e'
const rolledBack='4fdf842c-b94d-4f70-8c1b-17a8b857664e'
const origin='https://storage-smoke.example.invalid'
const owner='edge-storage-owner'
const outsider='edge-storage-outsider'
const bytes='isolated synthetic office attachment'

async function probe(env:ProbeBindings) {
  const evidence:Record<string,boolean>={}
  const check=(name:string,passed:boolean)=>{
    evidence[name]=passed
    if (!passed) throw new Error('Synthetic staging check failed')
  }
  if (!env.AYN_HYPERDRIVE||!env.SUPABASE_STORAGE_SECRET_KEY||env.SUPABASE_PROJECT_REF!=='nscbitmsewmixfcojaka'
    ||env.ATTACHMENT_PROVIDER!=='supabase'||env.APP_MODE!=='development') return
  const connection=openHyperdrivePostgres(env.AYN_HYPERDRIVE)
  const objectKeys=new Set<string>()
  let storageCalls=0
  const storageStatuses:number[]=[]
  const databaseCodes:string[]=[]
  let uploadStatus:number|undefined
  const noteCode=(error:unknown)=>{
    if (error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'&&/^[0-9A-Z]{5}$/.test(error.code))
      databaseCodes.push(error.code)
  }
  try {
    const prior=await connection.query('SELECT id FROM ayn_office.team_task_attachments WHERE task_id=$1',[task])
    if (prior.rows.length) return
    const fixture=await connection.query<{id:string}>('SELECT id FROM ayn_office.team_tasks WHERE id=$1',[task])
    check('fixture',fixture.rows.length===1)
    const pair=await generateKeyPair('RS256')
    const keys=createLocalJWKSet({keys:[{...await exportJWK(pair.publicKey),kid:'synthetic'}]})
    const issuer='https://'+env.ACCESS_TEAM_DOMAIN
    const sign=(subject:string,audience=env.ACCESS_AUDIENCE!)=>new SignJWT({email:subject+'@example.invalid'})
      .setProtectedHeader({alg:'RS256',kid:'synthetic'}).setIssuer(issuer).setAudience(audience)
      .setSubject(subject).setIssuedAt().setExpirationTime('5m').sign(pair.privateKey)
    const token=await sign(owner),outsideToken=await sign(outsider),wrongToken=await sign(owner,'0'.repeat(64))
    const storageFetch:typeof fetch=async(input,init)=>{
      storageCalls+=1
      if (init?.method==='POST') {
        const key=new URL(String(input)).pathname.split('/').at(-1)
        if (key) objectKeys.add(key)
      }
      const response=await globalThis.fetch(input,init)
      storageStatuses.push(response.status)
      return response
    }
    const verifier=createAccessVerifier(()=>keys)
    // The probe dispatches several requests within one Cron invocation. Reuse its connection.
    const watchDatabase:typeof openHyperdrivePostgres=()=>{
      const observe=async <T>(call:()=>Promise<T>)=>{
        try { return await call() }
        catch(error){
          noteCode(error)
          throw error
        }
      }
      return {query:(statement,params)=>observe(()=>connection.query(statement,params)),
        transaction:operation=>observe(()=>connection.transaction(operation)),close:async()=>{}}
    }
    const worker=createPostgresStaging(verifier,watchDatabase,fetch,storageFetch)
    const rollbackWorker=createPostgresStaging(verifier,binding=>{
      const client=watchDatabase(binding)
      return {...client,transaction:operation=>client.transaction(async tx=>{
        await operation(tx)
        throw new Error('Synthetic database rollback')
      })}
    },fetch,storageFetch)
    const files=(scope=owner)=>'/api/v1/team/'+scope+'/tasks/'+task+'/attachments'
    const form=(id:string)=>{
      const data=new FormData()
      data.set('id',id)
      data.set('assignmentGeneration','1')
      data.set('file',new File([bytes],'fixture.txt',{type:'text/plain'}))
      return data
    }
    const send=(path:string,assertion=token,body?:FormData,options:{outside?:boolean;rollback?:boolean;foreignOrigin?:boolean}={})=>{
      const headers=new Headers({
        Origin:options.foreignOrigin?'https://other.example.invalid':origin,
        Cookie:'__Host-ayn_session='+(options.outside?'d':'c').repeat(64),
      })
      if (assertion) headers.set('Cf-Access-Jwt-Assertion',assertion)
      return (options.rollback?rollbackWorker:worker).fetch(new Request(origin+path,{method:body?'POST':'GET',headers,body}),env)
    }

    check('anonymous',(await send(files(),'')).status===401)
    check('wrongAudience',(await send(files(),wrongToken)).status===401)
    check('foreignOrigin',(await send(files(),token,form(upload),{foreignOrigin:true})).status===403)
    check('deniedUpload',(await send(files(outsider),outsideToken,form(upload),{outside:true})).status===404&&storageCalls===0)
    uploadStatus=(await send(files(),token,form(upload))).status
    check('upload',uploadStatus===201)
    check('replay',(await send(files(),token,form(upload))).status===200&&storageCalls===1)
    const download='/'+upload+'/download?generation=1'
    const response=await send(files()+download)
    check('download',response.status===200&&response.headers.get('Cache-Control')==='no-store'
      &&response.headers.get('Content-Disposition')?.startsWith('attachment;')===true&&await response.text()===bytes)
    check('deniedDownload',(await send(files(outsider)+download,outsideToken,undefined,{outside:true})).status===404&&storageCalls===2)
    check('forcedRollback',(await send(files(),token,form(rolledBack),{rollback:true})).status===503)
    const result=await connection.query<{id:string}>(
      'SELECT id FROM ayn_office.team_task_attachments WHERE task_id=$1 ORDER BY id',[task])
    check('metadataRollback',result.rows.length===1&&result.rows[0]?.id===upload)
    check('objectRollback',objectKeys.size===2&&await attachmentStore(env)!.get([...objectKeys][1]!)===null)
  } catch(error) {
    noteCode(error)
    evidence.complete=false
  } finally {
    const store=attachmentStore(env)
    let cleaned=true
    for (const key of objectKeys) {
      try {
        await store?.delete(key)
        if (await store?.get(key)) cleaned=false
      } catch { cleaned=false }
    }
    await connection.close().catch(()=>{})
    evidence.objectCleanup=cleaned
    if (Object.keys(evidence).length>1) console.log('ayn-staging-storage-smoke',JSON.stringify(evidence))
    if (evidence.complete===false) console.log('ayn-staging-storage-diagnostics',JSON.stringify({uploadStatus,storageCalls,storageStatuses,databaseCodes}))
  }
}

export default {
  fetch:()=>new Response(null,{status:404}),
  scheduled(_event:ScheduledController,env:ProbeBindings,context:ExecutionContext) {
    const now=Date.now()
    const deadline=Number(env.AYN_STORAGE_SMOKE_UNTIL)
    const after=Number(env.AYN_STORAGE_SMOKE_AFTER)
    if (!Number.isFinite(after)||!Number.isFinite(deadline)||now<after||deadline<=now||deadline-after>16*60_000) return
    context.waitUntil(probe(env))
  },
}
