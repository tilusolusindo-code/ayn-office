# GIS Historical Attribution — Database Mapping Review

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: static mapping/design only. No DDL, migration, SQL execution, data backfill, feature flag, or deployment.

## 1. Existing database evidence

The current campaign implementation already has distinct operational records:

- `campaign_registers`: campaign container, workspace and event scope.
- `campaign_register_plans`: mutable plan/entry details including planned times.
- `campaign_register_audit`: versioned operational state changes. The current read model uses version 1 create and version 2 terminal action; completion has `occurred_at_ms`, `evidence_code`, and `recorded_at`.
- `campaign_register_source_links`: explicit Agenda/task association with `recorded_at`; current API exposes this as `linked_at` and provenance `explicit_operational_association`.
- `agenda_entries`: current mutable Agenda source, including `synthetic_location_id`.
- `pora_events` and PORA catalog: current catalog binding, not a physical visit or immutable boundary reference.

These are not equivalent evidence types. In particular, source-link `recorded_at` timestamps the association; it does not preserve the source Agenda location value at that time. Campaign area coverage currently joins the current Agenda row and explicitly labels its location catalog synthetic/current.

## 2. Proposed logical mapping (not executable SQL)

A future append-only table could be named `campaign_location_attributions`, subject to schema naming review. Candidate columns:

| Column | Proposed type | Purpose |
|---|---|---|
| workspace_id | text | Tenant/workspace boundary |
| attribution_id | uuid | Immutable assertion identity |
| campaign_id | uuid | Campaign parent |
| entry_id | uuid | Campaign register entry |
| source_kind | text | agenda / task / reviewed_manual |
| source_id | uuid or text | Source identity, matching actual source key type |
| source_recorded_at | timestamptz | Link/association timestamp where available |
| source_location_id | text | Internal source location ID, not an official code |
| source_location_snapshot | jsonb | Minimal immutable location fields needed for provenance |
| attribution_method | text | explicit_catalog_reference / manual_reviewed / spatial_intersection |
| recorded_at | timestamptz | Assertion acceptance time |
| valid_from / valid_until | timestamptz nullable | Evidence-backed valid interval; unknown remains NULL |
| actor_subject | text | Authenticated actor |
| actor_mandate_id | text | Active mandate at assertion time |
| reason_code / evidence_ref | text nullable | Correction/review basis |
| dataset_id / version_id | uuid nullable | Exact approved boundary release |
| administrative_code | text nullable | Preserve leading zeros |
| code_system | text nullable | BPS / KEMENDAGRI_PUM / reviewed system |
| supersedes_attribution_id | uuid nullable | Append-only correction chain |

Exact FK types and keys must be confirmed against the live staging schema before any DDL. Do not assume `source_id` types or composite keys from application TypeScript alone.

## 3. Relationship and integrity requirements

1. Workspace-consistent campaign and entry references must be enforced using actual available composite keys or a narrowly scoped trigger; do not invent unsupported foreign keys.
2. The referenced campaign entry must belong to the same campaign and workspace.
3. The actor mandate must belong to the workspace and subject; actor must be revalidated using the established staging session resolver and lock order.
4. Corrections must reference an earlier assertion in the same workspace/campaign/entry and must not create cycles.
5. Previous assertions are immutable; no UPDATE/DELETE path for ordinary application roles.
6. Administrative dataset/version references must point to the exact registered version. A version grant is not transferable to another version.
7. `administrative_code` and `code_system` must be both NULL or both populated; code remains text.
8. A spatially derived assertion must identify its source artifact digest, CRS, predicate and processing version. A synthetic catalog link cannot satisfy this requirement.
9. Valid-time fields must remain NULL when the evidence does not support a historical time claim.
10. No field in this table constitutes verified-visit evidence.

## 4. Temporal and reporting semantics

- `recorded_at` is the database acceptance time, not the time a visit occurred.
- `source_recorded_at` is when the source association was recorded, if available.
- `valid_from/valid_until` are optional evidence-backed claims, not inferred from plan start or completion.
- Historical report snapshots should retain attribution IDs and boundary version IDs.
- Backfills from the current mutable Agenda row must be labelled reconstructed and excluded from historical-fact metrics.

## 5. Authorization boundary

Writes must occur through the trusted `scopePostgres` transaction and the campaign mandate authorization path. Reads of official administrative features or spatially derived values additionally require an active grant for the exact dataset/version at the database boundary. Workspace owner/assistant visibility of registry metadata is not a substitute for that grant.

Do not expose voter-level data, resident identities, household data, or identifiable individual canvassing trails through this table or the boundary feature store.

## 6. Blocking preflight before SQL design can be finalized

The repository source audit is not a substitute for inspecting actual PostgreSQL constraints. Before drafting executable DDL, capture read-only results for:

- `campaign_registers`, `campaign_register_plans`, `campaign_register_audit`, `campaign_register_source_links`, `agenda_entries`, and PORA source tables: column types, PKs, unique constraints, FKs, indexes, triggers.
- `staging_actor(true)`, `staging_campaign_actor`, `staging_campaign_source_visible`: definitions, owners, SECURITY DEFINER status, search_path, execute grants.
- RLS enabled/forced state, policies, table/sequence/function privileges for the actual Worker role.
- Existing transaction isolation and mutation lock order for campaign commands.
- PostgreSQL version and applied migration head.

Do not run the proposed registry migration or create a disposable paid branch. Existing project is not a disposable test database; all SQL here remains proposal-only.

## 7. Acceptance tests required before implementation

1. An Agenda location edit after source-link creation does not mutate the prior attribution assertion.
2. A correction appends a new assertion and preserves the old one.
3. Cross-workspace, cross-campaign, and cross-entry references are rejected.
4. Revoked/expired mandates cannot append assertions.
5. A source link and a completed register entry never create verified-visit counts.
6. NULL valid-time remains NULL in historical reporting.
7. A synthetic location identifier cannot populate official administrative code fields.
8. Exact dataset-version grant is required for official feature reads; revoke blocks subsequent reads.
9. Two-session tests cover correction races, mandate revocation, grant revocation, and duplicate request replay.
10. Historical report output preserves attribution ID, attribution method, and exact boundary version.

## 8. Decision

The design can be mapped conceptually to current campaign records, but executable SQL is not ready. The missing live PostgreSQL preflight is a hard gate. Next work should obtain and inspect read-only schema/constraint/function/privilege results, then revise this mapping. No database change is authorized by this document.
