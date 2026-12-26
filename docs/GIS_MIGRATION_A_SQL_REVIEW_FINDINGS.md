# GIS Migration A — SQL Review Findings

Status: review findings only. No migration was executed and no database objects were changed.
Branch: `feat/gis-01-jakarta-foundation`
Reviewed file: `database/postgres/proposals/gis_migration_a_registry.sql`

## Decision

**Do not promote the current proposal to a numbered migration yet.** The table layout is a useful first draft, but several authorization and integrity invariants in the accompanying data model are not enforced by this SQL.

## Blocking findings

### 1. Workspace/mandate consistency is not enforced by foreign keys

The following references are single-column references to `mandates(id)`:
- `gis_datasets.created_by_mandate_id`
- `gis_dataset_versions.created_by_mandate_id`
- `gis_dataset_decisions.actor_mandate_id`
- `gis_mandate_dataset_scopes.mandate_id`
- `gis_mandate_dataset_scopes.granted_by_mandate_id`

These do not prove that the referenced mandate belongs to the row's `workspace_id`. The schema needs composite foreign keys (or equivalent validated constraints) against the actual workspace/mandate key before it can claim tenant consistency. Confirm the existing unique key shape first; do not guess it.

### 2. Read policies do not implement explicit dataset grants

The dataset and version SELECT policies currently allow any owner/assistant with an unscoped mandate in the workspace to read every dataset/version in that workspace. They do not require a matching active row in `gis_mandate_dataset_scopes`, despite the data model stating that access is explicit and not inherited from UI role.

The intended access model must be made consistent: either clearly define registry metadata as workspace-admin-only while geometry/features are explicitly scoped, or enforce explicit scope for all dataset/version reads. Decisions must also be visible to authorized reviewers without accidentally exposing them only to the actor who created the decision.

### 3. Append-only decisions are not enforced

RLS is enabled, but there are no UPDATE/DELETE policies or table triggers preventing privileged application paths from modifying or deleting decision history. There is also no reviewed command function for atomic state transitions. Add a database-level immutability guard and narrowly scoped transition function; do not rely on API convention alone.

### 4. Dataset/version lifecycle is not constrained

The SQL permits a version status to be directly changed among allowed values if a future grant is added. There is no atomic transition graph, no rule that a version is immutable after submission, and no rule that an `approved_for_uat` decision matches the version status. Define permitted transitions and lock the target version row inside a transaction.

### 5. Feature allow-list is not yet bound to actual features

The scope table stores `feature_codes` but no feature table exists in Migration A. This is acceptable only if feature-code membership is validated at query time after Migration B. Until then, do not expose the allow-list as an authorization guarantee or activate feature-scoped access.

## Required follow-up before Migration A review

1. Inspect the real primary/unique keys for `workspaces`, `mandates`, `identities`, and the `staging_actor()` return shape.
2. Add workspace-consistent composite foreign keys using only verified key definitions.
3. Define and test registry-read vs dataset-use permissions.
4. Add append-only enforcement for decision rows, including direct SQL attempts by the application role.
5. Add an atomic, allow-listed lifecycle transition function with fixed search path, explicit EXECUTE grants, actor/session validation, and row locking. Avoid SECURITY DEFINER unless the function genuinely needs elevated privileges and has a documented threat review.
6. Add positive and negative tests: owner/assistant reviewer, restricted event/division mandate, cross-workspace mandate, cross-mandate dataset access, revoked scope, UPDATE/DELETE attempts, invalid lifecycle transitions, and duplicate concurrent approvals.
7. Confirm actual Worker database role and grants, PostGIS availability/version, and backup/restore readiness before requesting staging approval.

## Scope guardrails

- This is a review document, not executable SQL.
- No DDL, migration, extension install, data import, feature flag, or deployment was performed.
- BIG administrative boundaries and KPU electoral districts remain distinct datasets.
- No Quick Count, no voter-level personal data, and no fabricated official geometry.


## Follow-up review — V2 proposals (2026-12-26)

Reviewed:
- `database/postgres/proposals/gis_migration_a_registry_v2.sql`
- `database/postgres/proposals/gis_migration_a_registry_commands_v1.sql`
- `database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql`

### Confirmed syntax defect corrected

