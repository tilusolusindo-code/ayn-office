import {readdir, readFile} from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { expect, it } from 'vitest'
import type { GoogleEvent } from '../../apps/api/src/google/client'
import { googleTokenVault } from '../../apps/api/src/google/crypto'
import { postgresAgendaSyncJobs } from '../../apps/api/src/sync/postgres-outbox'
import { runAgendaSyncBatch } from '../../apps/api/src/sync/service'

it('defers writes with insufficient lease time and reconciles uncertain provider acceptance without a duplicate', async () => {
  const db = new PGlite({ extensions: { pgcrypto } })
  const dir = new URL('../../database/postgres/',import.meta.url)
  try {
    for (const file of (await readdir(dir)).filter(file=>/^\d{4}_.+\.sql$/.test(file) && !file.startsWith('0002_')).sort()) {
      await db.exec(await readFile(new URL(file,dir),'utf8'))
    }
    const settings = {
      clientId:'synthetic-client',secret:'synthetic-only',redirect:'https://staging.example.invalid/',
      tokenKey:Buffer.alloc(32,19).toString('base64url'),
    }
    const sealed = await (await googleTokenVault(settings.tokenKey)).seal('synthetic-refresh',['google-refresh','owner','ws'])
    await db.exec(`
      INSERT INTO ayn_office.workspaces VALUES ('ws','Synthetic workspace');
      INSERT INTO ayn_office.identities VALUES ('owner','owner@example.invalid',ayn_office.epoch_seconds());
      INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
        VALUES ('mandate','owner','ws','owner',NULL,ayn_office.epoch_seconds()-60,ayn_office.epoch_seconds()+3600);
      INSERT INTO ayn_office.agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,
        starts_at,ends_at,status,version,created_at,updated_at,updated_by)
        VALUES ('ws','meeting','owner','office','Synthetic event','','',1925000000000,1925003600000,
        'scheduled',1,ayn_office.epoch_seconds(),ayn_office.epoch_seconds(),'owner');
    `)
    await db.query(`INSERT INTO ayn_office.google_calendar_connections(subject,workspace_id,google_subject,google_email,
      refresh_sealed,calendar_id,calendar_name,created_at)
      VALUES ('owner','ws','synthetic-google','owner@example.invalid',$1,'calendar','Synthetic calendar',ayn_office.epoch_seconds())`,[sealed])
    await db.exec(`INSERT INTO ayn_office.agenda_google_sync(workspace_id,agenda_id,subject,calendar_id,google_subject,generation,remote_id,request_meet)
      SELECT workspace_id,'meeting',subject,calendar_id,google_subject,sync_generation,'synthetic-outbox',0
      FROM ayn_office.google_calendar_connections WHERE subject='owner'`)
    let phase: 'short'|'uncertain'|'retry' = 'short'
    let remote: GoogleEvent | undefined
    let creates = 0
    let reads = 0
    const request: typeof fetch = async (input, options) => {
      const url = new URL(String(input))
      if (url.hostname === 'oauth2.googleapis.com') return Response.json({access_token:'synthetic-access',expires_in:3600})
      expect(url.hostname).toBe('www.googleapis.com')
      if (options?.method === 'GET') {
        reads += 1
        if (phase === 'short') {
          await db.exec("UPDATE ayn_office.agenda_google_sync SET lease_expires_at=ayn_office.epoch_seconds()+1 WHERE remote_id='synthetic-outbox'")
        }
        return remote ? Response.json(remote) : new Response(null,{status:404})
      }
      expect(options?.method).toBe('POST')
      creates += 1
      expect(phase).toBe('uncertain')
      const event = JSON.parse(String(options?.body)) as GoogleEvent
      expect(event.id).toBe('synthetic-outbox')
      remote = {...event,etag:'"synthetic"',status:'confirmed'}
      return new Response(null,{status:503}) // Provider accepted but acknowledgment was uncertain.
    }
    const run = () => runAgendaSyncBatch(postgresAgendaSyncJobs(db),settings,request)
    const row = async () => (await db.query(`SELECT applied_version::int, last_error, lease,
      next_attempt_at>ayn_office.epoch_seconds() AS cooling FROM ayn_office.agenda_google_sync`)).rows[0]
    await run()
    expect(reads).toBeGreaterThan(0)
    expect(creates).toBe(0)
    expect(await row()).toEqual({applied_version:0,last_error:null,lease:null,cooling:false})
    phase = 'uncertain'
    await run()
    expect(creates).toBe(1)
    expect(await row()).toEqual({applied_version:0,last_error:'temporary',lease:null,cooling:true})
    phase = 'retry'
    await run()
    expect(creates).toBe(1)
    expect(await row()).toEqual({applied_version:0,last_error:'temporary',lease:null,cooling:true})
    await db.exec("UPDATE ayn_office.agenda_google_sync SET next_attempt_at=0 WHERE remote_id='synthetic-outbox'")
    await run()
    expect(creates).toBe(1)
    expect(await row()).toEqual({applied_version:1,last_error:null,lease:null,cooling:false})
  } finally { await db.close() }
},30000)
