import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { readGisV3Part } from '../support/gis-v3-sql'

const root = new URL('../../', import.meta.url)
const readSource = (path: string) => readFile(new URL(path, root), 'utf8')

it('keeps legacy catalog GIS reads development-only and default-deny', async () => {
  const route = await readSource('apps/api/src/gis/catalog-gis-routes.ts')
  expect(route).toContain('releaseEnabled:(env:WorkerBindings)=>boolean=()=>false')
  expect(route).toContain("c.env.APP_MODE!=='development'||!releaseEnabled(c.env)")
  expect(route).toContain('scopePostgres(database(c.env),actor.identity.subject,token,mandate.data)')
  expect(route).toContain("locationCatalog:'synthetic'")
  expect(route).toContain("coverage:'current_rows_with_catalog_location'")
})

it('keeps catalog observations development-only and behind both release gates', async () => {
  const route = await readSource('apps/api/src/gis/catalog-observation-routes.ts')
  const staging = await readSource('apps/api/src/postgres-staging.ts')
  const repository = await readSource('apps/api/src/gis/postgres-catalog-observations.ts')
  expect(route).toContain('enabled:(env:WorkerBindings)=>boolean=()=>false')
  expect(route).toContain("c.env.APP_MODE!=='development'||!enabled(c.env)")
  expect(route).toContain('scopePostgres(database(c.env),a.identity.subject,a.token,a.mandateId)')
  expect(staging).toContain("enableV33(env)&&env.ENABLE_POSTGRES_STAGING_GIS_OBSERVATIONS==='true'")
  expect(repository).toContain("m.role IN ('owner','assistant')")
  expect(repository).toContain("locationCatalog:'synthetic'")
})

it('keeps persisted boundary and replay endpoints explicitly synthetic and development-only', async () => {
  const route = await readSource('apps/api/src/gis/versioned-gis-fixture-routes.ts')
  const staging = await readSource('apps/api/src/postgres-staging.ts')
  const local = await readSource('apps/api/src/postgres-gis-local.ts')
  expect(route).toContain("c.env.APP_MODE!=='development'")
  expect(route).toContain("m.role IN ('owner','assistant')")
  expect(route).toContain('synthetic:true,official:false')
  expect(staging).toContain('if(localFeatures.gisFixtureReads===true)')
  expect(staging).toContain('versionedGisFixtureRoutes(\n      requestIdentity,scopedDatabase,true')
  expect(local).toContain("request.method!=='GET'||!allowed.has(hostname)")
  expect(local).toContain("env.APP_MODE!=='development'")
})

it('does not allow fixture area aggregates to be mistaken for registered official data', async () => {
  const aggregate = await readSource('apps/api/src/gis/fixture-area-aggregate-release.ts')
  const boundary = await readSource('apps/api/src/gis/fixture-boundary-registry.ts')
  expect(aggregate).toContain("origin:z.literal('synthetic_fixture')")
  expect(aggregate).toContain("usage:z.literal('fixture_only')")
  expect(aggregate).toContain('fixtureBoundaryRegistry(db).inspect(actor')
  expect(aggregate).toContain("a.role='owner'")
  expect(boundary).toContain('Disposable GIS contract rehearsal')
  expect(boundary).toContain('does not activate a boundary')
})


it('mounts registered geometry only behind development, V3.3, and explicit geometry release gates', async () => {
  const staging = await readSource('apps/api/src/postgres-staging.ts')
  const route = await readSource('apps/api/src/gis/geometry-routes.ts')
  const repository = await readSource('apps/api/src/gis/postgres-gis-geometry.ts')
  const storage = await readGisV3Part('geometry_storage')
  expect(staging).toContain("if (profile==='development') {")
  expect(staging).toContain("enableV33(env)&&env.ENABLE_POSTGRES_STAGING_GIS_GEOMETRY==='true'")
  expect(route).toContain("const operationEnabled=operation==='ingest'?ingestEnabled(c.env):enabled(c.env)")
  expect(route).toContain("c.env.APP_MODE!=='development'||!operationEnabled")
  expect(route).toContain('ingestEnabled:(env:WorkerBindings)=>boolean=()=>false')
  expect(route).toContain('scopePostgres(database(c.env),a.identity.subject,a.token,a.mandateId)')
  expect(route).toContain('sameOrigin(c)')
  expect(repository).toContain('validateSyntheticGeometry')
  expect(repository).toContain('sha256Hex(result.canonical)')
  expect(repository).toContain('gis_store_geometry_payload')
  expect(repository).toContain('gis_read_geometry_payload')
  expect(storage).toContain('FOR SHARE')
  expect(storage).toContain('gis_geometry_access_audit')
  expect(storage).toContain('ayn_gis_ingest_definer')
  expect(storage).toContain('ayn_gis_read_definer')
})

