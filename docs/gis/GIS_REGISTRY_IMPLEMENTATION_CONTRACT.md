# GIS Registry Implementation Contract

Date: 2026-12-26
Status: engineering specification; proposal only; not a numbered migration.

## Scope

This contract closes the four blockers in `GIS_REGISTRY_PROPOSAL_STATIC_REVIEW.md`.
It does not authorize a staging or production change, PostGIS installation, geometry import,
or GIS route activation.

## 1. Dataset identity and provenance

`gis_datasets` must store immutable identity fields:

- `dataset_kind`: domain classification only; never infer publisher from it.
- `producer_name`: organization that created the data.
- `steward_name`: organization responsible for the published service/portal.
- `source_portal`: human-readable portal/service name.
- `source_item_id`: exact stable item/layer identifier from that service.
- `title`, `jurisdiction_code`, and `created_by_mandate_id`.

Producer and steward may be the same organization, but must be captured independently.
Do not retain a hard-coded rule that administrative boundaries must be produced by BIG.

## 2. Immutable version provenance

Every submitted version must snapshot all facts needed to reproduce the source decision:

- Exact HTTPS `source_artifact_url` and `source_metadata_url`.
- `source_item_id_snapshot`, `source_release`, `source_published_at`, `retrieved_at`.
- `producer_name_snapshot` and `steward_name_snapshot`.
- CRS, geometry format, feature count, artifact SHA-256 and normalized SHA-256.
- `license_identifier`, exact `license_url`, `reuse_status`, `permitted_operations`,
  and exact `attribution_text`.
- Evidence references for license, attribution, topology, and feature-code validation.

Recommended `reuse_status` values:
`unknown`, `permission_requested`, `permitted`, `restricted`, `prohibited`.

Allowed operation vocabulary must be controlled, not free-form:
`view_service`, `query_service`, `download`, `store_copy`, `transform`,
`redistribute`, `commercial_use`.

An operation is authorized only when explicitly present in the version snapshot.
A public endpoint does not imply permission to download, store, transform, or redistribute.

## 3. Approval invariants

The approval command must reject unless all are true:

1. `reuse_status = 'permitted'`.
2. License identifier and exact HTTPS license URL are nonblank.
3. Exact attribution text is nonblank and has a version-bound evidence reference.
4. The intended AYN operation set is a subset of `permitted_operations`.
5. Source artifact and metadata URLs are HTTPS and item/layer identity is nonblank.
6. Artifact checksum, CRS, topology evidence, and feature-code evidence are present.
7. Evidence references are nonblank stable IDs/HTTPS URIs and bound to the same dataset/version.
8. The request payload used for idempotency includes every provenance and permission field.

The initial AYN use-case must be explicitly declared before approval. If AYN only displays a remote
service, that is not equivalent to mirroring the data. Any future download, storage, transformation,
or redistribution requires the corresponding operation to be explicitly permitted.

## 4. Evidence model

Preferred design: normalized immutable evidence rows keyed by
`(workspace_id, dataset_id, version_id, evidence_id)`, with:

- `evidence_kind` constrained to license/attribution/checksum/crs/topology/feature_codes.
- `evidence_uri` (HTTPS) or a stable internal evidence reference.
- `evidence_sha256` when a file artifact exists.
- `captured_at`, `captured_by_mandate_id`, and short `notes`.

If JSON is retained instead, validate exact object shape, required keys, nonblank values,
HTTPS URI shape, stable evidence IDs, and version binding in the command function. An array
containing labels alone is not evidence.

## 5. Command API and replay

The submit command must accept and persist every immutable provenance field above. Its
`request_payload` comparison must include all of them. Same request UUID + exact payload
returns the original decision ID; same request UUID + any changed field fails with unique
conflict. A changed source, license, attribution, checksum, or permission state requires a new
version ID.

The decision command must read the immutable version snapshot itself. It must not trust
caller-supplied evidence labels as a substitute for persisted evidence. The approval action
must be terminal for that version; return/reject cannot later be upgraded to approved.

## 6. Required PG 17.12 disposable acceptance suite

### Schema
- DKI agency as producer + DKI portal as steward accepted.
- Different producer and steward preserved exactly.
- Missing producer, steward, portal, source item ID, metadata URL, license, or attribution rejected.
- HTTP source/artifact/license URLs rejected.
- Dataset kind does not force BIG or KPU producer.
- Version provenance is immutable; UPDATE/DELETE rejected.
- Decision and evidence rows are append-only and version-scoped.

### Permission
- unknown, permission_requested, restricted, prohibited are not approvable.
- permitted with only view_service cannot authorize download/store_copy/transform/redistribute.
- permitted with exact required operations and evidence can be approved.
- Missing attribution/checksum/CRS/topology/feature-code evidence is rejected.
- Evidence from another dataset/version is rejected.
- Public FeatureServer endpoint with unknown reuse terms is rejected.

### Replay and lifecycle
- Exact submit replay returns original decision ID.
- Same request UUID with altered URL, license, attribution, permission, operation, or checksum fails.
- Changed source metadata requires a new version.
- Returned/rejected version cannot later be approved.
- Archived dataset cannot accept new versions or scopes.
- Concurrent approve/reject/archive produces one valid terminal state.

### Security and concurrency
- PUBLIC cannot execute SECURITY DEFINER commands or helpers.
- Worker cannot directly INSERT/UPDATE/DELETE registry/evidence tables.
- Only active workspace owner/assistant mandates can submit or decide.
- Revoked/expired actor, including revoke race while waiting for workspace lock, is denied.
- Trigger and command lock order is workspace then mandates in deterministic order.
- Cross-workspace IDs are denied without leaking existence.
- RLS cannot expose another workspace or event/division-scoped actor.

## 7. Implementation order

1. Update schema proposal with producer/steward and immutable version provenance.
2. Update submit/decision function signatures and exact replay payload comparison.
3. Add normalized evidence table and constraints.
4. Add unit/static tests for the permission matrix and SQL contract.
5. Run complete suite against disposable PostgreSQL 17.12 with the same relevant IAM schema.
6. Only after green tests, prepare a numbered staging migration for separate Product Owner approval.

## Explicit non-goals

No PostGIS extension, geometry table, source data download, GIS route activation, staging migration,
or production deployment is included in this contract.
