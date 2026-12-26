# GIS Geometry and Feature Storage — Design Draft

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: design only. No migration, extension, object storage, import, route, or deployment was created.

## 1. Decision

Keep three concerns separate:
- **Registry**: immutable dataset/version metadata, evidence, lifecycle decisions, and mandate grants.
- **Source archive**: exact publisher-supplied bytes, retained unchanged and identified by SHA-256.
- **Normalized feature store**: validated geometry and attributes, linked to the exact `workspace_id + dataset_id + version_id`.

A registry version is not queryable until a complete normalized feature set exists and its validation evidence has been reviewed. Never update a published feature set in place; corrections create a new version.

## 2. Dataset families

### Administrative boundaries
- Intended authority: BIG. Jakarta Satu may be a discovery/reference portal, but the actual publisher, custodian, endpoint, edition, and license must be recorded independently.
- Registry kind: `administrative_boundary`; jurisdiction: `ID-JK`.
- Preserve the published hierarchy and codes for the exact edition. A name match is not a stable join key.

### Electoral boundaries
- Intended authority: KPU for the applicable election and level.
- Registry kind: `electoral_district_boundary`.
- DPR RI, DPRD Provinsi, and DPRD Kabupaten/Kota are distinct datasets. Each version records election year, electoral level, legal decision, publication date, and validity context.
- 2024 Dapil is historical; do not label it current or derive future Dapil from administrative polygons.

Do not merge BIG and KPU boundary products or infer that visually similar borders are interchangeable.

## 3. Logical model (conceptual, not executable DDL)

| Entity | Purpose | Key facts |
|---|---|---|
| Source artifact | Exact original package | immutable object + source SHA-256 |
| Normalization run | Reproducible conversion | tool/version/config digest + run ID |
| Feature set | Complete output for one registry version | workspace/dataset/version + normalized digest |
| Feature | One geographic unit | publisher code + geometry + provenance |
| Feature relationship | Parent/child or edition crosswalk | both feature identities + relation evidence |
| Validation report | Machine and human review | report digest + findings + reviewer evidence |

Feature-set metadata must record source and normalized checksums, source and storage CRS, geometry type/dimensions, feature count, invalid/empty counts, feature-code inventory digest, normalization toolchain/configuration, and validation report reference.

Feature rows preserve publisher-issued codes exactly. Keep source labels separate from normalized display labels. Do not use generated sequential IDs or display names as official join keys.

Store parent/child relationships or cross-edition crosswalks only when supported by source evidence or an explicitly reviewed mapping. A point-in-polygon result is not itself an official crosswalk.

## 4. Physical storage options

### Stage A — immutable artifacts first (recommended)
- Store original and normalized packages in private object storage only after confirming the existing storage service, retention, backup, and access policy.
- Derive object identity from immutable dataset/version identifiers and checksum. Keep object references and validation metadata in the database.
- Never expose public or long-lived object URLs. Downloads require a short-lived, authorization-checked path.
- A checksum proves byte integrity, not publisher authenticity or license permission.

This stage supports controlled source intake and reproducibility without installing PostGIS.

### Stage B — PostGIS (conditional, later)
If server-side spatial filtering, joins, or aggregation are actually required, evaluate PostGIS in a disposable PostgreSQL 17.12 environment first. Candidate structure: feature-set metadata; feature table keyed by feature-set and publisher feature code; explicit geometry type/SRID; reviewed typed attributes; GiST geometry index and B-tree identity/code indexes; constraints tying every row to the exact workspace/dataset/version.

No PostGIS extension exists in the known staging schema. Do not install it in staging or production as part of this work. Verify extension availability, Worker/Hyperdrive compatibility, query plans, storage, backup, restore, and operational costs before choosing it.

### Stage C — bounded GeoJSON (limited UAT fallback)
A small immutable GeoJSON artifact may be served after authorization for a static UAT layer. It is not a substitute for spatial indexing, large datasets, or complex spatial joins. Set hard limits for features, response bytes, extent, and query duration.

## 5. CRS and geometry validation

- Preserve the original source bytes and declared CRS.
- Never guess a CRS from coordinate ranges. Reject unknown or ambiguous CRS.
- Record normalized CRS and every transformation library/version, grid file, and parameter.
- Validate geometry type, dimensions, finite coordinates, ring validity, and expected SRID.
- Quarantine invalid or unexpected geometry; do not silently repair it.
- Record any repair/simplification as a deterministic transformation with before/after digests and evidence.
- Keep the unsimplified normalized representation canonical. Display simplifications are separate derived artifacts and must not alter legal boundary meaning.