it('keeps the offline DKI code audit utility local-only and identifier-preserving', async () => {
  const script = await readSource('scripts/gis/audit-dki-kelurahan-codes.py')
  expect(script).toContain('This script never downloads data')
  expect(script).toContain('encoding="utf-8-sig"')
  expect(script).toContain('Identifiers were read as strings')
  expect(script).toContain('duplicate_idkemendgari')
  expect(script).not.toContain('requests.get(')
  expect(script).not.toContain('psycopg')
})


it('binds GIS database context transaction-locally for every scoped query', async () => {
  const scope = await readSource('apps/api/src/postgres/request-scope.ts')
  const client = await readSource('apps/api/src/postgres/client.ts')
  expect(scope).toContain('db.transaction(async tx=>')
  expect(scope).toContain("set_config('ayn.subject',$1,true)")
  expect(scope).toContain("set_config('ayn.session_token',$2,true)")
  expect(scope).toContain("set_config('ayn.mandate',$3,true)")
  expect(scope).toContain('return operation(tx)')
  expect(scope).toContain('query:<Row>(sql:string,params?:Parameters<QueryClient')
  expect(client).toContain("sql.begin('isolation level read committed'")
  expect(client).toContain("SET LOCAL statement_timeout = '10s'")
})

it('does not authorize GIS data from route parameters or UI roles alone', async () => {
  const route = await readSource('apps/api/src/gis/catalog-gis-routes.ts')
  const observations = await readSource('apps/api/src/gis/postgres-catalog-observations.ts')
  const design = await readSource('docs/GIS_REGISTERED_DATASET_READ_DESIGN.md')
  expect(route).toContain('scopePostgres(database(c.env),actor.identity.subject,token,mandate.data)')
  expect(route).not.toContain('actor.identity.subject===c.req.param')
  expect(observations).toContain('FROM ayn_office.staging_actor() m')
  expect(observations).toContain('m.workspace_id=$1 AND m.id=$2')
  expect(design).toContain('role-based permissions elsewhere in AYN do not create GIS dataset access')
  expect(design).toContain('same transaction')
})


it('does not present the mounted catalog aggregate as an official geometry layer', async () => {
  const staging = await readSource('apps/api/src/postgres-staging.ts')
  const route = await readSource('apps/api/src/gis/catalog-gis-routes.ts')
  const registeredDesign = await readSource('docs/GIS_REGISTERED_DATASET_READ_DESIGN.md')
  expect(staging).toContain("if (profile==='development') {")
  expect(staging).toContain("app.route('/',catalogGisRoutes(requestIdentity,database,enableV33))")
  expect(route).toContain("locationCatalog:'synthetic'")
  expect(route).toContain("metric:'catalog_activity_starts'")
  expect(route).not.toContain('FeatureCollection')
  expect(route).not.toContain('geometry:')
  expect(registeredDesign).toContain('no registered geometry/feature storage table')
})


it('keeps campaign area coverage and catalog binding distinct from official geography or verified visits', async () => {
  const coverage = await readSource('apps/api/src/campaign/postgres-campaign-area-coverage.ts')
  const binding = await readSource('apps/api/src/campaign/postgres-campaign-catalog-binding.ts')
  const contract = await readSource('packages/contracts/src/campaign-area-coverage.ts')
  const semantics = await readSource('docs/GIS_CAMPAIGN_LOCATION_SEMANTICS.md')
  expect(coverage).toContain("locationCatalog:'synthetic'")
  expect(coverage).toContain("source:'explicit_current_office_agenda_catalog'")
  expect(coverage).toContain("basis:'no_independent_visit_evidence',entries:null")
  expect(coverage).toContain("not_verified_visits_or_electoral_metrics")
  expect(binding).toContain('confirmed_catalog_binding_not_visit_evidence')
  expect(contract).toContain("locationCatalog:z.literal('synthetic')")
  expect(contract).toContain("entries:z.null()")
  expect(semantics).toContain('North/south catalog buckets are never presented as official DKI administrative regions')
  expect(semantics).toContain('not verified visits or electoral metrics')
})


