# GIS Jakarta — staging audit addendum

Audit date: 2026-12-25
Scope: read-only comparison of integration branch, staging composition, and the linked AYN Supabase project.
This document does not authorize migrations, feature-flag changes, data imports, or deployment.

## Executive finding

GIS is not yet ready for staging UAT. The current database foundation supports three synthetic catalog locations and the retained observation/binding tables, but it does not contain the synthetic boundary/replay schema referenced by the local GIS fixture runtime. The existing boundary registry is a disposable synthetic rehearsal, not an operational administrative-boundary registry.

Do not enable the local GIS fixture runtime against the linked Supabase project. Its SQL references `ayn_gis_fixture`, which is absent from the inspected project.

## Evidence from repository

### Existing migrations

- `0040_gis_catalog_activity_counts.sql` defines `ayn_office.gis_catalog_activity_counts`. It returns counts for exactly three hard-coded synthetic location IDs: `arena-utara`, `balai-utara`, and `taman-selatan`.
- `0046_gis_catalog_observations.sql` defines an append-only observation table whose cells are derived in a trigger from the function above. It explicitly does not represent source revisions, point history, or an official boundary.
- `0047_campaign_entry_catalog_bindings.sql` defines a binding to an exact existing synthetic catalog ID and PORA event. It does not validate a real administrative region or Dapil.

### Runtime composition

- `catalogGisRoutes` returns `locationCatalog: synthetic` and is guarded by development profile plus the V3.3 release flag.
- `catalogObservationRoutes` is guarded by development profile plus `ENABLE_POSTGRES_STAGING_GIS_OBSERVATIONS`.
- `campaignCatalogBindingRoutes` is guarded by development profile plus `ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING`.
- `versionedGisFixtureRoutes` is mounted only when `localFeatures.gisFixtureReads===true`; the local wrapper further restricts requests to loopback hosts and GET-only routes.
- `fixtureBoundaryRegistry`, `fixtureLocationLedger`, `fixtureAreaAggregateReleases`, and replay snapshot code write/read under `ayn_gis_fixture`. They are explicitly synthetic and use `fixture-*` identities.
- `geographic-boundary-provenance.ts` accepts only `origin: synthetic_fixture` and `usage: fixture_only`; it cannot certify an official import.

## Evidence from linked Supabase project

Read-only introspection of project `nscbitmsewmixfcojaka`, schema `ayn_office`:

- Schemas `ayn_office` and roles such as `ayn_staging_iam_agenda` exist.
- Schema `ayn_gis_fixture` does not exist.
- GIS-related tables found: `gis_catalog_observations`, `campaign_entry_catalog_bindings`, and campaign register tables.
- `gis_catalog_observations` columns match migration 0046.
- `campaign_entry_catalog_bindings` columns match migration 0047.
- GIS functions found: `gis_catalog_activity_counts` and `derive_gis_catalog_observation`.
- Migration ledger includes migrations 0040, 0046, and 0047.
- Earlier data count check: 0 GIS observations, 0 campaign catalog bindings, 2 PORA events, and 6 Agenda entries.

Important boundary: the connector inspected the linked Supabase project. This audit does not independently prove that the Cloudflare Worker Hyperdrive binding points to this exact project. Confirm the Worker-to-database binding before any runtime enablement.

## What this means for G01–G09

| Criterion | Verified implementation state | Staging consequence |
| --- | --- | --- |
| G01 | Synthetic registry only; no operational BIG/KPU registry or mandate-to-Dapil catalog | Block staging UAT pending schema, API, and UI |
| G02 | Synthetic proposal/review/publish/archive rehearsal only | Cannot represent official approval |
| G03 | Synthetic provenance/checksum validation | Useful offline, not official source custody |
| G04 | Synthetic boundary comparison | Local rehearsal only |
| G05 | Synthetic activity replay and receipt code | Backing schema absent in linked project |
| G06 | Synthetic append-only location ledger | Backing schema absent in linked project |
| G07 | PORA/Agenda counts use three synthetic location IDs; campaign binding table exists but is empty | Integration foundation only |
| G08 | Synthetic screened aggregates with threshold 10 | No approved real-data disclosure policy or source release |
| G09 | Local review-only package preflight; always returns non-importable/non-publishable | Official import/activation remains blocked |

## Correct next implementation sequence

1. Confirm the Cloudflare Hyperdrive target for the staging Worker without exposing connection secrets.
2. Specify the operational GIS data model in a separate migration proposal:
   - dataset registry with kind `administrative_boundary` or `electoral_district_boundary`;
   - source publisher, source URL, release/version, validity period, scope, CRS, license/attribution, checksum, feature count, and reviewer evidence;
   - append-only review decisions;
   - area identities and stable parent/child relationships;
   - explicit BIG administrative region code and KPU election year/level/Dapil identity;
   - workspace/mandate access scope.
3. Add default-deny API endpoints for draft, review, archive, and read. Do not provide official activation until G09 is approved.
4. Add Jakarta operator UI and source/version filters without changing Office navigation or the blueprint.
5. Add deterministic synthetic UAT fixtures in an isolated staging-only schema, clearly labelled synthetic; do not reuse the absent local-only schema as if it were already deployed.
6. Wire replay and aggregate read surfaces to the staging UAT data only after schema and API tests pass.
7. Validate two identities and direct API denial before enabling any flag.

## Explicit exclusions and safety

- Quick Count remains out of scope.
- No individual DPT records or personal voter data.
- No fabricated Jakarta polygons, Dapil, TPS, election totals, or demographics.
- BIG administrative boundaries and KPU Dapil boundaries remain separate datasets.
- No official import, publish, activation, migration application, feature-flag enablement, or Worker deployment in this audit.
