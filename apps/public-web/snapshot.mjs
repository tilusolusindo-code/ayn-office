import { Buffer } from 'node:buffer'
import console from 'node:console'
import process from 'node:process'
import { lstat, mkdir, open, readdir, unlink, writeFile } from 'node:fs/promises'
import { fileURLToPath, URL } from 'node:url'
import { join } from 'node:path'
import { articleSlug,publicSnapshot } from '../../packages/contracts/src/public-snapshot.ts'

const folder=fileURLToPath(new URL('./.demo-snapshots/',import.meta.url))
const [action,input,flag,...extra]=process.argv.slice(2)

async function main() {
  if (!input || flag!=='--synthetic' || extra.length || !['import','remove'].includes(action)) {
    throw new Error('Gunakan snapshot import <file.json> --synthetic atau snapshot remove <slug> --synthetic.')
  }
  if (action==='remove') {
    const slug=articleSlug.parse(input)
    if (!(await lstat(folder)).isDirectory()) throw new Error('Direktori demo tidak valid.')
    await unlink(join(folder,slug+'.json'))
    console.log('Snapshot dikeluarkan dari demo lokal. Muat ulang atau build ulang Worker.')
    return
  }
  const file=await open(input,'r')
  let raw
  try {
    const stat=await file.stat()
    if (!stat.isFile()||stat.size>32768) throw new Error('Snapshot harus berupa file JSON maksimal 32 KiB.')
    const buffer=Buffer.alloc(32769)
    const {bytesRead}=await file.read(buffer,0,buffer.length,0)
    if (bytesRead>32768) throw new Error('Snapshot melebihi batas.')
    raw=JSON.parse(buffer.subarray(0,bytesRead).toString('utf8'))
  } finally {
    await file.close()
  }
  const snapshot=publicSnapshot.parse(raw)
  await mkdir(folder,{recursive:true})
  if (!(await lstat(folder)).isDirectory()) throw new Error('Direktori demo tidak valid.')
  const count=(await readdir(folder)).filter(name=>name.endsWith('.json')).length
  if (count>=40) throw new Error('Maksimal 40 artikel demo.')
  await writeFile(join(folder,snapshot.slug+'.json'),JSON.stringify(snapshot,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log('Snapshot siap dibaca oleh Worker demo lokal. Tidak ada upload atau deployment.')
}
main().catch(error=>{
  console.error(error instanceof Error && error.name!=='ZodError' ? error.message : 'Skema snapshot tidak valid.')
  process.exitCode=1
})
