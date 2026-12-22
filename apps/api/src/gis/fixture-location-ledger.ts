import {geographicActivityFixture} from '../../../../packages/contracts/src/geographic-history'
import {replayVerifiedGeographicBoundaryFixtures} from '../../../../packages/contracts/src/geographic-boundary-provenance'
import type {QueryClient} from '../access/postgres-delegation'

type Activity = ReturnType<typeof geographicActivityFixture.parse>['activities'][number]
type Row={source:Activity['source'];activity_id:string;revision:number;occurred_at_ms:number;recorded_at_ms:number;
  source_ref:string;precision_m:number|null;location:Activity['location'];correction_reason:string|null}
type FactWrite={workspaceId:string;revision:number;sourceRef:string;precisionM:number|null;recordedAt:string;
  activity:Activity;correctionReason?:'coordinate'|'administrative_code'|'withheld'|'restored'}
type FactQuery={workspaceId:string;from:string;toExclusive:string;asOf:string}
const fields=`source,activity_id,revision,occurred_at_ms::double precision,recorded_at_ms::double precision,source_ref,precision_m,location,correction_reason`
const word=(v:string)=>{if(!/^fixture-[a-z0-9-]{1,60}$/.test(v))throw new Error('Expected a synthetic fixture key');return v}
const instant=(v:string)=>{const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v)throw new Error('Expected a canonical UTC timestamp');return n}
const date=(v:string)=>{const n=Date.parse(v+'T00:00:00Z');if(!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(v)||!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==v)throw new Error('Invalid WIB date');return Date.parse(v+'T00:00:00+07:00')}

export function fixtureLocationLedger(db:QueryClient) {
  return {
    async append({workspaceId,revision,sourceRef,precisionM,recordedAt,activity,correctionReason}:FactWrite) {
      const workspace=word(workspaceId)
      const verified=geographicActivityFixture.parse({synthetic:true,workspaceId:workspace,datasetId:'fixture-location-ledger',datasetVersion:'input',activities:[activity]}).activities[0]!
      if(verified.location.administrativeCode!==undefined)word(verified.location.administrativeCode)
      const id=word(verified.id)
      const ref=word(sourceRef)
      const occurred=Date.parse(verified.occurredAt)
      const sealed=instant(recordedAt)
      if(!Number.isInteger(revision)||revision<1||revision>1_000_000||!Number.isFinite(occurred)||sealed<occurred)
        throw new Error('Invalid fixture revision')
      if((revision===1)!==(correctionReason===undefined)||(correctionReason!==undefined&&!['coordinate','administrative_code','withheld','restored'].includes(correctionReason)))
        throw new Error('Correction reason required only for a later revision')
      if(verified.location.kind==='recorded'?(precisionM===null||!Number.isInteger(precisionM)||precisionM<1||precisionM>100000):precisionM!==null)
        throw new Error('Invalid location precision')
      const values=[workspace,verified.source,id,revision,occurred,sealed,ref,precisionM,JSON.stringify(verified.location),correctionReason??null]
      const result=await db.query<{revision:number}>(`
        INSERT INTO ayn_gis_fixture.location_facts
          (workspace_id,source,activity_id,revision,previous_revision,occurred_at_ms,recorded_at_ms,source_ref,precision_m,location,correction_reason)
        SELECT $1,$2,$3,$4,CASE WHEN $4::int=1 THEN NULL ELSE $4::int-1 END,$5,$6,$7,$8,$9::jsonb,$10
        WHERE $4::int=1 OR EXISTS (
          SELECT 1 FROM ayn_gis_fixture.location_facts p
          WHERE p.workspace_id=$1 AND p.source=$2 AND p.activity_id=$3 AND p.revision=$4::int-1
          AND p.occurred_at_ms=$5 AND p.recorded_at_ms<$6
        ) ON CONFLICT DO NOTHING RETURNING revision`,values)
      if(result.rows[0])return {status:'recorded',revision} as const
      const same=await db.query<{matches:boolean}>(`
        SELECT (occurred_at_ms=$5 AND recorded_at_ms=$6 AND source_ref=$7 AND precision_m IS NOT DISTINCT FROM $8
          AND location=$9::jsonb AND correction_reason IS NOT DISTINCT FROM $10) AS matches
        FROM ayn_gis_fixture.location_facts WHERE workspace_id=$1 AND source=$2 AND activity_id=$3 AND revision=$4`,values)
      if(!same.rows[0])return {status:'invalid_previous_revision'} as const
      return same.rows[0].matches?{status:'replayed',revision} as const:{status:'conflict'} as const
    },

    async asOf({workspaceId,from,toExclusive,asOf}:FactQuery) {
      const scope=word(workspaceId), start=date(from), end=date(toExclusive), cutoff=instant(asOf)
      if(end<=start||end-start>366*5*86_400_000)throw new Error('Invalid fixture period')
      const {rows}=await db.query<Row>(`
        SELECT DISTINCT ON (source,activity_id) ${fields}
        FROM ayn_gis_fixture.location_facts
        WHERE workspace_id=$1 AND occurred_at_ms>=$2 AND occurred_at_ms<$3 AND recorded_at_ms<=$4
        ORDER BY source,activity_id,revision DESC LIMIT 10001`,[scope,start,end,cutoff])
      if(rows.length>10000)throw new Error('Fixture replay page limit')
      const facts=rows.map(r=>({
        source:r.source,id:r.activity_id,occurredAt:new Date(r.occurred_at_ms).toISOString(),
        location:r.location,revision:r.revision,precisionM:r.precision_m,sourceRef:r.source_ref,
        recordedAt:new Date(r.recorded_at_ms).toISOString(),correctionReason:r.correction_reason,
      }))
      const batch=geographicActivityFixture.parse({
        synthetic:true,workspaceId:scope,datasetId:'fixture-location-ledger',
        datasetVersion:'as-of-'+cutoff,activities:facts.map(({source,id,occurredAt,location})=>({source,id,occurredAt,location})),
      })
      return {batch,facts}
    },
  }
}

export async function replayFixtureLocationLedger(db:QueryClient,input:FactQuery&{before:unknown;after:unknown}) {
  const {batch}=await fixtureLocationLedger(db).asOf(input)
  return replayVerifiedGeographicBoundaryFixtures({batch,before:input.before,after:input.after,
    period:{from:input.from,toExclusive:input.toExclusive}})
}
