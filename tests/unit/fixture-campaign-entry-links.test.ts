import { afterAll, beforeAll, expect, it } from 'vitest'
import { campaignFixtureEntryLinksPath, campaignFixtureEntryLinksResponse } from '../../packages/contracts/src/campaign-entry-links'
import { campaignLineageFixture, openCampaignLineageFixtureDataset } from '../support/v3-campaign-lineage-fixture'
import type { CampaignLineagePersona } from '../support/v3-campaign-lineage-fixture'

const {campaign, mandates, entries, sourceIds, privateTitle}=campaignLineageFixture
const {linked,leadLinked,privateEntry,wrongWorkspaceTask}=entries
const {agendaId,paTask,eventTask}=sourceIds
const mandate=(who:CampaignLineagePersona)=>mandates[who]
let fixture:Awaited<ReturnType<typeof openCampaignLineageFixtureDataset>>

beforeAll(async()=>{fixture=await openCampaignLineageFixtureDataset()},20_000)
afterAll(async()=>{await fixture?.bridge.close()})

function fetchLinks(who:CampaignLineagePersona|null, entry:string=linked, selected:string=who?mandate(who):mandate('owner'),
  mode:'development'|'production'='development', sessionActor=who, suffix='') {
  return fixture.bridge.request(campaignFixtureEntryLinksPath(selected,campaign,entry)+suffix,{actor:who,sessionActor,mode})
}
async function links(who:CampaignLineagePersona,entry:string=linked){
  const res=await fetchLinks(who,entry)
  expect(res.status).toBe(200)
  expect(res.headers.get('Cache-Control')).toBe('no-store')
  const data:unknown=await res.json()
  expect(JSON.stringify(data)).not.toContain(privateTitle)
  return campaignFixtureEntryLinksResponse.parse(data).links
}

it('returns only exact links whose current campaign and independent source ACL both match',async()=>{
  expect(await links('owner')).toEqual([
    {kind:'agenda',id:agendaId,provenance:'explicit_fixture_association',sourceRef:'fixture-explicit-agenda',associationVersion:1},
    {kind:'task',id:paTask,provenance:'explicit_fixture_association',sourceRef:'fixture-explicit-task',associationVersion:1},
  ])
  expect(await links('pa')).toHaveLength(2)
  expect(await links('lead')).toEqual([])
  expect(await links('owner',leadLinked)).toEqual([])
  expect(await links('lead',leadLinked)).toMatchObject([{kind:'task',id:eventTask}])
  expect(await links('pa',leadLinked)).toMatchObject([{kind:'task',id:eventTask}])
})

it('omits private or wrong-workspace/event associations and hides them at table RLS as well',async()=>{
  for(const [who,entry] of [['owner',privateEntry],['pa',privateEntry],['owner',wrongWorkspaceTask],
    ['pa','fixture-sibling-task'],['other',linked]] as const)expect(await links(who,entry)).toEqual([])
  const ownerScope=fixture.scope('owner')
  const { rows }=await ownerScope.query<{source_ref:string}>('SELECT source_ref FROM ayn_campaign_fixture.entry_source_links ORDER BY kind')
  expect(rows).toEqual([{source_ref:'fixture-explicit-agenda'},{source_ref:'fixture-explicit-task'}])
  await expect(ownerScope.query('DELETE FROM ayn_campaign_fixture.entry_source_links')).rejects.toMatchObject({code:'42501'})
})

it('returns no source IDs for lost access, invalid session, unknown entry or nondevelopment',async()=>{
  for(const response of [
    await fetchLinks('wrong'),await fetchLinks('revoked'),await fetchLinks('lead',linked,mandate('owner')),
    await fetchLinks('lead',linked,mandate('lead'),'development','owner'),
    await fetchLinks('owner','fixture-unknown'),await fetchLinks('owner',linked,mandate('owner'),'production'),
  ]) {
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({error:{code:'not_found'}})
  }
  expect((await fetchLinks(null)).status).toBe(401)
  expect((await fetchLinks('owner',linked,mandate('owner'),'development','owner','?debug=1')).status).toBe(400)
})

it('rejects external URLs and unlisted fixture routes without network access',async()=>{
  await expect(fixture.bridge.request('https://else.example.invalid/')).rejects.toThrow('Expected a local fixture path')
  await expect(fixture.bridge.request('//campaign.example.invalid/')).rejects.toThrow('Expected a local fixture path')
  const res=await fixture.bridge.request('/api/v1/agenda')
  expect(res.status).toBe(404)
  expect(await res.json()).toEqual({error:{code:'not_found'}})
})
