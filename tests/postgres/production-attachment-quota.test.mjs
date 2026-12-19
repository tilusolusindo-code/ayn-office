import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {URL} from 'node:url'
import {PGlite} from '@electric-sql/pglite'

const schema=await readFile(new URL('../../database/postgres/proposals/production_attachment_admission.sql',import.meta.url),'utf8')
const reserve=async (db,actor,workspace,bytes=1,id=randomUUID())=>
  (await db.query('select ayn_attachment_gate.reserve($1,$2,$3,$4) as admitted',[id,actor,workspace,bytes])).rows[0].admitted

test('actor, workspace, and global budgets cannot be bypassed by rotating other scope values',async()=>{
  const db=new PGlite()
  try {
    await db.exec(schema)
    const batch=await Promise.all(Array.from({length:8},(_,i)=>reserve(db,'actor-a','w'+i)))
    assert.equal(batch.filter(Boolean).length,3)
    assert.equal((await Promise.all(Array.from({length:8},(_,i)=>reserve(db,'b'+i,'shared')))).filter(Boolean).length,6)
    const final=await Promise.all(Array.from({length:8},(_,i)=>reserve(db,'c'+i,'different'+i)))
    assert.equal(final.filter(Boolean).length,3)
  } finally {await db.close()}
})

test('byte limits, rollback, defaults and single-use clean evidence',async()=>{
  const db=new PGlite()
  try {
    await db.exec(schema)
    assert.equal(await reserve(db,'a','w',5242880),true)
    assert.equal(await reserve(db,'a','w',5242880),true)
    assert.equal(await reserve(db,'a','w',1),false)
    const id=randomUUID(), key=randomUUID(), digest='a'.repeat(64)
    await assert.rejects(db.transaction(async tx=>{
      assert.equal(await reserve(tx,'b','w',32,id),true)
      throw Error('rollback fixture')
    }))
    const register=async (actor,space,sz,dig=digest,k=key)=>
      (await db.query('select ayn_attachment_gate.register_clean($1,$2,$3,$4,$5,$6,$7) as admitted',[id,actor,space,k,dig,sz,'fixture-retention'])).rows[0].admitted
    assert.equal(await register('b','w',32),false)
    assert.equal(await reserve(db,'b','w',32,id),true)
    assert.equal(await register('different','w',32),false)
    assert.equal(await register('b','different',32),false)
    assert.equal(await register('b','w',31),false)
    assert.equal(await register('b','w',32,'invalid'),false)
    assert.equal(await register('b','w',32),true)
    assert.equal(await register('b','w',32,digest,randomUUID()),false)
    await db.exec('create role ordinary nologin; set role ordinary')
    await assert.rejects(reserve(db,'a','w'),err=>err.code==='42501')
  } finally {await db.close()}
})
