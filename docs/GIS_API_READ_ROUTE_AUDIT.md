# GIS API Read-Route Audit

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: source inspection only; no runtime, database, deployment, or feature-flag changes.

## Purpose

Inventory the existing GIS-related read routes before introducing registry-backed Jakarta layers. This audit distinguishes synthetic rehearsal data and legacy catalog aggregates from future approved dataset consumption. A successful owner/assistant check is not, by itself, a grant to consume a registered dataset.

## Route inventory

| Route module | Current data | Access and release boundary | Classification |
|---|---|---|---|
| `apps/api/src/gis/catalog-gis-routes.ts` | Counts from `gis_catalog_activity_counts`, using the existing synthetic location catalog | Development profile only; release callback defaults to false; request is bound with `scopePostgres`; database function checks workspace/mandate context and owner/assistant role | Legacy synthetic aggregate; not a registered boundary/layer endpoint |
| `apps/api/src/gis/catalog-observation-routes.ts` + `postgres-catalog-observations.ts` | Captured snapshots of current catalog activity counts | Development profile only; enable callback defaults to false and staging mount additionally requires V3.3 + observations flag; owner/assistant workspace mandate; same-origin POST; bounded JSON; no-store responses | Synthetic observation history; not a registered dataset endpoint |
| `apps/api/src/gis/versioned-gis-fixture-routes.ts` | Persisted boundary/replay fixture records | Development profile only; mounted only when local `gisFixtureReads` is true; loopback-only runtime wrapper; verifies session, identity, selected active owner/assistant mandate and workspace | Synthetic boundary/replay rehearsal; explicitly `synthetic: true`, `official: false` |
| `apps/api/src/gis/fixture-boundary-registry.ts` | Synthetic boundary envelopes and lifecycle events | Verifies the bound actor/session and owner/assistant workspace mandate; workspace-scoped fixture IDs | Fixture registry only; publication does not make geometry official |
| `apps/api/src/gis/fixture-area-aggregate-release.ts` | Synthetic screened area aggregates | Fixture IDs only; boundary checksum/version must match fixture registry; owner-only append, owner/assistant read; minimum-count suppression in fixture output | Fixture-only aggregate; not an approved disclosure policy for real data |

## Findings

1. **No registry-backed production or staging layer read route was found in the inspected GIS route modules.** The three existing read families are synthetic catalog aggregates, synthetic observation snapshots, and synthetic fixture reads. They must not be described as real Jakarta administrative geometry or official GIS layer delivery.
2. **Existing owner/assistant authorization is not equivalent to dataset scope authorization.** The current catalog and fixture routes do not consume the new GIS registry scope-event model. Their existing role/workspace checks must not be copied as the authorization rule for future registered dataset reads.
3. **The GIS registry proposals are not mounted by these routes.** The registry SQL remains proposal-only. No route currently resolves an active grant from `gis_mandate_dataset_scope_events` before returning registered dataset content.
4. **The current scope proposal only supports `all_features`.** It does not establish district-specific or feature-allowlist access. A future API must not claim region-level restrictions until a validated feature inventory and matching authorization design exist.
5. **The catalog aggregate function is a legacy synthetic-location calculation.** Its location catalog and current-row coverage semantics are not a substitute for validated BIG/Jakarta Satu geometries or a spatial join.
6. **Fixture aggregate suppression is not a production privacy policy.** The fixture threshold and fixture-only payload constraints do not approve real population/electorate disclosure, differencing protection, or campaign analytics.

## Required contract for any future registered layer/analytics read route

Before a route can serve registered dataset content, it must:

- authenticate the session and resolve the active actor/mandate from trusted server-side context;
- validate workspace and selected mandate against the requested dataset/version;
- resolve the currently approved-for-UAT version and its provenance;
- verify an active, non-revoked grant for that exact workspace, mandate, dataset, and version (or a separately approved inheritance/versioning rule);
- fail closed when the grant is absent, revoked, expired, mismatched, or the version is not approved;
- keep registry metadata visibility separate from feature/geometry consumption authorization;
- avoid interpreting `all_features` as a district-specific permission;
- return provenance and synthetic/official status explicitly, with no fabricated geometry;
- have positive and negative tests for cross-workspace, wrong mandate, revoked grant, unapproved version, archived dataset, and unauthorized role.

## Next verification

- Add source regression checks that preserve the current route boundaries and prevent synthetic fixture routes from being represented as official.
- When a registry-backed read route is designed, add tests for active dataset-scope enforcement at the query boundary, not merely at the route/UI boundary.
- PostgreSQL 17.12 tests using the exact runtime role are still required for effective RLS/ACL and concurrency behavior. PGlite/source tests do not replace them.

## Change boundary

This document records a static source audit only. No migration, DDL, database write, import, feature flag, staging/production mutation, merge, or deployment was performed. Quick Count remains excluded; no voter-level personal data or fabricated official geometry is authorized.
