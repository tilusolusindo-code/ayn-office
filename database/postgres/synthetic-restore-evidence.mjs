import { Blob } from 'node:buffer'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { checkPrivateAssetParity } from './check-private-asset-parity.mjs'

const quote=(v)=>'"'+v.replaceAll('"','""')+'"'
const sha=(values)=>createHash('sha256').update(JSON.stringify(values,(key,value)=>typeof value==='bigint'?String(value):value)).digest('hex')
const textOrder=(a,b)=>a<b?-1:a>b?1:0

function sqliteFingerprint(db) {
  const schema=db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name").all()
  const tables=schema.filter(r=>r.type==='table').map(r=>{
    const statement=db.prepare('SELECT * FROM '+quote(r.name))
    statement.setReadBigInts(true)
    const rows=statement.all().map(row=>sha(Object.entries(row))).sort(textOrder)
    return [r.name,rows.length,sha(rows)]
  })
  return {schema:sha(schema),tables}
}

async function postgresFingerprint(db) {
  const {rows: tables}=await db.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema='ayn_office' AND table_type='BASE TABLE' ORDER BY table_name")
  const combined=tables.map(({name},i)=>`SELECT ${i} AS slot,(SELECT count(*)::int FROM ayn_office.${quote(name)}) AS count,
    (SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text COLLATE "C"),'[]'::jsonb)::text
     FROM ayn_office.${quote(name)} t) AS ordered_rows`).join(' UNION ALL ')
  assert.ok(combined.length>0,'Synthetic PostgreSQL inventory cannot be empty')
  const {rows}=await db.query(combined+' ORDER BY slot')
  const {rows: protections}=await db.query(`
    SELECT c.relname AS name,c.relrowsecurity,c.relforcerowsecurity,
      ARRAY(SELECT p.polname FROM pg_policy p WHERE p.polrelid=c.oid ORDER BY p.polname) AS policies,
      ARRAY(SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid=c.oid ORDER BY k.conname) AS constraints
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='ayn_office' AND c.relkind='r' ORDER BY c.relname`)
  return {tables:rows.map(r=>[tables[r.slot].name,r.count,sha(r.ordered_rows)]),protections:sha(protections)}
}

// This helper is only used by the in-memory synthetic migration rehearsal.
// It never opens operator data, touches a provider, changes routing, or issues a release receipt.
export async function verifyIndependentSyntheticRestore({root,source,target,committedDir,sourceJson,sourceDir,projections}) {
  const sourceBefore=sqliteFingerprint(source)
  const targetBefore=await postgresFingerprint(target)
  const d1BackupPath=join(root,'legacy-synthetic.sqlite')
  await backup(source,d1BackupPath)
  const legacyRestored=new DatabaseSync(d1BackupPath,{readOnly:true})
  try {
    assert.equal(legacyRestored.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
    assert.deepEqual(legacyRestored.prepare('PRAGMA foreign_key_check').all(),[])
    assert.deepEqual(sqliteFingerprint(legacyRestored),sourceBefore,'Independent legacy source restore changed schema or rows')
  } finally {
    legacyRestored.close()
  }

  const image=await target.dumpDataDir('gzip')
  const restorePath=join(root,'native-synthetic.tar.gz')
  await writeFile(restorePath,new Uint8Array(await image.arrayBuffer()))
  const restored = new PGlite({loadDataDir:new Blob([new Uint8Array(await readFile(restorePath))])})
  try {
    assert.deepEqual(await postgresFingerprint(restored),targetBefore,'Independent PostgreSQL restore changed rows or protections')
    const restoredDir=join(root,'restored-private')
    await cp(committedDir,restoredDir,{recursive:true,errorOnExist:true,force:false})
    await restored.exec('SET search_path TO ayn_office, pg_catalog')
    const manifest={}
    for (const [kind,sql] of Object.entries(projections)) manifest[kind]=(await restored.query(sql)).rows
    const restoredJson=join(root,'restored-private.json')
    await writeFile(restoredJson,JSON.stringify(manifest))
    const parity=await checkPrivateAssetParity(sourceJson,sourceDir,restoredJson,restoredDir)
    assert.equal(parity.status,'match','Independent object restore does not match restored metadata and source bytes')

    const picked=manifest.team[0]
    assert.ok(picked,'The synthetic corruption test requires a Team object')
    const pickedPath=join(restoredDir,picked.key)
    const bytes=await readFile(pickedPath)
    assert.ok(bytes.length)
    bytes[0]^=1
    await writeFile(pickedPath,bytes)
    const corrupted=await checkPrivateAssetParity(sourceJson,sourceDir,restoredJson,restoredDir)
    assert.equal(corrupted.status,'mismatch','A same-size byte change must be detected in the restored copy')
    const committedJson=join(root,'target.json')
    assert.equal((await checkPrivateAssetParity(sourceJson,sourceDir,committedJson,committedDir)).status,'match','Negative test modified the committed copy')
    assert.deepEqual(sqliteFingerprint(source),sourceBefore)
    assert.deepEqual(await postgresFingerprint(target),targetBefore)
    return {verified:true,legacyTables:sourceBefore.tables.length,nativeTables:targetBefore.tables.length,
      matchingObjects:parity.target.objects,simulatedCorruptionRejected:true,originalsUnchanged:true,cloudEvidence:false}
  } finally {
    await restored.close()
  }
}
