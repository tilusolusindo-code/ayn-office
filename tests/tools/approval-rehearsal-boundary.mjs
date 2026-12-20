import {lstat,readFile,readdir} from 'node:fs/promises'
import {join} from 'node:path'

// The Calendar series UI is a loopback-only rehearsal too: neither its chunk name nor its marker may ship.
const markers=['fixture-task-follow-up','ayn-local-approval-follow-up','fixture-approval-task-form',
  'google-series-import','ayn-local-google-series']
const maximum=16*1024*1024
const fail=()=>new Error('Unexpected approval rehearsal code or artifact layout in deployable output.')

/** Offline guard for deployable browser/worker files, not proof of live policy or release permission. */
export async function verifyApprovalRehearsalExcluded(root) {
  const entries=new Set()
  let visited=0,totalBytes=0
  async function walk(relative,depth=0) {
    const directory=join(root,relative)
    if(depth>4||!(await lstat(directory)).isDirectory())throw fail()
    for(const name of await readdir(directory)) {
      if(++visited>256||!/^[a-zA-Z0-9_.-]+$/.test(name)||markers.some(marker=>name.includes(marker)))throw fail()
      const path=join(relative,name),file=join(root,path)
      const info=await lstat(file)
      if(info.isDirectory()){await walk(path,depth+1);continue}
      if(!info.isFile())throw fail()
      if(!/\.(?:html|m?js)$/i.test(name))continue
      if(info.size<1||info.size>maximum)throw fail()
      const bytes=await readFile(file)
      totalBytes+=bytes.length
      if(bytes.length<1||bytes.length>maximum||totalBytes>4*maximum||markers.some(marker=>bytes.includes(marker)))throw fail()
      entries.add(path)
    }
  }
  if(!(await lstat(root)).isDirectory())throw fail()
  await walk('assets')
  await walk('bundle')
  if(!entries.has(join('assets','index.html'))||!entries.has(join('bundle','index.js')))throw fail()
  return {scanned:entries.size}
}
