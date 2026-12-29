# GIS AYN — Jakarta Staging Implementation

Status: implementation groundwork; no runtime release, migration, or deployment.
Target branch: `feat/gis-01-jakarta-foundation`
Base: `integration/ayn-office-independent-20261220`

## Objective

Make the GIS capabilities already defined by G01–G09 available for controlled Jakarta staging UAT without changing the AYN blueprint. Quick Count was out of scope here; per PO decision 29 Dec 2026 it is now governed by `GIS_QUICK_COUNT_SCOPE_AMENDMENT_2026-12-29.md` (gated QC-0..QC-5, synthetic data only in staging).

## Verified starting point

- `GisPanel` currently renders PORA and Agenda map layers using the synthetic PORA location catalog.
- The current catalog activity endpoint reports `locationCatalog: synthetic` and is gated by the V3.3 release flag.
- `catalogGisRoutes` is mounted in the development staging composition, but it is a synthetic-location activity summary, not an administrative-boundary registry.
- `fixtureBoundaryRegistry` supports proposal, review/publish/archive transitions, and inspection. Its source comment identifies it as a disposable contract rehearsal.
- `versionedGisFixtureRoutes` exposes read-only fixture replay/aggregate endpoints. Its runtime is development-only; the loopback option is used by the local feature mount.
- The GIS UI gates the synthetic replay, aggregate, and history panels to fixture IDs on localhost. These panels are therefore not staging UAT surfaces.
- The GIS observation and campaign location-binding routes are independently feature-gated.
- Current staging data check: 2 PORA events, 6 Agenda entries, 0 GIS catalog observations, and 0 campaign catalog bindings.
- The official-boundary preflight is deliberately review-only. It must remain default-deny; it does not grant permission to import, publish, or activate a dataset.

## Release principles

1. Keep the existing AYN blueprint and G01–G09 acceptance meanings unchanged.
2. Separate administrative boundaries (BIG) from electoral districts/Dapil (KPU); never substitute one geography for the other.
3. Keep synthetic fixtures visibly synthetic and isolated from official data.
4. Do not ingest or expose individual DPT data. Any elector/population layer must be aggregated and separately screened.
5. Every data release must carry publisher, dataset/version, effective period, source URL, attribution/license evidence, CRS, checksum, scope, and reviewer decision.
6. No automatic official activation. Official data remains unavailable until G09 evidence and human approval are complete.
7. Enforce workspace, mandate, role, and per-Dapil scope on the server. Hiding UI controls is not authorization.
8. Do not apply database migrations, activate release flags, or deploy a Worker as part of this groundwork.

## GIS-01 — Geographic foundation

### Work items

- Define distinct dataset identities for administrative boundaries and electoral districts.
- Define Jakarta coverage and stable administrative area codes using authoritative source identifiers.
- Extend the existing registry model only after reconciling its schema and migrations against the actual staging database.
- Add explicit per-mandate Dapil selection and server-side scope checks; reject cross-workspace and cross-mandate requests.
- Add staging-safe registry API operations for draft, review, archive, and read. Keep any simulated publish state clearly non-official.
- Add an operator-facing registry surface to GIS without changing the wider Office navigation or team blueprint.
- Preserve historical versions and append-only decisions; never rewrite location facts when boundaries change.

### Acceptance tests

- Owner/assistant with valid mandate can create a draft, inspect it, and archive it.
- Unauthorized roles, event/division-scoped mandates, cross-workspace IDs, and cross-mandate selections are rejected server-side.
- A mandate can select only its permitted Dapil set; multi-Dapil selection is deterministic and auditable.
- BIG administrative datasets and KPU Dapil datasets cannot be interchanged.
- Draft/review/archive transitions preserve prior versions and decision history.
- Synthetic data is visibly marked; no response reports a fixture as official.
- No endpoint can import or activate official boundaries before G09 is approved.

## GIS-02 — Operational layers

- Integrate PORA and Agenda with stable location identities.
- Integrate Campaign Register location bindings only after its release gate, schema state, and mandate tests are verified.
- Add only the GIS layers already named by G07: campaign activity, DPT/TPS and demographic aggregates, and historical electoral results, each with period, unit, source, coverage, and access policy.
- Keep private Agenda entries excluded from any public or wider-scope map.

## GIS-03 — Replay and screened analytics

- Make replay/history and screened aggregate workflows available in staging through an explicitly enabled, authenticated UAT profile—not through localhost checks.
- Keep fixture endpoints separate from official-data endpoints.
- Pin every replay to source cutoff, boundary dataset/version, period, method, and receipt hash.
- Apply an approved disclosure policy before any real aggregate release; the fixture threshold is not an approved production policy.

## GIS-04 — Security, regression, and UAT

- Test owner, assistant, and restricted mandates with at least two identities.
- Test workspace/mandate isolation, private Agenda exclusion, and direct API denial.
- Test empty, incomplete, invalid, expired, and mismatched source releases.
- Verify provenance and totals against source artifacts.
- Run existing Office regression tests and document the exact staging build under test.

## GIS-05 — Official data gate (G09)

Required before official boundary activation: original publisher artifact, source URL and release date, legal usage/license evidence, attribution, exact scope and effective period, normalized artifact checksum, topology review, code/feature reconciliation, disclosure policy, and signed UAT approval.

Until all evidence is complete, status remains review-required and all import/publish/activate operations remain unavailable.

## Immediate next engineering step

Reconcile the existing `ayn_gis_fixture` schema/migrations and registry test suite with the actual staging database and current Worker bindings. Then implement G01 routes and mandate-to-Dapil authorization behind a new default-off staging feature flag. Do not reuse the localhost-only fixture route as a staging API and do not loosen the official-boundary gate.
