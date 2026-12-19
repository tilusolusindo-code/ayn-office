import console from 'node:console'
import process from 'node:process'
import { lstat,mkdtemp,mkdir,open,readFile,readdir,realpath,rm,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath,URL } from 'node:url'
import { Miniflare } from 'miniflare'
import { demoPlan,demoScenario } from './scenario.ts'

const migrations=new URL('../migrations/',import.meta.url)
const state=fileURLToPath(new URL('../../.cloudflare/ayn-v07-synthetic/',import.meta.url))
const output=join(state,'recovery-v1.json')
const [action,...rest]=process.argv.slice(2)

async function openLocal(path) {
  const mf=new Miniflare({
    cf:false,
    enableDevRegistry:false,
    resourcePersistencePath:path,
    workers:[{config:{name:'ayn-offline-synthetic-operations',
      compatibilityDate:'2026-12-17',manifest:{mainModule:'boot.mjs',modulesRoot:path,
        modules:{'boot.mjs':{type:'esm',contents:'export default {}'}}},env:{
        DB:{type:'d1',id:'d194288f-428b-44d6-92d6-f922f00aeda3'},
        DEMO_FIXTURE:{type:'r2',name:'ayn-offline-synthetic-recovery',dev:{remote:false}},
      }}}],
  })
  try {
    const db=await mf.getD1Database('DB')
    const bucket=await mf.getR2Bucket('DEMO_FIXTURE')
    await db.prepare('CREATE TABLE IF NOT EXISTS demo_local_migrations (name TEXT PRIMARY KEY NOT NULL)').run()
    for (const name of (await readdir(migrations)).filter(x=>x.endsWith('.sql')).sort()) {
      if (await db.prepare('SELECT 1 FROM demo_local_migrations WHERE name=?').bind(name).first()) continue
      const sql=await readFile(new URL(name,migrations),'utf8')
      // Match the repository migration test harness: the blank-line delimiter does not split trigger bodies.
      await db.batch([...sql.trim().split(';\n\n').filter(x=>x.trim()).map(q=>db.prepare(q)),
        db.prepare('INSERT INTO demo_local_migrations(name) VALUES(?)').bind(name)])
    }
    return {scenario:demoScenario(db,bucket),dispose:()=>mf.dispose()}
  } catch(error) {
    await mf.dispose()
    throw error
  }
}

async function rehearse() {
  const root=await mkdtemp(join(tmpdir(),'ayn-v07-recovery-'))
  let source,target
  try {
    const a=join(root,'source'),b=join(root,'target')
    await mkdir(a);await mkdir(b)
    source=await openLocal(a)
    target=await openLocal(b)
    await source.scenario.seed(Math.floor(Date.now()/1000))
    const original=await source.scenario.backup()
    const artifact=join(root,'synthetic-recovery.json')
    await writeFile(artifact,JSON.stringify(original),{flag:'wx',mode:0o600})
    const restored=await target.scenario.restore(JSON.parse(await readFile(artifact,'utf8')))
    const identical=JSON.stringify(await target.scenario.backup())===JSON.stringify(original)
    if (!identical||restored.state!=='restored') throw new Error('Isi target tidak sama dengan sumber latihan.')
    const cleanup=await target.scenario.clean()
    if (cleanup.state!=='cleaned'||(await target.scenario.status()).state!=='not_seeded') throw new Error('Cleanup latihan belum terverifikasi.')
    return {state:'verified',sourceAndTargetEqual:true,cleanup:'verified',...demoPlan()}
  } finally {
    try {await Promise.all([source?.dispose(),target?.dispose()])}
    finally {await rm(root,{recursive:true,force:true})}
  }
}

async function main() {
  if (rest.length||!['plan','seed','status','backup','restore','clean','rehearse'].includes(action)) {
    throw new Error('Gunakan pnpm demo:local plan|seed|status|backup|restore|clean|rehearse tanpa argumen lain.')
  }
  if (action==='plan') return demoPlan()
  if (action==='rehearse') return rehearse()
  await mkdir(state,{recursive:true})
  const expected=join(await realpath(fileURLToPath(new URL('../../',import.meta.url))),'.cloudflare','ayn-v07-synthetic')
  if (await realpath(state)!==expected || !(await lstat(state)).isDirectory()) throw new Error('Folder penyimpanan demo tidak sesuai.')
  const lock=join(state,'operator.lock')
  try {await mkdir(lock)} catch {throw new Error('Operator demo lokal sedang berjalan atau lock tertinggal. Jangan menjalankan dua operasi sekaligus.')}
  let local
  try {
    local=await openLocal(state)
    switch (action) {
      case 'seed': return local.scenario.seed(Math.floor(Date.now()/1000))
      case 'status': return local.scenario.status()
      case 'clean': return local.scenario.clean()
      case 'backup': {
        const data=await local.scenario.backup()
        await writeFile(output,JSON.stringify(data),{mode:0o600,flag:'wx'})
        return {state:'backed_up',file:'.cloudflare/ayn-v07-synthetic/recovery-v1.json'}
      }
      case 'restore': {
        const stat=await lstat(output)
        if (!stat.isFile()||stat.size>65536) throw new Error('File recovery harus JSON lokal, maksimal 64 KiB.')
        const file=await open(output,'r')
        try {
          return await local.scenario.restore(JSON.parse(await file.readFile('utf8')))
        } finally {await file.close()}
      }
    }
  } finally {
    try {await local?.dispose()}
    finally {await rm(lock,{recursive:true,force:true})}
  }
}
main().then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{
  console.error('Demo lokal: '+(error instanceof Error?error.message:'gagal'))
  process.exitCode=1
})