## 6. Provenance and approval gates

Before `approved_for_uat`, evidence must cover:
1. Publisher, source URL, release/edition, retrieval timestamp, and source checksum.
2. License, permitted storage/derivative use, attribution text, and redistribution restrictions.
3. Source CRS, normalized CRS, transformation method, and coordinate validation.
4. Expected geometry schema, required attributes, unique/non-null publisher codes, and feature counts.
5. Topology findings: invalid geometries, self-intersections, gaps/overlaps where relevant, tolerances, and documented exceptions.
6. Semantic checks: BIG administrative hierarchy/codes; KPU election year, level, legal decision, and Dapil codes.
7. Reproducibility: deterministic toolchain/config digest, normalized checksum, and report.
8. Human review evidence. A machine pass alone does not certify official correctness.

`approved_for_uat` is not legal certification or production approval.

## 7. Safe import pipeline

1. Register dataset metadata in draft.
2. Retrieve the source into quarantine, not directly into the live feature store.
3. Hash and retain original bytes unchanged.
4. Inspect archives; reject path traversal, unexpected executable content, expansion bombs, and unsupported formats.
5. Parse in an isolated, resource-limited process.
6. Validate CRS, schema, feature codes, geometry, topology, and expected coverage.
7. Normalize deterministically; emit a separate artifact and validation report.
8. Compare counts, extent, codes, and topology against publisher documentation and the prior edition; explain material differences.
9. Obtain human review and append the registry decision.
10. Publish the complete feature set atomically. Partial imports must never be queryable.
11. Grant an exact active mandate access to the exact approved version through the separate grant workflow.

Idempotency key: source checksum + normalization configuration digest. Identical inputs must not create duplicate published feature sets.

## 8. Read authorization boundary

The registered-dataset read design remains authoritative. Every feature query must execute in the same transaction as verified `scopePostgres` context and check:
- exact active selected mandate resolved server-side;
- exact workspace, dataset, and immutable version;
- `approved_for_uat` decision and non-archived dataset;
- active `all_features` grant for that exact mandate/dataset/version, with no revoke event;
- bounded response size, feature count, extent, and execution time.

Any missing row, ambiguous actor, revoked grant, archived dataset, unapproved version, or database error denies access. A UI toggle, owner/assistant role, metadata visibility, or possession of an ID is not authorization. Never authorize on one connection and fetch geometry on another unbound transaction.

## 9. Explicit exclusions

- No voter/resident/household-level or real-person location data.
- No Quick Count or election results in the geometry store.
- No identifiable canvassing observations in official boundary datasets.
- No generated or guessed geometry represented as official.
- No automatic join of personal records to administrative polygons.
- Jakarta (`ID-JK`) only for this foundation.

## 10. Required tests

- Corrupt archive and checksum mismatch are rejected.
- Unknown CRS, wrong geometry type, invalid geometry, and duplicate/missing feature codes are rejected or quarantined.
- Source and normalized checksums are immutable; deterministic reruns produce the same digest.
- Partial feature sets cannot be read.
- Version A cannot be returned for a version B request; grants do not carry forward to new versions.
- Revoked grants, archived datasets, and unapproved versions return no features.
- A different mandate belonging to the same subject cannot read; cross-workspace IDs cannot enumerate.
- Feature/byte/extent/time limits are enforced.
- Backup restore preserves artifact digests, counts, and registry links.

Test effective RLS, ACLs, constraints, and concurrent publish/revoke/read behavior on PostgreSQL 17.12. Source tests or PGlite alone do not prove these properties.

## 11. Decisions still required

1. Does the first Jakarta UAT require only immutable artifacts, or actual server-side spatial queries?
2. Is the existing private R2 setup approved and suitable for source/normalized artifacts? No bucket or binding is assumed.
3. Can PostGIS be tested in a disposable free environment, and is it necessary?
4. Which CRS and geometry type apply to each actual official source release?
5. What are the edition-specific BIG/KPU feature-code schemas and legal provenance evidence?
6. What are the retention, backup, restore, and legal-hold rules?
7. How will feature storage reconcile with final Migration A command functions and exact staging schema?

Until these gates are closed, this remains proposal-only: no geometry import, PostGIS installation, storage provisioning, API route, migration, or deployment.