it('documents that campaign historical reconciliation does not snapshot geographic attribution', async () => {
  const reconciliation = await readSource('apps/api/src/campaign/postgres-campaign-reconciliation.ts')
  const sourceLinks = await readSource('apps/api/src/campaign/postgres-campaign-source-links.ts')
  const coverage = await readSource('apps/api/src/campaign/postgres-campaign-area-coverage.ts')
  const audit = await readSource('docs/GIS_HISTORICAL_LOCATION_EVIDENCE_AUDIT.md')
  expect(reconciliation).toContain('statement_timestamp() AS observed_at')
  expect(sourceLinks).toContain("'linked_at',l.recorded_at")
  expect(sourceLinks).toContain("provenance:'explicit_operational_association'")
  expect(coverage).toContain('g.synthetic_location_id AS location_id')
  expect(coverage).toContain('current_mutable_agenda_location_not_historical_proof')
  expect(audit).toContain('does not snapshot the Agenda row\'s location')
  expect(audit).toContain('old attribution remains unchanged in historical mode')
})


it('keeps historical GIS attribution append-only and separate from visit verification', async () => {
  const design = await readSource('docs/GIS_HISTORICAL_ATTRIBUTION_V1_DESIGN.md')
  const coverage = await readSource('apps/api/src/campaign/postgres-campaign-area-coverage.ts')
  const links = await readSource('apps/api/src/campaign/postgres-campaign-source-links.ts')
  expect(design).toContain('supersedes_assertion_id')
  expect(design).toContain('as_recorded')
  expect(design).toContain('as_valid_at')
  expect(design).toContain('reconstructed_from_current_source')
  expect(design).toContain('A synthetic location ID cannot be converted to an official administrative code')
  expect(coverage).toContain('current_mutable_agenda_location_not_historical_proof')
  expect(links).toContain('explicit_operational_association')
  expect(design).toContain('Do not infer verified visits')
})


it('documents database mapping constraints for append-only campaign location attribution', async () => {
  const mapping = await readSource('docs/GIS_HISTORICAL_ATTRIBUTION_DATABASE_MAPPING.md')
  const sourceLinks = await readSource('apps/api/src/campaign/postgres-campaign-source-links.ts')
  const coverage = await readSource('apps/api/src/campaign/postgres-campaign-area-coverage.ts')
  expect(sourceLinks).toContain("'linked_at',l.recorded_at")
  expect(coverage).toContain('current_mutable_agenda_location_not_historical_proof')
  expect(mapping).toContain('source_recorded_at')
  expect(mapping).toContain('supersedes_attribution_id')
  expect(mapping).toContain('Exact FK types and keys must be confirmed against the live staging schema')
  expect(mapping).toContain('The missing live PostgreSQL preflight is a hard gate')
  expect(mapping).toContain('No database change is authorized')
})


it('separates campaign attribution writes from GIS registry and feature-read grants', async () => {
  const contract = await readSource('docs/GIS_HISTORICAL_ATTRIBUTION_AUTHORIZATION_CONTRACT.md')
  const readDesign = await readSource('docs/GIS_REGISTERED_DATASET_READ_DESIGN.md')
  const lifecycle = await readSource('docs/GIS_MIGRATION_A_LIFECYCLE_DESIGN.md')
  expect(contract).toContain('Campaign operation')
  expect(contract).toContain('Registry governance')
  expect(contract).toContain('Official GIS feature access')
  expect(contract).toContain('must not use the registry owner/assistant actor guard for campaign assertions')
  expect(readDesign).toContain('exact active selected mandate')
  expect(readDesign).toContain('At least one grant event exists for the exact workspace + target mandate + dataset + version')
  expect(lifecycle).toContain('unscoped owner/assistant')
  expect(contract).toContain('A GIS grantee with no campaign authority cannot create or correct campaign attribution')
})


it('guards GIS attribution idempotency and concurrency acceptance requirements', async () => {
  const contract = await readSource('docs/GIS_HISTORICAL_ATTRIBUTION_IDEMPOTENCY_CONCURRENCY.md')
  const register = await readSource('apps/api/src/campaign/postgres-campaign-register.ts')
  const sourceLinks = await readSource('apps/api/src/campaign/postgres-campaign-source-links.ts')
  const binding = await readSource('apps/api/src/campaign/postgres-campaign-catalog-binding.ts')
  expect(register).toContain('staging_change_campaign_plan')
  expect(sourceLinks).toContain('staging_attach_campaign_source')
  expect(binding).toContain('staging_confirm_campaign_entry_catalog')
  expect(contract).toContain('same canonical payload hash returns the original outcome')
  expect(contract).toContain('same workspace + request UUID with different command type or payload hash returns a deterministic conflict')
  expect(contract).toContain('Concurrent corrections against the same expected prior assertion')
  expect(contract).toContain('Required two-session PostgreSQL tests')
  expect(contract).toContain('live read-only preflight is still outstanding')
})

