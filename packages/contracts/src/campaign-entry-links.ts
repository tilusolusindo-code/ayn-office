import { z } from 'zod'
import { agendaId } from './agenda'
import { campaignPath } from './campaign-register'
import { teamTaskId } from './team'

export const campaignFixtureEntryId = z.string().regex(/^fixture-[a-z0-9-]{1,60}$/)
const evidence = {
  provenance: z.literal('explicit_fixture_association'),
  sourceRef: campaignFixtureEntryId,
  associationVersion: z.literal(1),
}
const link = z.discriminatedUnion('kind', [
  z.strictObject({ ...evidence, kind: z.literal('agenda'), id: agendaId }),
  z.strictObject({ ...evidence, kind: z.literal('task'), id: teamTaskId }),
])

export const campaignFixtureEntryLinksPath = (mandate: string, campaign: string, entry: string) =>
  campaignPath(mandate, campaign) + '/register/' + encodeURIComponent(entry) + '/links'
export const campaignFixtureEntryLinksResponse = z.strictObject({
  synthetic: z.literal(true), campaignId: campaignFixtureEntryId, entryId: campaignFixtureEntryId,
  links: z.array(link).max(2).refine(values=>new Set(values.map(x=>x.kind)).size===values.length),
})
