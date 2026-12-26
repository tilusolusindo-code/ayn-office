# GIS Registry Proposal — Static SQL Review

Date: 2026-12-26
Reviewed against integration branch integration/ayn-office-independent-20261220.
Status: findings only; no SQL executed and no database changed.

## Reviewed files
- database/postgres/proposals/gis_migration_a_registry_v2.sql
- database/postgres/proposals/gis_migration_a_registry_commands_v1.sql
- database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql

## Blocking findings

### BLOCKER 1 — publisher constraint rejects real DKI data provenance
The gis_datasets publisher is restricted to BIG, KPU, other_reviewed, and a table CHECK forces administrative_boundary to BIG. This cannot faithfully represent a DKI agency as producer with a different portal steward.
Required: replace publisher-as-authorization with explicit producer, steward, source portal, exact layer metadata URL, and source item/layer ID. Keep dataset kind separate from producer. Any KPU provenance requirement must be a separate evidence-backed rule for electoral datasets.

### BLOCKER 2 — approval checks evidence labels, not permission state or intended use
The current gis_decide_dataset_version checks non-null evidence refs and presence of six keys in evidence_refs. It does not check reuse status, intended operations, exact source metadata/artifact URLs, producer/steward, captured attribution, or version binding. A non-null string is not proof of permission.
Required: persist version-specific provenance and reuse status; approval must reject unknown/requested/prohibited status and require explicit evidence covering the intended operation. Do not approve bulk export/mirroring based on a public FeatureServer endpoint alone.

### BLOCKER 3 — submitted payload does not bind source identity
gis_submit_dataset_version accepts release/date/CRS/format/count/checksum/evidence refs, but not exact source artifact URL, metadata URL, producer/steward snapshot, license identifier/URL, retrieval timestamp, or exact attribution text. Request replay cannot protect missing source facts.
Required: capture exact immutable provenance at submission. Include these fields in request_payload idempotency equality. Changed source metadata must create a new version.

### BLOCKER 4 — decision evidence JSON shape is not sufficiently constrained
The evidence_refs column is only constrained to be an array; the CHECK tests key presence but does not validate non-empty references, stable evidence identifiers, or correspondence to immutable version provenance.
Required: use normalized immutable evidence rows or a strict validated evidence object with stable IDs and URI fields. Enforce nonblank references and version binding in command functions.

## Additional security and correctness notes
1. Trigger gis_registry_insert_guard calls gis_assert_mandate_workspace, which locks a mandate row. Command helpers also take workspace and mandate locks. Confirm one global lock order across all insert paths.
2. gis_require_registry_actor_pair uses an explicit ordered loop to lock actor and target mandate rows after workspace lock; preserve this.
3. Scope grant checks active_mandates after actor/target locking; test expiry and revoke semantics.
4. Scope revoke reads the grant before pair-locking the target, then re-reads/locks it after acquiring locks. Keep the re-read and test duplicate-revoke concurrency.
5. Scope allowlists are rejected and must remain disabled until a version-specific feature-code inventory is validated.
6. RLS read policies allow owner/assistant workspace-wide access. Confirm this is intentional; do not broaden to event/division mandates.
7. SECURITY DEFINER owner, EXECUTE ACL, trigger owner, and search_path need PostgreSQL 17.12 runtime tests.
8. Check consistent actor revalidation after workspace and mandate locks; include actor revoke/expiry race tests.
9. Append-only triggers do not protect against privileged owner/superuser mutation; document the trust boundary.

## Required PostgreSQL 17.12 disposable tests
### Schema and provenance
- DKI producer with separate DKI portal steward is accepted.
- Producer identity is not inferred from dataset_kind.
- Blank producer, steward, source URL, item ID, license state, or attribution are rejected.
- HTTP source URLs are rejected.
- Public service endpoint with reuse_status unknown cannot be approved.
- permission_requested and prohibited cannot be approved.
- Permission limited to viewing cannot authorize mirroring/export.
- Open license with exact license URL, attribution, and allowed operations can be approved.
- Checksum mismatch or changed artifact URL requires a new version.

### Lifecycle and idempotency
- Exact request replay returns the same decision ID.
- Same request UUID with changed provenance fails.
- Approval without every version-bound evidence reference fails.
- Returned/rejected version cannot later be approved.
- Archived dataset cannot accept new versions or scopes.
- Concurrent approve/reject/archive has one valid terminal outcome.

### Authorization and concurrency
- PUBLIC cannot execute SECURITY DEFINER commands/helpers.
- Worker cannot directly write registry tables.
- Only intended active workspace mandates may invoke commands.
- Expired/revoked actor is denied, including during a revocation race.
- Target revoke racing scope grant/revoke serializes deterministically.
- Duplicate scope revoke yields one revoke event.
- Cross-workspace IDs are denied without leaking existence.

## Execution boundary
No staging or production SQL has been run for GIS. No PostGIS extension was installed. This review is static only. A disposable PostgreSQL 17.12 instance is required before any proposal is called tested. Do not assign a numbered migration until this suite passes and Product Owner separately approves staging.