it('keeps registry metadata RLS separate from dataset feature grants', async () => {
  const schema = await readSource('database/postgres/proposals/gis_migration_a_registry_v2.sql')
  const policies = [
    ['gis_dataset_read','gis_datasets'],
    ['gis_dataset_version_read','gis_dataset_versions'],
    ['gis_dataset_decision_read','gis_dataset_decisions'],
    ['gis_scope_event_read','gis_mandate_dataset_scope_events'],
  ] as const
  for (const [policy, table] of policies) {
    const pattern = new RegExp(`CREATE POLICY ${policy} ON ${table}[\\s\\S]*?USING \\(EXISTS \\([\\s\\S]*?a\\.workspace_id=${table}\\.workspace_id[\\s\\S]*?a\\.role IN \\('owner','assistant'\\)[\\s\\S]*?a\\.event_id IS NULL AND a\\.division_id IS NULL[\\s\\S]*?\\)\\);`)
    expect(schema).toMatch(pattern)
  }
  expect(schema).toContain('GRANT SELECT ON gis_datasets, gis_dataset_versions, gis_dataset_decisions,')
  expect(schema).toContain('FROM PUBLIC, ayn_staging_iam_agenda;')
  // Registry metadata reads must never be treated as authorization to serve features.
  expect(schema).not.toContain('CREATE POLICY gis_feature_read')
  expect(schema).not.toContain('GRANT SELECT ON gis_dataset_features')
})


it('requires exact mandate-bound authorization and a separate PostgreSQL read-boundary gate', async () => {
  const design = await readSource('docs/GIS_REGISTERED_DATASET_READ_DESIGN.md')
  const schema = await readGisV3Part('schema')
  expect(design).toContain('dedicated NOLOGIN/NOBYPASSRLS read-definer')
  expect(design).toContain('exact active selected mandate')
  expect(design).toContain('Two workspaces share the same dataset/version UUID')
  expect(design).toContain('No registered GIS feature-read route exists')
  expect(design).toContain('Grant and revoke race against read')
  // V3 governance metadata is owner-only; delegated assistant grants do not imply registry enumeration.
  expect(schema).toContain('Direct registry metadata is governance-only')
  expect(schema).toContain("a.role='owner' AND a.event_id IS NULL AND a.division_id IS NULL")
  expect(schema).not.toMatch(/CREATE POLICY gis_scope_event_read[\\s\\S]*?USING \\(true\\)/)
})


it('restricts GIS Registry V3 metadata enumeration to workspace owners', async () => {
  const schema = await readGisV3Part('schema')
  const policyTables = [
    ['gis_dataset_read','gis_datasets'],
    ['gis_dataset_version_read','gis_dataset_versions'],
    ['gis_dataset_evidence_read','gis_dataset_version_evidence'],
    ['gis_dataset_decision_read','gis_dataset_decisions'],
    ['gis_scope_event_read','gis_mandate_dataset_scope_events'],
  ] as const
  for (const [policy, table] of policyTables) {
    const start = schema.indexOf(`CREATE POLICY ${policy} ON ${table}`)
    expect(start, `missing policy ${policy}`).toBeGreaterThanOrEqual(0)
    const next = schema.indexOf('CREATE POLICY ', start + 1)
    const body = schema.slice(start, next < 0 ? schema.length : next)
    expect(body).toContain("a.role='owner'")
    expect(body).not.toContain("'assistant'")
  }
  expect(schema).toContain('Direct registry metadata is governance-only')
})


it('requires the exact selected-mandate PostgreSQL GIS read authorization prototype', async () => {
  const readSql = await readGisV3Part('read_authorization')
  const roleSql = await readSource('tests/postgres/gis-registry-v3-definer-role.sql')
  const testSql = await readSource('tests/postgres/gis-registry-v3-read-authorization.sql')
  expect(readSql).toContain('CREATE FUNCTION gis_can_read_dataset_version')
  expect(readSql).toContain('FOR SHARE')
  expect(readSql).toContain('approved_for_uat')
  expect(readSql).toContain("r.action='revoked'")
  expect(readSql).toContain("archived.action='archived'")
  expect(roleSql).toContain("rolname='ayn_gis_target_lookup_definer'")
  expect(roleSql).toContain("'ayn_office.gis_lookup_exact_target_chain(text,text)'")
  expect(roleSql).toContain('Application role must not execute exact-target chain helper')
  expect(readSql).toContain('ayn_gis_read_definer')
  expect(readSql).toContain('CREATE ROLE ayn_gis_read_definer')
  expect(testSql).toContain('Different selected mandate must be denied')
  expect(testSql).toContain('forged-workspace')
})
