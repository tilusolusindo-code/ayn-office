import process from 'node:process'
import { URL } from 'node:url'
import console from 'node:console'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'

const tables = ['workspaces','access_events','access_divisions','identities','mandates','invitations','sessions','access_audit','access_notifications']
const quote = (value) => '"' + value.replaceAll('"','""') + '"'
const filename = process.argv[2]
if (!filename || process.argv.length !== 3) throw new Error('Usage: node database/postgres/rehearse-iam.mjs <sqlite-backup>')

const source = new DatabaseSync(filename,{readOnly:true})
const target = new PGlite()
try {
  const integrity = Object.values(source.prepare('PRAGMA integrity_check').get() ?? {})
  if (integrity[0]!=='ok' || source.prepare('PRAGMA foreign_key_check').get()) throw new Error('SQLite integrity check failed')
  const migration = await readFile(new URL('./0001_iam_foundation.sql',import.meta.url),'utf8')
  await target.exec(migration)
  const counts = await target.transaction(async (txn)=>{
    await txn.exec('SET CONSTRAINTS ALL DEFERRED')
    const results = {}
    for (const name of tables) {
      // Install lifecycle triggers only after the historical audit is loaded.
      if (name === 'access_notifications') {
        const lifecycle = await readFile(new URL('./0003_iam_lifecycle.sql',import.meta.url),'utf8')
        await txn.exec(lifecycle.trim().slice('BEGIN;'.length,-'COMMIT;'.length))
      }
      const table = quote(name)
      const columns = source.prepare('PRAGMA table_info('+table+')').all().map(({name:column})=>quote(column))
      if (!columns.length) throw new Error('Missing source table '+name)
      const qualified = 'ayn_office.'+table
      const selections = columns.map((column)=>'CAST('+column+' AS TEXT) AS '+column).join(',')
      const localRows = source.prepare('SELECT '+selections+' FROM '+table).all()
      const insert = 'INSERT INTO '+qualified+' ('+columns.join(',')+') VALUES ('+columns.map((_,i)=>'$'+(i+1)).join(',')+')'
      for (const record of localRows) await txn.query(insert,Object.values(record))
      const {rows} = await txn.query('SELECT '+selections+' FROM '+qualified)
      const canonical = (values)=>values.map((value)=>JSON.stringify(Object.values(value))).sort()
      if (JSON.stringify(canonical(rows))!==JSON.stringify(canonical(localRows))) throw new Error('Data mismatch in '+name)
      results[name] = rows.length
    }
    await txn.query(`
      SELECT setval(pg_get_serial_sequence('ayn_office.access_audit','id'),
        greatest(coalesce(max(id),1),1),coalesce(max(id)>=1,false))
      FROM ayn_office.access_audit
    `)
    return results
  })
  console.log(JSON.stringify({status:'verified',tables:counts}))
} finally {
  source.close()
  await target.close()
}