The V2 registry proposal contained a malformed PL/pgSQL function body delimiter (`AS $`) in `gis_registry_insert_guard()`. It has been corrected to `AS $$` in commit `8a11435f4baee20f48ee18c2c9b3732f42f5b24b`.

This is a source-level correction only. It is not evidence that the complete proposal parses or executes successfully.

### Remaining verification blockers

1. No PostgreSQL 17.12 execution test has been run against these three proposal files. The repository declares PGlite and Vitest dependencies, but the existence of those dependencies is not a passing test.
2. No GitHub Actions push workflow run was returned for the syntax-fix commit.
3. Re-check the SECURITY DEFINER surface and ownership for every function, including trigger helpers and internal actor validators. Ensure PUBLIC EXECUTE is revoked and only intended runtime roles receive command EXECUTE.
4. Verify that the registry actor and target mandate locks follow one global lock order across create, submit, decision, archive, grant, and revoke commands. Test deadlock and retry behavior.
5. Verify every idempotency path under concurrent identical and conflicting requests. A pre-insert lookup alone is not a concurrency guarantee; unique constraints and conflict handling must produce deterministic replay semantics.
6. Review decision sequencing: each version is currently modeled as submitted decision number 1 followed by one terminal decision number 2. Confirm that return/resubmit is intentionally a new immutable version rather than another decision on the same version, and encode this clearly in the lifecycle contract.
7. Verify grant/revoke replay payload equality and ensure concurrent revoke attempts serialize on the same grant row.
8. Test the RLS policies as the exact Hyperdrive runtime role, not as postgres or a SQL Editor owner session.

### Current disposition

**NOT READY for a numbered migration, staging execution, or UAT activation.** Keep all proposals non-numbered and all GIS release gates disabled until PostgreSQL execution tests, RLS/ACL tests, concurrency tests, and Product Owner approval are complete.

No staging or production database changes were made.

### Follow-up static review — request serialization and replay races (2026-12-26)

The three command proposals were re-read at function level. The following are source-level findings, not runtime test results.

#### Confirmed race windows

1. `gis_create_dataset` checks for an existing `(workspace_id,dataset_id)` row with `FOR UPDATE`. If the row does not yet exist, no row is locked. Two concurrent first-time creates can both observe absence; the primary key makes one fail with a uniqueness error instead of returning deterministic `replayed`.
2. `gis_submit_dataset_version` checks `request_id` before locking the dataset. Concurrent identical submissions can both observe no prior decision. The unique `(workspace_id,request_id)` constraint prevents duplicate persistence, but the losing call can receive a uniqueness error rather than the original decision ID. The same ordering also leaves conflicting reuse dependent on which insert wins.
3. `gis_decide_dataset_version` checks `request_id` before taking the dataset/version locks. Concurrent identical decisions can race in the same way; the unique request constraint is a final integrity barrier, not deterministic replay handling.
4. `gis_archive_dataset` checks `request_id` before locking the dataset. Concurrent identical archive calls can both miss the replay row; after serialization on the dataset row, the second call can observe the archive decision and raise "already archived" rather than replaying the first decision.
5. The scope grant/revoke functions also check request replay before their object locks. Revoke does serialize on the grant row before checking for an existing revoke, but an identical concurrent revoke with a different request UUID is correctly a distinct request competing for the same grant and should return a stable conflict outcome. Same-request replay still has a unique-request race before that lock.

#### Required remediation before test sign-off

- Introduce a consistent transaction-scoped serialization key before every idempotency lookup (workspace + command family + stable object/request identifier), or use an equivalent insert-on-conflict/read-back pattern that verifies the full canonical payload.
- For create, serialize on the dataset identity even when the row does not exist; row-level `FOR UPDATE` cannot lock a missing row.
- For submit/decision/archive/scope commands, ensure the request lock is acquired before replay lookup, then acquire object locks in one documented global order.
- On a uniqueness conflict, read back the winning row and compare the complete canonical payload and actor identity. Return `replayed` only for an exact match; otherwise return a stable conflict. Do not silently treat a mismatched payload as replay.
- Add two-session PostgreSQL 17.12 tests for identical and conflicting concurrent requests, including duplicate create, submit, approval, archive, grant, and revoke.
- Document and test lock order across actor mandate, target mandate, dataset, version, and grant event. Avoid assuming PGlite concurrency behavior is equivalent to PostgreSQL's MVCC/locking behavior.

