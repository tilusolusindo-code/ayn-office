# GIS Operational Data Model — Jakarta

Status: design proposal only. Not an executable migration.
Target: AYN Office V3.1 GIS, G01–G09.
Branch: `feat/gis-01-jakarta-foundation`

## 1. Confirmed runtime connection

The deployed Worker `ayn-office-postgres-staging` has two Hyperdrive bindings:
- `AYN_HYPERDRIVE` -> Hyperdrive config `ayn-office-app-staging`
- `AYN_PUSH_HYPERDRIVE` -> Hyperdrive config `ayn-office-push-staging`

Both Hyperdrive configurations report PostgreSQL database `postgres`, host `db.nscbitmsewmixfcojaka.supabase.co`, port 5432. The host project reference matches the linked Supabase project inspected for this audit: `nscbitmsewmixfcojaka`.

This closes the previous uncertainty about whether the app Worker's primary and push database bindings target the inspected Supabase project. It does not establish that every query path is correctly scoped or that all worker secrets/flags are correct.

## 2. Current model is not the operational GIS model

The current GIS tables are deliberately narrow:
- `gis_catalog_observations`: append-only counts derived from three synthetic catalog locations.
- `campaign_entry_catalog_bindings`: an exact binding to one of three synthetic location IDs and a PORA event.

The current campaign model and IAM model provide useful anchors:
- `workspaces`, `mandates`, `active_mandates`
- `campaign_registers`, `campaign_register_plans`, `campaign_register_source_links`
- `staging_actor()` and existing workspace/mandate RLS patterns

The fixture registry, replay, aggregate and location-ledger code must remain fixture-only until their backing schema and staging threat model are independently implemented. Do not create the missing `ayn_gis_fixture` schema by blindly replaying fixture code into staging.

## 3. Proposed relational model

The operational model is a separate namespace inside `ayn_office`. Names below are logical proposal names, not committed database objects.

### 3.1 `gis_datasets`

One row per independently versioned geographic dataset family.

Key fields:
- `workspace_id` (workspace scope)
- `dataset_id` (stable UUID)
- `dataset_kind`: `administrative_boundary` or `electoral_district_boundary`
- `publisher`: BIG, KPU, or another explicitly reviewed publisher
- `jurisdiction_code`: Indonesia / Jakarta coverage key
- `title`, `source_url`, `license_ref`, `attribution_text`
- `created_by_mandate_id`, `created_at`, `archived_at`

Invariant: administrative boundaries and electoral district boundaries are distinct kinds and cannot be used interchangeably. A KPU Dapil dataset also records election year, electoral level and constituency identity on its version.

### 3.2 `gis_dataset_versions`

Immutable source/version record. One dataset can have multiple versions.

Key fields:
- `workspace_id`, `dataset_id`, `version_id`
- `source_release`, `source_published_at`, `valid_from`, `valid_until`
- `crs`, `geometry_format`, `feature_count`
- `artifact_sha256`, `normalized_sha256`
- `license_evidence_ref`, `attribution_evidence_ref`
- `election_year`, `electoral_level` (required for KPU Dapil)
- `status`: `draft`, `review_required`, `approved_for_uat`, `archived`
- `created_by_mandate_id`, `created_at`

Invariant: a version is immutable after review submission. Corrections create a new version. The `approved_for_uat` status is not a claim of official production activation.

### 3.3 `gis_boundary_features`

Normalized area identity and geometry for a single dataset version.

Key fields:
- `workspace_id`, `dataset_id`, `version_id`, `feature_id`
- `source_feature_code`, `source_feature_name`
- `parent_source_feature_code`
- `geometry` (PostGIS geometry; SRID explicitly constrained by the version)
- `properties` (allow-listed JSON attributes only)

Invariant: source codes are preserved verbatim; no inferred code or geometry. Unique key on source feature code within one dataset version. Geometry validity, SRID, and topology are checked before review submission. Do not store DPT-level or personally identifying voter data in this table.

### 3.4 `gis_dataset_decisions`

Append-only audit decisions for submit, return, approve-for-UAT, reject, archive.

Key fields:
- `workspace_id`, `dataset_id`, `version_id`, `decision_id`
- `action`, `actor_mandate_id`, `actor_subject`
- `reason_code`, `evidence_refs`, `occurred_at`

Invariant: no UPDATE/DELETE for application roles. A decision is never overwritten by a later decision. Official import/activation remains unavailable until G09 is separately approved.

### 3.5 `gis_mandate_dataset_scopes`

