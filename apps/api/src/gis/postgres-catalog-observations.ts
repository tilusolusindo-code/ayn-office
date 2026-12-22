import {catalogObservationResponse} from '../../../../packages/contracts/src/catalog-observation'
import type {catalogObservationCommand} from '../../../../packages/contracts/src/catalog-observation'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'

type Scope={workspace:string;mandateId:string;email:string}
type Command=ReturnType<typeof catalogObservationCommand.parse>
type Row={id:string;workspace_id:string;mandate_id:string;from_ms:number;until_ms:number;captured_ms:number;cells:unknown}
const columns=`id,workspace_id,mandate_id,from_ms::double precision,until_ms::double precision,
  floor(extract(epoch from captured_at)*1000)::double precision AS captured_ms,cells`
const source=`WITH permitted AS (
  SELECT m.workspace_id,m.id FROM ayn_office.staging_actor() m
  JOIN ayn_office.identities i ON i.subject=m.subject AND i.email=$3
  WHERE m.workspace_id=$1 AND m.id=$2 AND m.role IN ('owner','assistant')
    AND m.event_id IS NULL AND m.division_id IS NULL
)`
const asWib=(ms:number)=>new Date(ms+25_200_000).toISOString().slice(0,10)
const start=(value:string)=>Date.parse(value+'T00:00:00+07:00')
const denied={status:'not_found'} as const
const conflict={status:'conflict'} as const

function response(row:Row) {
  return catalogObservationResponse.parse({
    workspaceId:row.workspace_id,observationId:row.id,capturedAt:new Date(row.captured_ms).toISOString(),
    metric:'catalog_activity_starts',locationCatalog:'synthetic',coverage:'current_rows_with_catalog_location',
    timezone:'Asia/Jakarta',provenance:'captured_current_rows',historicalReplay:false,
    period:{from:asWib(row.from_ms),toExclusive:asWib(row.until_ms)},cells:row.cells,
  })
}

/** Use only a scopePostgres client bound to a verified actor and selected mandate. */
export function postgresCatalogObservations(db:QueryClient & TransactionClient,scope:Scope) {
  const params=[scope.workspace,scope.mandateId,scope.email]
  async function find(tx:QueryClient,id:string) {
    const found=await tx.query<Row>(source+`
      SELECT ${columns} FROM ayn_office.gis_catalog_observations o
      WHERE o.workspace_id=$1 AND o.id=$4::uuid AND EXISTS(SELECT 1 FROM permitted)`,[...params,id])
    return found.rows[0]
  }
  return {
    async read(id:string) {
      const existing=await find(db,id)
      return existing?response(existing):null
    },
    async capture({observationId,from,toExclusive}:Command) {
      const fromMs=start(from),untilMs=start(toExclusive)
      const compare=(row:Row|undefined)=>{
        if(!row)return denied
        if(row.mandate_id!==scope.mandateId||row.from_ms!==fromMs||row.until_ms!==untilMs)return conflict
        return {status:'replayed',observation:response(row)} as const
      }
      return db.transaction(async tx=>{
        const prior=await find(tx,observationId)
        if(prior)return compare(prior)
        const {rows:[inserted]}=await tx.query<Row>(source+`
          INSERT INTO ayn_office.gis_catalog_observations(workspace_id,id,mandate_id,from_ms,until_ms)
          SELECT a.workspace_id,$4::uuid,a.id,$5,$6 FROM permitted a
          ON CONFLICT DO NOTHING RETURNING ${columns}`,[...params,observationId,fromMs,untilMs])
        if(inserted)return {status:'recorded',observation:response(inserted)} as const
        return compare(await find(tx,observationId))
      })
    },
  }
}