#### Disposition

The race windows above are not fixed by this review. The SQL proposals remain unchanged and proposal-only. No PGlite test, PostgreSQL 17.12 test, staging query, migration, feature flag, or deployment was run or changed in this follow-up.


### Follow-up implementation — transaction-scoped serialization keys (2026-12-26)

Source changes committed on the feature branch:

- `gis_migration_a_registry_commands_v1.sql` now defines an internal `gis_lock_command_request(workspace_id, request_id)` helper. Submit, decision, archive, grant, and revoke acquire the transaction advisory lock before checking the request replay row.
- `gis_create_dataset` now takes a separate transaction advisory lock for the natural key `(workspace_id,dataset_id)` before checking whether the dataset row exists. This covers the absent-row case that `FOR UPDATE` cannot lock.
- The scope grant/revoke proposal uses the same request-lock helper, so request UUIDs are serialized consistently across GIS command families in a workspace.
- The registry trigger function delimiter was repaired to `AS $$` after a source edit introduced a malformed delimiter; the current branch content was re-fetched and checked for the expected opening token.

#### What this changes — and what it does not prove

This is a source-level concurrency improvement, not a passing PostgreSQL test. The unique constraints remain the final integrity barrier. Before sign-off, test that a waiting command observes the committed replay row under the actual transaction isolation used by the Worker (expected READ COMMITTED); if the caller uses a transaction-wide fixed snapshot, define and test a retry/serialization-failure path rather than assuming the advisory lock refreshes its snapshot.

The helper serializes the same workspace/request UUID across command families. It does not replace full payload and actor equality checks already present in each replay branch. Two different request UUIDs competing to revoke the same grant still rely on the grant-row lock and unique revoke index; test that the losing command returns a stable documented conflict.

#### Remaining review items

1. Confirm all five command functions call the request-lock helper exactly once before replay lookup, and that the helper is executable by the SECURITY DEFINER owner but not exposed as a public RPC.
2. Confirm the dataset identity lock is taken before the create lookup and that the advisory-lock key derivation is stable across all runtime instances.
3. Document and test lock order. Current intended order is: actor mandate validation/lock, request advisory lock (or dataset-identity advisory lock for create), then object rows (dataset, target mandate, version, or grant) in a consistent documented order. Review cross-command interactions for cycles.
4. Check that the SECURITY DEFINER owner can execute the internal helper after PUBLIC EXECUTE is revoked, and verify exact role grants.
5. Run two-session tests on PostgreSQL 17.12 for duplicate and conflicting create, submit, decision, archive, grant, and revoke calls. Include READ COMMITTED and the actual Worker transaction behavior.
6. Verify malformed delimiter repair and parse all three proposal files on PostgreSQL 17.12. PGlite may be used for supported syntax/logic checks but is not a substitute for PostgreSQL 17.12 multi-session locking, RLS, role, or SECURITY DEFINER tests.

#### Current disposition

The request/dataset serialization changes are committed but **not runtime-verified**. The proposal remains non-numbered and is **not approved for staging execution, UAT activation, merge, or deployment**. No database objects, feature flags, or production resources were changed.


### Source-level regression checks added (2026-12-26)

Added `tests/unit/gis-migration-a-registry-source.test.ts` to the existing Vitest unit-test tree. It checks:

- balanced `AS $$ ... $$;` function delimiters and rejects the malformed single-dollar forms seen during editing;
- dataset natural-key advisory lock appears before the missing-row lookup;
- each of the five request-id command functions takes the shared request lock once before replay lookup;
- the internal helper is revoked from PUBLIC and is not explicitly granted as a public RPC.

A fresh source inspection counted balanced function delimiters in all three proposal files: registry schema 4/4, lifecycle commands 6/6, scope commands 2/2. No malformed single-dollar opener/closer was found in those files.

**Execution status:** the new Vitest file has been committed but has not been run in this environment. The GitHub commit status endpoint returned no status checks and the workflow-run lookup returned no runs for the test commit; this is not a passing CI result. The test is deliberately source-level only and does not prove PostgreSQL parsing, transaction concurrency, RLS, or SECURITY DEFINER behavior.


