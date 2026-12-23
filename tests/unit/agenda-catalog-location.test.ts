import { readdir, readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { expect, it } from 'vitest'
import { agendaCreate, agendaUpdate } from '../../packages/contracts/src/agenda'
import { agendaRepository } from '../../apps/api/src/agenda/repository'
import { postgresAgenda } from '../../apps/api/src/agenda/postgres-agenda'

const repo = new URL('../../database/', import.meta.url)
const after = (offset: number) => new Date(Date.now() + offset * 60_000).toISOString()
const create = {
  id: '00000000-0000-4000-a000-000000000111', visibility: 'office' as const, title: 'Agenda peta sintetis',
  location: 'Tempat sintetis', notes: '', startsAt: after(10), endsAt: after(20),
  locationId: 'balai-utara' as const,
}

it('accepts known IDs and explicit clearing without permitting raw coordinates', () => {
  expect(agendaCreate.parse(create).locationId).toBe('balai-utara')
  expect(agendaCreate.safeParse({ ...create, locationId:'tidak-terdaftar' }).success).toBe(false)
  expect(agendaCreate.safeParse({ ...create, coordinates:[107.52,-6.90] }).success).toBe(false)
  const { id:_id, visibility:_visibility, ...fields } = create
  void _id
  void _visibility
  expect(agendaUpdate.parse({ ...fields, locationId:null, version:1 }).locationId).toBeNull()
  expect(agendaUpdate.parse({ ...fields, locationId:undefined, version:1 }).locationId).toBeUndefined()
})

function sqliteAdapter(sqlite:DatabaseSync) {
  function prepare(sql:string) {
    return { bind(...args:(string|number|null)[]) {
      const values = Object.fromEntries(args.map((value,index)=>['?'+(index+1),value]))
      const statement = sqlite.prepare(sql)
      return { first:async()=>statement.get(values)??null, all:async()=>({ results:statement.all(values) }) }
    } }
  }
  return {
    prepare,
    batch:async(entries:ReturnType<ReturnType<typeof prepare>['bind']>[])=>Promise.all(entries.map(entry=>entry.all())),
  } as unknown as Parameters<typeof agendaRepository>[0]
}

it('persists only authorized catalog IDs with the same version and clearing behavior in PostgreSQL and D1', async () => {
  const sqlite = new DatabaseSync(':memory:')
  const pg = new PGlite({ extensions: { pgcrypto } })
  try {
    for(const [kind,db] of [['migrations',sqlite],['postgres',pg]] as const) {
      const dir = new URL(kind+'/',repo)
      for (const name of (await readdir(dir)).filter(name=>/^\d{4}_.+\.sql$/.test(name)).sort()) {
        if (kind==='postgres' && name.startsWith('0002_')) continue
        await db.exec(await readFile(new URL(name,dir),'utf8'))
      }
    }
    await pg.exec('SET search_path=ayn_office,pg_catalog')
    const expiry = Math.floor(Date.now()/1000)+600
    const owner = {subject:'gis-owner',email:'gis-owner@example.invalid',expiresAt:expiry}
    const other = {subject:'gis-other',email:'gis-other@example.invalid',expiresAt:expiry}
    const ownerToken = 'a'.repeat(64)
    const otherToken = 'b'.repeat(64)
    for(const db of [sqlite,pg]) await db.exec(`
      INSERT INTO workspaces VALUES('gis','Peta A'),('other-gis','Peta B');
      INSERT INTO identities VALUES('gis-owner','gis-owner@example.invalid',1),('gis-other','gis-other@example.invalid',1);
      INSERT INTO mandates(id,subject,workspace_id,role,starts_at,expires_at) VALUES
        ('gis-root','gis-owner','gis','owner',1,${expiry}),('gis-other-root','gis-other','other-gis','owner',1,${expiry});
      INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES
        ('${ownerToken}','gis-owner',1,${expiry}),('${otherToken}','gis-other',1,${expiry});
    `)
    const db = sqliteAdapter(sqlite)
    for(const [app,outsider,sql] of [
      [agendaRepository(db,owner,ownerToken,'gis'),agendaRepository(db,other,otherToken,'gis'),sqlite],
      [postgresAgenda(pg,owner,ownerToken,'gis'),postgresAgenda(pg,other,otherToken,'gis'),pg],
    ] as const) {
      const base = {title:create.title,location:create.location,notes:create.notes,startsAt:create.startsAt,endsAt:create.endsAt}
      expect(await app.create(create)).toMatchObject({status:'created',version:1})
      expect(await app.create(create)).toMatchObject({status:'replayed',version:1})
      expect(await app.create({...create,locationId:'taman-selatan'})).toEqual({status:'conflict'})
      expect(await app.get(create.id)).toMatchObject({locationId:'balai-utara'})
      await sql.exec(`INSERT INTO agenda_google_sync(workspace_id,agenda_id,subject,calendar_id,google_subject,generation,remote_id,request_meet,applied_version)
        VALUES('gis','${create.id}','gis-owner','fixture-calendar','fixture-google','fixture-generation','fixture-remote',0,1)`)
      expect(await outsider.get(create.id)).toBeNull()
      expect(await outsider.update(create.id,{...base,version:1,locationId:'taman-selatan'})).toEqual({status:'hidden'})
      expect(await app.update(create.id,{...base,version:1,notes:'catatan baru'})).toMatchObject({status:'updated'})
      expect(await app.get(create.id)).toMatchObject({locationId:'balai-utara'})
      expect(await app.update(create.id,{...base,version:1,locationId:null})).toEqual({status:'conflict'})
      expect(await app.update(create.id,{...base,version:2,locationId:null})).toMatchObject({status:'updated'})
      expect(await app.get(create.id)).not.toHaveProperty('locationId')
      expect(await app.update(create.id,{...base,version:3,locationId:'taman-selatan'})).toMatchObject({status:'updated'})
      expect(await app.update(create.id,{...base,version:4,location:'Alamat teks berbeda'})).toMatchObject({status:'updated'})
      expect(await app.get(create.id)).not.toHaveProperty('locationId')
      const page = await app.list({from:after(0),to:after(30)})
      expect(page?.entries[0]).toMatchObject({location:'Alamat teks berbeda',version:5})
      const version = "SELECT CAST(applied_version AS INTEGER) AS applied_version FROM agenda_google_sync WHERE workspace_id='gis'"
      expect(sql===sqlite ? sqlite.prepare(version).get()?.applied_version :
        (await pg.query<{applied_version:number}>(version)).rows[0]?.applied_version).toBe(5)
    }
    const bad = "UPDATE agenda_entries SET synthetic_location_id='unlisted', version=6 WHERE workspace_id='gis'"
    expect(()=>sqlite.exec(bad)).toThrow(/CHECK constraint/)
    await expect(pg.exec(bad)).rejects.toMatchObject({code:'23514'})
    const audit = "SELECT action FROM agenda_audit WHERE workspace_id='gis' ORDER BY version"
    const actions = ['created','updated','updated','updated','updated']
    expect(sqlite.prepare(audit).all().map(row=>row.action)).toEqual(actions)
    expect((await pg.query<{action:string}>(audit)).rows.map(row=>row.action)).toEqual(actions)
  } finally {
    sqlite.close()
    await pg.close()
  }
},20_000)
