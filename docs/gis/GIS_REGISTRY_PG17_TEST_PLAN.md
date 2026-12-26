# GIS Registry PostgreSQL 17.12 Test Plan

Date: 2026-12-26
Status: planned acceptance suite; NOT executed.
Target: disposable PostgreSQL 17.12 only.

## Test environment contract

The disposable database must reproduce the relevant AYN IAM dependencies:
- schemas `ayn_office` and required extensions already used by the base schema;
- workspaces, identities, mandates, active_mandates, and `staging_actor(true)`;
- role `ayn_staging_iam_agenda` and the same transaction-local actor/session context contract;
- PostgreSQL 17.12 exactly.

Do not substitute the connected staging or production project for this environment. Do not install PostGIS for registry-only tests.

## Test groups and pass criteria

### A. Schema / provenance
1. Insert an administrative-boundary dataset with a DKI agency producer and a distinct DKI portal steward: accepted.
2. Insert producer=steward: accepted.
3. Missing/blank producer, steward, portal, source item/layer ID: rejected.
4. Dataset kind does not force BIG/KPU producer: accepted for otherwise valid provenance.
5. HTTP artifact, metadata, or license URL: rejected.
6. Blank artifact checksum or malformed SHA-256: rejected.
7. Version provenance UPDATE/DELETE: rejected by append-only guard.

### B. Permission and evidence
1. `unknown`, `permission_requested`, `restricted`, and `prohibited`: approval rejected.
2. `permitted` with only `view_service`: remote view may be approved only if that is the declared intended use; download/store/transform/redistribute remain denied.
3. Intended operation absent from `permitted_operations`: approval rejected.
4. Empty license identifier/URL or attribution: approval rejected.
5. Missing or cross-version evidence reference: approval rejected.
6. Exact evidence rows bound to the same workspace/dataset/version: accepted.
7. Public FeatureServer availability alone with reuse status unknown: approval rejected.

### C. Idempotency and lifecycle
1. Same request UUID and byte-for-byte equivalent normalized payload: original decision ID returned.
2. Same request UUID with any changed provenance/permission/checksum/attribution field: conflict.
3. Changed source metadata or artifact requires a new immutable version.
4. Returned/rejected version cannot later be approved.
5. Archived dataset cannot accept new versions or scope grants.
6. Concurrent approve vs reject/archive: exactly one terminal decision persists.

### D. Authorization / isolation
1. PUBLIC cannot execute command or helper SECURITY DEFINER functions.
2. Worker cannot directly INSERT/UPDATE/DELETE registry, version, decision, or evidence tables.
3. Active owner/assistant at workspace scope may perform authorized commands.
4. Event/division-scoped, expired, revoked, or cross-workspace actor is denied.
5. Actor revoked while waiting on workspace lock is denied after lock/revalidation.
6. Cross-workspace target IDs do not reveal existence.
7. RLS does not expose another workspace.

### E. Scope lifecycle
1. Grant only against an approved, non-archived version and active target mandate.
2. Revoke appends one event referencing the original grant.
3. Duplicate concurrent revoke produces one successful revoke event.
4. Target mandate revoke racing scope grant/revoke serializes deterministically.
5. Feature allowlist remains rejected until a validated version-specific inventory exists.

## Evidence to retain

For each test run record:
- disposable DB image/version and schema commit;
- migration/proposal checksums;
- test command and full output;
- test count, pass/fail/skip;
- PostgreSQL role/ACL snapshot;
- concurrency test transcript;
- reviewer and run timestamp.

## Release gate

No numbered migration or staging approval until all mandatory tests pass on PostgreSQL 17.12. Any skipped concurrency/security test is a blocker, not a pass.

No PostGIS install, geometry import, staging change, or production deployment is included.