### Lock-order follow-up — cross-mandate scope operations (2026-12-26)

A second pass over the actual command bodies found an important concurrency nuance:

- Every command first calls `gis_require_registry_actor`, which locks the acting mandate row.
- `gis_grant_dataset_scope` then locks the target mandate row, followed by dataset and version rows.
- The registry insert trigger for a scope event validates/locks the actor and target mandates again (the actor lock is already held by the transaction).
- Therefore two authorized actors issuing reciprocal grants at the same time (actor A -> target B and actor B -> target A) can acquire the two mandate rows in opposite order. PostgreSQL can detect and abort one transaction with `40P01` (deadlock detected). The advisory request lock does not prevent this because the two calls use different request IDs.

This is not evidence of a data-integrity bypass: PostgreSQL's deadlock detector aborts one participant and the transaction rolls back. It is, however, a caller-visible availability/retry case that must be specified and tested. Do not treat the current lock plan as deadlock-free.

**Required before release:**
1. Decide whether to redesign mandate locking into a deterministic ordered pair lock, or explicitly support bounded retry for SQLSTATE `40P01` (and serialization failures where applicable) at the API boundary.
2. If retaining retry, retry the entire transaction with the same request ID and identical payload; never retry only the failed statement inside an aborted transaction.
3. Add a two-session PostgreSQL 17.12 test for reciprocal grants and assert exactly one successful grant per accepted request, no partial event, and deterministic replay after retry.
4. Add equivalent coverage for mandate revocation racing with grant and scope revoke.
5. Record the retry contract in the future route/service layer before mounting the commands.

No runtime route or caller retry behavior is being claimed here; these command proposals are not mounted or applied. This is an additional review blocker, not a completed fix.


### Deterministic scope mandate-pair locking implemented in proposal (2026-12-26)

The scope proposal has been revised to avoid reciprocal actor/target mandate lock inversion:

- Added internal SECURITY DEFINER helper `gis_require_registry_actor_pair(workspace_id,target_mandate_id)` to the lifecycle command proposal.
- The helper derives the actor from `staging_actor(true)`, locks the actor and target mandate rows in ascending mandate ID order using one ordered `FOR UPDATE` query, verifies the expected number of rows was locked, then revalidates the actor context.
- `gis_grant_dataset_scope` now uses this pair helper before acquiring its request advisory lock and before locking dataset/version rows.
- `gis_revoke_dataset_scope` now performs an actor-context precheck before reading grant metadata, then uses the pair helper for the actor and grant target before acquiring its request lock and locking the grant event row. It re-reads and locks the grant row after obtaining the mandate locks.
- The pair helper is revoked from PUBLIC. The scope command functions remain the only intended application entry points.

Source-level checks were extended to assert the ordered pair-lock helper, PUBLIC revocation, pair-before-request order, and authorization before the revoke grant lookup.

#### Review caveats

This is a source-level mitigation, not a proven deadlock-free system. The ordered query must be validated on PostgreSQL 17.12, and lock interactions with the existing mandate lifecycle/revocation commands still need two-session tests. In particular, test:
1. reciprocal grants A->B and B->A;
2. grant racing with mandate revocation of the target;
3. revoke racing with mandate revocation;
4. two distinct actors concurrently revoking the same grant;
5. replay of an earlier grant request after its target mandate has since become inactive.

The revoke precheck intentionally authenticates the request context before exposing grant existence; the pair helper performs the authoritative row-lock and active-actor revalidation before mutation. The scope commands are still not mounted or applied.

**Verification status:** the changed SQL and source-test files were re-fetched and inspected after commit. The Vitest test has not been executed and no PostgreSQL 17.12 session/concurrency test has run. No database objects, feature flags, staging or production resources were changed. Keep Migration A unnumbered and blocked from execution, merge, or deployment until runtime tests and Product Owner approval.


### IAM mandate-lock interaction audit (2026-12-26)

Inspected the actual existing IAM implementation on this branch, not only the GIS proposal:

