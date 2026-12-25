# GIS Jakarta — Verified Staging and Branch Audit

Audit date: 2026-12-25
Branch: `feat/gis-01-jakarta-foundation`
PR: #63 (draft; not merged)
Scope: operator-provided staging SQL results and read-only repository inspection.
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
- Campaign confirmation is mediated by `staging_confirm_campaign_entry_catalog(text,uuid,uuid,uuid,text,bigint,text,boolean)`.

### Campaign confirmation function ACL

The operator's `aclexplode(COALESCE(proacl, acldefault(...)))` result was:

```text
{postgres=X/postgres,ayn_staging_iam_agenda=X/postgres}
```

Only `postgres` and `ayn_staging_iam_agenda` have EXECUTE. No PUBLIC, `anon`, or `authenticated` EXECUTE grant was present. The application role has no grant option.

The confirmation function is SECURITY DEFINER, owned by `postgres`, and has a fixed search_path. Its body includes actor/source validation, locking, version checks, and idempotent binding behavior. This is a focused ACL/function review, not a full database security certification.

## 2. Correct Worker entrypoint distinction

There are two different API entrypoints in this repository; they must not be conflated.

### Standard API entrypoint

`apps/api/src/index.ts` does not mount the PostgreSQL GIS route modules. This is the standard Worker entrypoint and is not, by itself, evidence about the dedicated PostgreSQL staging deployment.

### Dedicated PostgreSQL staging entrypoint

The staging configuration in `apps/postgres-staging/worker-config.ts` imports `apps/api/src/postgres-staging.ts` as its Worker entrypoint. The dedicated staging runtime:

- Requires the separate `AYN_HYPERDRIVE` binding and Cloudflare Access identity.
- Opens one Hyperdrive PostgreSQL client for each request and closes it in `finally`.
- Mounts `catalogGisRoutes` only in the development profile, with `ENABLE_POSTGRES_STAGING_V33 === 'true'`.
- Mounts `catalogObservationRoutes` only in the development profile, with V3.3 and `ENABLE_POSTGRES_STAGING_GIS_OBSERVATIONS === 'true'`.
- Mounts `campaignCatalogBindingRoutes` only in the development profile, with V3.3 and `ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING === 'true'`.
- The staging config refuses GIS observation or Campaign location-binding flags unless the explicit V3.3 staging profile is also selected.

Therefore, the GIS routes are wired into the dedicated staging application code. This does not establish which source commit or flag values are currently deployed to the live staging Worker; that still requires an operator/runtime deployment check.

## 3. GIS readiness interpretation

| Blueprint area | Evidence-based status |
|---|---|
| G01 administrative boundary registry and approved Jakarta geometry | Not ready; registry proposal only, no geometry in staging |
| G02 layer catalog and filters | Partial; existing PORA/Agenda map and synthetic catalog only |
| G03 Agenda/PORA location integration | Partial; current rows are aggregated, but locations are not validated Jakarta area IDs |
| G04 Campaign Register location integration | Route and database function foundation exist; no current Campaign Register data |
| G05 activity coverage | Synthetic catalog aggregation only |
| G06 boundary version comparison | Fixture-only synthetic implementation |
| G07 screened aggregates | Fixture-only; no operational Jakarta geometry/data |
| G08 replay history | Fixture-only |
| G09 access and provenance | Partial; current RLS/function ACL evidence exists, but dataset registry/lifecycle is not implemented |

These labels are technical implementation readiness, not a replacement for the repository's formal 85-criterion acceptance score.

## 4. Migration A proposal review findings

The current proposal is `database/postgres/proposals/gis_migration_a_registry.sql`, not a numbered migration. It creates metadata registry/version/decision/mandate-scope tables and read-only RLS policies; it deliberately does not store geometry or install PostGIS.

It remains **not ready to apply**. Review must resolve:
- Workspace consistency of every mandate reference. The proposal currently uses several single-column mandate foreign keys; these do not alone prove that the referenced mandate belongs to the row's workspace.
- Whether the existing IAM schema supports composite workspace/mandate keys or needs validated trigger/function checks.
- Whether `actor_subject` and `actor_mandate_id` are guaranteed to identify the same actor.
- Append-only enforcement for dataset versions and decisions.
- Atomic submit/review/archive commands and legal transition matrix.
- Scope grant/revoke lifecycle and protection against cross-workspace or unauthorized mandate scope changes.
- Exact privileges and RLS behavior under the actual Hyperdrive runtime role.

Do not solve these issues by changing the existing IAM model or by assuming unverified unique constraints.

## 5. Next implementation sequence

1. Keep the existing dedicated staging entrypoint and its default-off gates; do not duplicate route mounting in the standard entrypoint.
2. Add/complete route tests against the dedicated PostgreSQL staging app, including default-off, wrong workspace/mandate, restricted event/division mandate, missing schema, and error-path closure.
3. Revise Migration A against the exact staging IAM key/role definitions and the operator-provided SQL evidence.
4. Only after Product Owner approval, apply a reviewed migration to staging.
5. Keep geometry import blocked until an exact Jakarta boundary artifact passes source, license, CRS, topology, checksum, and feature-code validation.
6. Implement the operational G01–G09 data path; do not promote fixture outputs as operational data.

## 6. Non-negotiable guardrails

- No Quick Count.
- No voter-level personal data.
- No invented or synthetic geometry presented as official Jakarta boundaries.
- No migration, extension installation, feature-flag enablement, Worker binding change, staging deployment, or production change is authorized by this audit.
- Keep MapLibre GL JS and the existing `PoraMap`; do not replace the renderer with Leaflet.
