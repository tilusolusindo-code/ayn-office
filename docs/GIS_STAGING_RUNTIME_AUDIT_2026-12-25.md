# GIS Jakarta — Verified Staging and Branch Audit

Audit date: 2026-12-25
Branch: `feat/gis-01-jakarta-foundation`
PR: #63 (draft; not merged)
Scope: evidence gathered from the staging SQL Editor and read-only GitHub inspection.
Status: documentation only. No database, feature flag, Worker binding, or deployment changes.

## 1. Staging database facts

The operator-confirmed SQL Editor results for schema `ayn_office` establish:

- PostgreSQL 17.12.
- Neither `postgis` nor `postgis_topology` is installed.
- No geometry/geography, coordinate, polygon, or boundary columns were found in the examined GIS, Agenda, PORA, and Campaign Register tables.
- `gis_catalog_observations` exists with RLS enabled and one BEFORE INSERT derivation trigger; it currently has zero rows.
- `gis_catalog_activity_counts(...)` aggregates current Agenda/PORA rows against three synthetic catalog IDs: `arena-utara`, `balai-utara`, and `taman-selatan`.
- Existing Agenda/PORA location fields are text and/or synthetic catalog IDs, not validated Jakarta administrative-area identifiers.
- Campaign Register and its related plan/source/binding tables currently have zero rows.
- The six Campaign Register/binding tables examined have RLS enabled. The observed policies are SELECT policies; no direct write policies were returned.
- The Campaign–GIS confirmation path is mediated by `staging_confirm_campaign_entry_catalog(text,uuid,uuid,uuid,text,bigint,text,boolean)`.

### Campaign confirmation function ACL

The operator's `aclexplode(COALESCE(proacl, acldefault(...)))` result was:

```text
{postgres=X/postgres,ayn_staging_iam_agenda=X/postgres}
```

Only `postgres` and `ayn_staging_iam_agenda` have EXECUTE. No PUBLIC, `anon`, or `authenticated` EXECUTE grant was present. The application role has no grant option.

The confirmation function is SECURITY DEFINER, owned by `postgres`, and has a fixed search_path. The function body includes actor/source validation, locking, version checks, and idempotent binding behavior. This is a focused ACL/function review, not a full database security certification.

## 2. Branch/runtime code facts

Read-only inspection of `apps/api/src/index.ts` on this branch confirms:

- `createApp()` currently mounts the existing Agenda, PORA, Access, and other routes.
- It does not import or mount `catalogGisRoutes`, `catalogObservationRoutes`, or `campaignCatalogBindingRoutes`.
- The GIS route modules exist, but their implementations are not reachable through this entrypoint as currently written.
- The route modules are default-deny / opt-in and expect a PostgreSQL database factory.
- `WorkerBindings` in `apps/api/src/env.ts` does not currently declare the Hyperdrive bindings used by the deployed Worker.
- `apps/api/src/postgres/client.ts` already provides `openHyperdrivePostgres(binding)`, but no GIS entrypoint wiring currently supplies it.
- The frontend GIS panel currently uses the existing PORA/Agenda map and existing synthetic catalog summary. Fixture-only boundary replay, screened aggregates, and replay history remain guarded to local fixture mode.

The repository branch does not by itself prove which commit is deployed to the staging Worker. Runtime deployment commit must be matched separately before claiming these routes are absent from the deployed environment.

## 3. GIS readiness interpretation

| Blueprint area | Evidence-based status |
|---|---|
| G01 administrative boundary registry and approved Jakarta geometry | Not ready; registry is proposal-only and no geometry is present |
| G02 layer catalog and filters | Partial; existing PORA/Agenda map and synthetic catalog only |
| G03 Agenda/PORA location integration | Partial operational integration; locations are not validated Jakarta area IDs |
| G04 Campaign Register location integration | Partial foundation; binding function exists but no current Campaign Register data |
| G05 activity coverage | Synthetic catalog aggregation only |
| G06 boundary version comparison | Fixture-only synthetic implementation |
| G07 screened aggregates | Fixture-only; no operational Jakarta geometry/data |
| G08 replay history | Fixture-only |
| G09 access and provenance | Partial; current narrow function ACL and existing RLS evidence, but operational dataset registry/lifecycle not implemented |

These labels are technical implementation readiness, not a replacement for the repository's formal 85-criterion acceptance score.

## 4. Next implementation sequence

1. Reconcile the Worker entrypoint with the existing Hyperdrive client and typed bindings; keep every GIS route default-deny until a separately reviewed staging release gate is satisfied.
2. Add route-level tests for unauthenticated access, wrong workspace/mandate, restricted event/division mandates, default-off behavior, and missing migration/schema.
3. Complete Migration A review against the actual `workspaces`, `mandates`, `identities`, and `staging_actor()` definitions. The current proposal still requires workspace-consistent composite keys, append-only decision enforcement, atomic lifecycle commands, and verified mandate scope semantics.
4. Only after explicit Product Owner approval, apply the reviewed registry migration to staging.
5. Keep geometry storage/import blocked until a specific Jakarta boundary artifact has passed source, license, CRS, topology, checksum, and feature-code validation.
6. Implement and test the operational G01–G09 data path; do not promote fixture outputs as operational data.

## 5. Non-negotiable guardrails

- No Quick Count.
- No voter-level personal data.
- No invented or synthetic geometry presented as official Jakarta boundaries.
- No migration, extension installation, feature-flag enablement, Worker binding change, staging deployment, or production change is authorized by this audit.
- Keep MapLibre GL JS and the existing `PoraMap`; do not replace the renderer with Leaflet.