- `apps/api/src/access/postgres-delegation.ts` wraps mandate mutations in a transaction and first locks the workspace row with `FOR UPDATE OF w`; only then does the callback perform renewal, role change, or mandate revocation.
- `database/postgres/0053_mandate_role_change.sql` implements role change as an insert of the replacement mandate followed by an update of the previous mandate. It does not independently lock a second mandate row in reverse order.
- `database/postgres/0055_mandate_lifecycle_audit_definer.sql` changes the revoke audit trigger to SECURITY DEFINER because the staging runtime role cannot read `access_audit`; the trigger reads the audit table but does not acquire a second mandate lock.
- The GIS scope insert guard calls `gis_assert_mandate_workspace` for actor then target, and that helper uses `FOR UPDATE`. In the scope command path, however, both actor and target mandate rows have already been locked by `gis_require_registry_actor_pair` in ascending ID order. The trigger therefore rechecks already-held locks; it does not introduce a new lock inversion for these rows.
- The existing IAM mutation path locks workspace then one target/changed mandate; the GIS pair-lock path locks mandate rows and does not subsequently request the workspace row. This avoids a direct cycle between those two paths in the inspected implementations.

A source-level regression check was added to verify the IAM wrapper's workspace-before-callback order and the GIS helper's sorted mandate pair lock.

**Remaining limits:** this is a static lock-order review. It does not prove behavior under PostgreSQL MVCC, trigger execution, foreign-key key-share locks, or all IAM routes. A PostgreSQL 17.12 two-session test is still required for reciprocal scope grants, grant/revoke overlap, role change/revoke overlap, and actor revocation while a GIS command is in flight. The Vitest source test has not yet been executed. No migration, staging mutation, feature flag, or deployment was performed.


### Mandate pair-lock acquisition made explicitly sequential (2026-12-26)

Follow-up review tightened the previous ordered-lock mitigation. The pair helper now:
1. derives the actor from the transaction-bound staging context;
2. enumerates the actor and target mandate IDs in ascending order;
3. locks each mandate row individually in a loop, in that order;
4. verifies the expected number of rows was acquired;
5. rechecks that the actor remains active and authorized.

This avoids relying on executor behavior for a multi-row `SELECT ... ORDER BY ... FOR UPDATE` after lock waits. The helper does not acquire a workspace lock, preserving separation from the existing IAM mutation path, which locks workspace before mutating one mandate. The source test now asserts the sequential loop and per-ID row lock.

This is still a design-level mitigation pending PostgreSQL 17.12 tests; it is not claimed as runtime-verified or formally deadlock-free.


### Correction: GIS mandate lock hierarchy aligned with IAM (2026-12-26)

A further lock-order review found the earlier statement that GIS did not need the workspace lock was too optimistic. IAM mandate mutations serialize by locking the workspace row first. GIS writes also reference workspace-scoped rows through foreign keys, so a mandate-first GIS lock order was not a sufficient global ordering guarantee.

The lifecycle proposal is corrected:

- `gis_require_registry_actor` now locks the workspace row first, re-reads the active owner/assistant actor after any wait, then locks and revalidates that mandate.
- `gis_require_registry_actor_pair` now follows the same workspace-first sequence, re-reads the actor after the workspace lock, then locks actor + target mandate rows one at a time in ascending ID order.
- This establishes the intended hierarchy for GIS mutations: workspace -> mandate row(s) -> request advisory lock -> GIS dataset/version/grant row(s).
- IAM's existing `postgresDelegation.mutate()` remains workspace -> mandate mutation. Thus a mandate revocation/role change and GIS scope mutation serialize at the same workspace lock before either takes a mandate lock.
- Source regression assertions now require the workspace lock to precede the sequential mandate-pair lock.

The earlier note that the GIS helper should not acquire a workspace lock is superseded by this correction. This is still a static design review, not proof of deadlock freedom. PostgreSQL 17.12 two-session tests remain mandatory, particularly with foreign-key inserts and IAM revocation/role-change overlap.


### Scope replay authorization order corrected (2026-12-26)

The scope command proposal and source assertions were updated after reviewing the target-mandate revocation behavior.

Current intended command order:

- `gis_grant_dataset_scope`: validate input -> authenticate/lock active actor through `gis_require_registry_actor` (workspace then actor mandate) -> acquire request advisory lock -> check exact request replay -> only for a new request, acquire actor/target mandate pair locks in sorted order -> validate target active and dataset/version eligibility -> insert grant event.
- `gis_revoke_dataset_scope`: validate input -> authenticate/lock active actor -> acquire request advisory lock -> check exact request replay -> only for a new request, read the referenced grant, acquire actor/target mandate pair locks in sorted order, re-read/lock the grant event, check prior revoke, then append revoke event.

