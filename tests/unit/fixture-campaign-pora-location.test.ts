import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
import {afterAll,beforeAll,expect,it} from 'vitest'
import {readFixtureCampaignPoraLocation} from '../../apps/api/src/gis/fixture-campaign-pora-location'

let db:PGlite
const expiry=Math.floor(Date.now()/1000)+3600
const owner='fixture-owner'
const pa='fixture-pa'
const lead='fixture-lead'
const sibling='fixture-sibling-lead'
const guest='fixture-other-owner'
const ids:Record<string,string>={[owner]:'1',[pa]:'2',[lead]:'3',[sibling]:'4',[guest]:'5'}
const actor=(subject=owner,campaignId='fixture-campaign')=>{
  const sessionToken=ids[subject]!.repeat(64)
  return {identity:{subject,email:subject+'@example.invalid',expiresAt:expiry},sessionToken,campaignId,
    idHash:createHash('sha256').update(sessionToken).digest('hex'),mandateId:subject+'-mandate'}
}
beforeAll(async()=>{
  db=new PGlite()
  for(const name of ['0001_iam_foundation','0003_iam_lifecycle','0004_pora_events','0005_agenda',
    '0009_staging_iam_agenda_role','0011_staging_delegation_role','0018_pora_report_metadata','0022_staging_request_scope','0023_staging_pora_scoped',
    '0037_agenda_catalog_location'])
    await db.exec(await readFile(new URL('../../database/postgres/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec(await readFile(new URL('../fixtures/campaign-register.sql',import.meta.url),'utf8'))
  await db.exec("INSERT INTO ayn_office.workspaces VALUES ('fixture-office','Synthetic office'),('fixture-other','Separate')")
  for(const subject of [owner,pa,lead,sibling,guest]){
    const a=actor(subject)
    await db.query('INSERT INTO ayn_office.identities VALUES ($1,$2,1)',[subject,a.identity.email])
    await db.query('INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at) VALUES ($1,$2,1,$3)',
      [a.idHash,subject,expiry])
  }
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-owner-mandate','fixture-owner','fixture-office','owner',NULL,1,$1),
      ('fixture-pa-mandate','fixture-pa','fixture-office','assistant','fixture-owner-mandate',1,$1),
      ('fixture-other-owner-mandate','fixture-other-owner','fixture-other','owner',NULL,1,$1)`,[expiry])
  await db.exec(`
    INSERT INTO ayn_office.pora_programs(workspace_id,id,name,description,created_by_mandate_id,
      updated_by_mandate_id,created_at,updated_at) VALUES
      ('fixture-office','fixture-program','Synthetic program','','fixture-owner-mandate','fixture-owner-mandate',1,1),
      ('fixture-other','fixture-program','Separate program','','fixture-other-owner-mandate','fixture-other-owner-mandate',1,1);
    INSERT INTO ayn_office.pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,
      created_by_mandate_id,updated_by_mandate_id,created_at,updated_at,synthetic_location_id) VALUES
      ('fixture-office','fixture-event','fixture-program','Synthetic event','','Noncatalog venue',1000,2000,
        'fixture-owner-mandate','fixture-owner-mandate',1,1,'balai-utara'),
      ('fixture-office','fixture-other-event','fixture-program','Another event','','Noncatalog venue',1000,2000,
        'fixture-owner-mandate','fixture-owner-mandate',1,1,NULL),
      ('fixture-other','fixture-event','fixture-program','Other office event','','Separate venue',1000,2000,
        'fixture-other-owner-mandate','fixture-other-owner-mandate',1,1,'taman-selatan');
    INSERT INTO ayn_campaign_fixture.campaigns VALUES
      ('fixture-office','fixture-campaign','fixture-event'),
      ('fixture-office','fixture-event-without-catalog','fixture-other-event'),
      ('fixture-other','fixture-campaign','fixture-event');
  `)
  await db.query(`INSERT INTO ayn_office.mandates(id,subject,workspace_id,event_id,role,parent_id,starts_at,expires_at)
    VALUES ('fixture-lead-mandate','fixture-lead','fixture-office','fixture-event','event_lead','fixture-pa-mandate',1,$1),
      ('fixture-sibling-lead-mandate','fixture-sibling-lead','fixture-office','fixture-other-event','event_lead',
        'fixture-pa-mandate',1,$1)`,[expiry])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
},20000)
afterAll(async()=>{await db?.close()})

it('returns only the catalog reference of the exact campaign event in the authorized workspace',async()=>{
  const expected={status:'ok',synthetic:true,source:'pora_event',scope:'campaign_context',
    eventId:'fixture-event',catalogId:'balai-utara'}
  for(const person of [owner,pa,lead])expect(await readFixtureCampaignPoraLocation(db,actor(person))).toEqual(expected)
  expect(await readFixtureCampaignPoraLocation(db,actor(guest))).toEqual({...expected,catalogId:'taman-selatan'})
  expect(await readFixtureCampaignPoraLocation(db,actor(owner,'fixture-event-without-catalog')))
    .toEqual({status:'not_available'})
})

it('does not expose locations outside the event mandate or after token, digest, mandate, or email mismatch',async()=>{
  for(const a of [
    actor(sibling),
    actor(lead,'fixture-event-without-catalog'),
    {...actor(lead),sessionToken:actor(owner).sessionToken},
    {...actor(lead),idHash:actor(owner).idHash},
    {...actor(lead),mandateId:actor(owner).mandateId},
    {...actor(lead),identity:{...actor(lead).identity,email:actor(owner).identity.email}},
    actor(owner,'fixture-nonexistent'),
  ])expect(await readFixtureCampaignPoraLocation(db,a)).toEqual({status:'not_available'})
  await db.exec('RESET ROLE')
  await db.query('UPDATE ayn_office.sessions SET revoked_at=2 WHERE subject=$1',[lead])
  await db.exec('SET ROLE ayn_staging_iam_agenda')
  expect(await readFixtureCampaignPoraLocation(db,actor(lead))).toEqual({status:'not_available'})
})
