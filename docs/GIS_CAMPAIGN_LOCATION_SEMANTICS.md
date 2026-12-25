# GIS and Campaign Location Semantics

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: static source audit and contract clarification; no database, feature flag, deployment, or production changes.

## Purpose

Prevent current campaign-location reporting from being mistaken for validated Jakarta administrative geography, historical field activity, verified visits, or electoral intelligence.

## Current implementation found

### 1. Legacy GIS catalog activity

`apps/api/src/gis/catalog-gis-routes.ts` reads `ayn_office.gis_catalog_activity_counts` and returns three catalog cells. Its response contract explicitly uses:

- `locationCatalog: synthetic`
- `coverage: current_rows_with_catalog_location`
- `metric: catalog_activity_starts`

It is mounted only in the development profile and behind the V3.3 release gate. It does not return a GeoJSON FeatureCollection or geometry.

### 2. Campaign area coverage

`apps/api/src/campaign/postgres-campaign-area-coverage.ts` calculates campaign-register evidence through explicit links to current office Agenda rows. It filters Agenda locations to the synthetic IDs `arena-utara`, `balai-utara`, and `taman-selatan`, then maps those IDs through `poraLocations` into the two coarse labels `north` and `south`.

The response contract explicitly identifies:

- `source: explicit_current_office_agenda_catalog`
- `locationCatalog: synthetic`
- `metric: current_linked_campaign_activity`
- `basis: completed_entries_by_planned_start`

It also carries limitations stating that current mutable Agenda location is not historical proof, tasks/PORA are not inferred, and the metric is not verified visits or electoral metrics.

The optional register evidence explicitly returns `verifiedVisits.entries: null` with basis `no_independent_visit_evidence`. Therefore the endpoint must not be described as a verified canvassing/visit count.

### 3. Campaign catalog binding

`apps/api/src/campaign/postgres-campaign-catalog-binding.ts` confirms a campaign entry's link to a PORA event's current synthetic catalog location. The contract says `confirmed_catalog_binding_not_visit_evidence`. A binding is evidence of a recorded catalog decision, not proof that a person visited the place or that the place is inside an official administrative polygon.

### 4. Route exposure

`campaignRuntimeAreaCoverageRoutes` is mounted in the development profile and is default-off through its release callback; the Worker passes the V3.3 gate. `campaignCatalogBindingRoutes` is also development-only and additionally requires its dedicated `ENABLE_POSTGRES_STAGING_CAMPAIGN_LOCATION_BINDING` flag. These are current-catalog workflows, not registry-backed official boundary reads.

## Semantic separation required

| Concept | Current evidence | Permitted interpretation |
|---|---|---|
| Synthetic catalog ID | Current catalog row | Internal fixture/catalog location |
| Campaign catalog binding | Recorded link to PORA event | Confirmed catalog association |
| Campaign area coverage | Current linked Agenda catalog entries | Current linked campaign activity |
| North/south | `poraLocations` coarse grouping | Synthetic reporting buckets only |
| Official kelurahan/kecamatan | Validated official code + approved boundary version | Not yet available in this GIS implementation |
| Verified visit | Independent visit evidence with its own reviewed policy | Not currently implemented |
| Electoral metric / Quick Count | Excluded | Not authorized |

## Required future join contract

Before joining campaign or canvassing records to an official administrative layer:

1. Resolve the source location to a validated administrative code, not a display name or synthetic catalog ID.
2. Preserve code systems separately (BPS, Kemendagri/PUM, internal IDs); use a documented, versioned crosswalk when required.
3. Bind the join to an approved dataset version and its source edition, checksum, CRS, license, and effective/legal basis.
4. Record whether the relationship is point-in-polygon, manually assigned, or inherited from an administrative reference. Do not silently mix methods.
5. Treat boundary changes as versioned facts; do not rewrite historical records to the newest polygon without an explicit temporal rule.
6. Enforce dataset-scope grants at the database read boundary before returning features or derived spatial results.
7. Keep visit verification separate from location association. A location link, scheduled task, completed register entry, or PORA event is not a verified visit.
8. Do not expose voter-level personal data, Quick Count, or sensitive individual canvassing trails.

## Acceptance tests to retain

- Current synthetic catalog output remains labeled synthetic.
- Campaign area coverage retains synthetic provenance and its limitations.
- Campaign catalog binding remains explicitly not visit evidence.
- North/south catalog buckets are never presented as official DKI administrative regions.
- No registered official geometry route is exposed before feature storage and exact-grant authorization exist.
- Historical reports identify the boundary/data version used.

## Change boundary

This document is a static audit and semantic contract only. No code path, SQL object, migration, database record, feature flag, storage bucket, staging deployment, or production setting was changed. Existing MapLibre/PoraMap architecture is retained.