This separates replay authorization from target mandate eligibility: an authorized actor can receive the prior result when the target mandate has since become inactive, while a revoked actor cannot replay because actor authentication happens before the request replay lookup.

The source regression assertion was updated to require actor -> request lock -> replay lookup -> target pair lock for both scope commands.

**Verification boundary:** commits `d0965b3` and `5bc856c` contain this change and assertion update. These are code/source changes only. Vitest/PGlite and PostgreSQL 17.12 execution have not been performed; do not describe the tests as passing. No migration was applied and no staging/production resources were modified.


### CI verification checkpoint — 2026-12-26

The GitHub Actions workflow `GIS Migration A tests` completed successfully for branch `feat/gis-01-jakarta-foundation` at commit `72f4bb3516352c306df9afaa8804a7c7d0e6f65d` (run `51859096729`). The `postgres-proposal-tests` job completed successfully, including locked dependency installation and the Vitest command covering:

- `tests/unit/gis-migration-a-registry-source.test.ts`
- `tests/unit/postgres-gis-migration-a.test.ts`

This confirms the repository's current source-level regression suite and PGlite integration suite pass at that commit. It does **not** establish PostgreSQL 17.12 runtime compatibility, two-session concurrency behavior, effective Hyperdrive-role RLS/ACL behavior, or production readiness.

Current disposition remains unchanged: all SQL files are proposal-only and non-numbered; no staging or production migration, feature-flag change, import, or deployment is authorized by this CI result. PostgreSQL 17.12 disposable-database tests and Product Owner approval remain release gates.

CI run: https://github.com/tilusolusindo-code/ayn-office/actions/runs/51859096729


### Free-tier static review checkpoint — 2026-12-26

The Product Owner selected the no-cost path. No Supabase development branch was created. The quoted branch compute cost was US$0.01344/hour, so PostgreSQL 17.12 two-session testing remains blocked unless a genuinely free disposable environment becomes available or a separately approved cost is provided.

A further source review of the three proposal SQL files identified two authorization semantics that must remain explicit in the API/UI contract and acceptance tests:

1. **Registry metadata visibility is workspace-wide for owner/assistant.** The four SELECT policies in the registry schema proposal authorize owner/assistant mandates within the workspace to read dataset metadata, versions, decisions, and scope-event history. They do not consult the dataset-scope event stream. This may be appropriate for registry administration, but it is not evidence that every such mandate has permission to consume the underlying dataset in map layers or analytics. Any future data-serving query/API must independently enforce active dataset scope; registry SELECT must not be reused as a data-access authorization check.
2. **The only grant currently implemented is all_features.** The grant command writes scope_kind='all_features' with an empty feature-code array. feature_allowlist is not exposed until a validated feature-code inventory exists. API responses and UI must not imply per-region/per-feature authorization. If the product requires district-level or electoral-feature restrictions, that is a separate schema/command design and approval gate.

Additional source checks confirmed:

- gis_lock_command_request uses a transaction-scoped advisory lock keyed by workspace and request UUID; its PUBLIC execute privilege is revoked by the command proposal.
- gis_create_dataset uses a separate advisory lock on the workspace + dataset natural key because a missing row cannot be row-locked; replay is based on exact immutable metadata and creator mandate.
- Version submission serializes on the dataset row and checks archived state before inserting immutable version/decision events.
- Scope grant requires an approved-for-UAT version and an active target mandate; revoke appends a linked event rather than mutating the grant.

These are static source observations only. They do not prove effective privileges under the deployed runtime role, runtime RLS behavior, PostgreSQL lock behavior, or the absence of races. Keep all proposals non-numbered and unapplied. No staging/production resource was changed.

### Free-path next work

Continue with source-level contract and route review without provisioning infrastructure: trace every GIS read route to ensure data reads are scope-checked separately from metadata registry reads; verify no map/analytics endpoint treats all_features as region-specific; and add source regression assertions for these authorization boundaries. Revisit PostgreSQL 17.12 runtime tests only if a no-cost disposable environment is available.