Explicit allow-list linking a mandate to one or more dataset versions and, for KPU datasets, selected Dapil feature codes.

Key fields:
- `workspace_id`, `mandate_id`, `dataset_id`, `version_id`
- `scope_kind`: `all_features` or `feature_allowlist`
- `feature_codes` (required only for allow-list)
- `granted_by_mandate_id`, `granted_at`, `revoked_at`

Invariant: no implicit inheritance from UI role. The server resolves current actor from the existing staging IAM functions and checks workspace, mandate, role and feature allow-list for every request. Event/division-scoped mandates receive no wider GIS access merely because a UI route is hidden.

## 4. Access and release design

1. Reuse the established `staging_actor()` and workspace scoping conventions; do not invent a second identity source.
2. Keep all tables in `ayn_office` with RLS enabled, explicit grants, and no PUBLIC access.
3. Use a narrowly scoped SECURITY DEFINER command function only where atomic review transitions are needed. Fix search_path, revoke PUBLIC execute, validate actor and lock the target rows.
4. Reads are scoped by workspace and explicit mandate-dataset grants. Do not grant all workspace users access to all layers.
5. The UI is not the authorization boundary. Direct API and direct SQL tests must reject cross-workspace, cross-mandate and unauthorized feature requests.
6. A UAT approval does not activate or certify an official dataset. G09 remains a separate evidence and approval gate.
7. BIG administrative boundary layers and KPU Dapil layers are selectable independently. The UI must label source, dataset type, version, validity period and election year where applicable.

## 5. Layer integration map

| Existing blueprint layer | Proposed backing |
| --- | --- |
| PORA | Existing PORA records + stable area mapping; keep event visibility rules |
| Campaign activity | Campaign Register records + explicit source links and area assignment; no inferred geocoding |
| Office Agenda | Existing Agenda records + location facts; private Agenda excluded from broader maps |
| DPT / TPS | Source-versioned aggregate geography only; never individual voter records |
| Demographic aggregates | Source-versioned area-level values with unit, period, publisher and disclosure policy |
| Historical election results | KPU/source-versioned area-level aggregate, election year and level |
| Boundary replay | Immutable source facts projected onto selected boundary versions; receipts are append-only |
| Activity coverage | Derived counts kept separate from electoral data and from source facts |

Every layer response must carry: layer key, source/publisher, dataset/version, period, unit, geographic coverage, disclosure state, and access scope.

## 6. Migration sequencing (proposal only)

Migration A — Dataset registry, versions, decisions, and explicit mandate scopes.
- No geometry import and no public activation.
- Add RLS, explicit grants, constraints and append-only decisions.
- Add server-side tests for actor and workspace isolation.

Migration B — Feature geometry storage and validation.
- Enable only after PostGIS extension/version is confirmed and an approved Jakarta source artifact is supplied.
- Validate CRS/SRID, validity, topology, code reconciliation and checksum.
- No synthetic polygon masquerading as official geometry.

Migration C — Operational location facts and layer projections.
- Map PORA/Agenda/Campaign Register through stable source identifiers.
- Preserve private Agenda exclusion and source record immutability.
- Add explicit source coverage and missing-location states.

Migration D — Replay, history, screened aggregates.
- Port fixture algorithms only after the operational schema is separately implemented and reviewed.
- Store immutable receipts with source cutoff, boundary version, method, totals and unmapped counts.
- Disclosure policy requires a documented approval; fixture threshold 10 is not automatically a real-data policy.

Each migration requires a separate review, backup/rollback plan, automated tests, and explicit Product Owner approval before execution on staging.

## 7. Acceptance gates before staging UAT

- [ ] Confirm PostGIS extension and version on the actual Worker-connected database.
- [ ] Review and approve schema/migration A.
- [ ] Implement and test API commands and reads with two distinct authorized identities.
- [ ] Verify owner/assistant and restricted event/division mandate behavior.
- [ ] Prove cross-workspace and cross-mandate direct API denial.
- [ ] Add a real, licensed Jakarta source artifact and its provenance evidence before importing real geometry.
- [ ] Verify BIG/KPU dataset separation and Dapil feature allow-list.
- [ ] Complete G01–G09 UAT, with G09 remaining blocked until official-source evidence is independently approved.

## 8. Explicit non-goals

- No Quick Count.
- No individual DPT or voter personal data.
- No fabricated Jakarta boundaries, Dapil, TPS, demographics or election totals.
- No migration execution, feature-flag enablement, official data import, or deployment in this proposal.
