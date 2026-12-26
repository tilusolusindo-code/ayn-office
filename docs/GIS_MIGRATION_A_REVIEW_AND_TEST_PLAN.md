# GIS Migration A — Review and Test Plan

Status: proposal only; no SQL executed.
Companion: `database/postgres/proposals/gis_migration_a_registry.sql`

## What Migration A introduces

- Workspace-owned dataset registry, separating BIG administrative boundaries from KPU electoral districts.
- Immutable version identity and source provenance fields.
- Append-only decision records.
- Explicit mandate-to-dataset-version scope records.
- RLS-enabled tables with read-only grants to the existing staging IAM role.

It deliberately does not introduce geometry storage, PostGIS dependency, official import, publish/activation, replay, aggregates, or individual voter data.

## Preconditions to verify before approval

1. Confirm the migration runner's expected naming/ledger convention and backup point.
2. Confirm the existing staging role's SELECT and INSERT/function privileges match the proposal's least-privilege assumptions.
3. Confirm all referenced parent keys and identity columns are unique and have compatible types.
4. Confirm staging_actor() returns the columns used by the RLS policies under the Hyperdrive application role.
5. Confirm the application role cannot bypass RLS and is not table owner.
6. Review whether all GIS metadata should be visible to all owner/assistant mandates in a workspace, or only to mandates explicitly granted a dataset scope. The initial SQL uses owner/assistant workspace visibility for registry metadata; this is a deliberate review point, not a final authorization claim.

## Required database tests (isolated transaction / disposable test database)

### Constraints
- Accept BIG + administrative_boundary.
- Accept KPU + electoral_district_boundary.
- Reject BIG + electoral_district_boundary.
- Reject KPU + administrative_boundary.
- Reject invalid Jakarta jurisdiction key.
- Reject invalid SHA-256, invalid period, invalid version status.
- Require election year and electoral level together.
- Reject empty feature allow-list and non-empty all_features list.
- Reject revoked_at earlier than granted_at.

### Authorization
- Owner and assistant can read permitted workspace metadata.
- Event-scoped and division-scoped mandates cannot read registry metadata.
- A mandate from another workspace cannot read rows from this workspace.
- Direct SQL as the application role cannot insert/update/delete any proposed registry row.
- A caller cannot infer or read another mandate's scope grant.
- RLS is tested under the exact database role used by the Worker, not a privileged migration/admin connection.

### Append-only and lifecycle
- A version is not edited in place after review submission; subsequent revisions use a new version id.
- Decision history is append-only for application roles.
- Archive does not delete versions or decisions.
- approved_for_uat is not an official activation state.
- No mutation path is available until the separate API command functions and their role checks are reviewed.

## Known gap before API implementation

The SQL is a first schema proposal, not yet a production-grade immutable store:
- It has no append-only trigger/function yet.
- It has no atomic submit/review/archive command functions.
- It has no mandate scope grant/revoke API.
- It has no geometry/feature table.
- It does not certify source licensing or official authority.
- It does not implement Dapil feature-code validation against an imported KPU artifact.

These are explicit follow-up tasks; do not treat this proposal as ready to apply until they are resolved and reviewed.

## Approval boundary

No migration should be run on staging until the Product Owner approves the final SQL and the backup/rollback plan. Approval of this document alone is not approval to execute SQL.


## Operator-provided staging preflight results (2026-12-25)

The following checks have now been run in the staging SQL Editor:

- PostGIS and postgis_topology are absent.
- The examined GIS, Agenda, PORA, and Campaign Register schema has no geometry/geography or validated Jakarta boundary columns.
- The staging GIS catalog is still synthetic (three catalog IDs); GIS observations and Campaign Register binding rows are empty.
- GIS observation and Campaign Register tables have RLS enabled. Their examined policies are SELECT-only; write paths are mediated by controlled functions/routes where applicable.
- `staging_confirm_campaign_entry_catalog(...)` is SECURITY DEFINER, owned by postgres, with fixed search_path. Its ACL grants EXECUTE only to `ayn_staging_iam_agenda` and `postgres`; PUBLIC, anon, and authenticated do not have EXECUTE. No grant option is present.

These results narrow the review but do not replace the required tests under the exact Hyperdrive application role. In particular, a privileged SQL Editor result does not prove the runtime role's BYPASSRLS attribute or effective policy behavior.

## Additional proposal blockers from schema review

Before Migration A can be considered executable, verify workspace consistency for every mandate reference. The current proposal has several single-column foreign keys to `mandates(id)`; these do not independently guarantee that a mandate belongs to the same workspace as the referencing GIS row. Also verify that decision actor subject matches the mandate subject, and add database-enforced append-only and atomic lifecycle behavior. Do not infer composite uniqueness or alter IAM to accommodate the proposal.

The standard API entrypoint and the dedicated PostgreSQL staging entrypoint are distinct. The latter is `apps/api/src/postgres-staging.ts`, selected by `apps/postgres-staging/worker-config.ts`; it mounts the GIS routes behind the documented staging gates. Confirm the live deployed commit and effective gate values separately before any UAT assertion.


## Exact IAM key/constraint inspection (operator-provided staging result, 2026-12-25)

The staging constraint inventory confirms:

- `workspaces(id)` is the workspace primary key.
- `identities(subject)` is the identity primary key; `identities(email)` is unique.
- `mandates(id)` is the mandate primary key. There is no declared unique key on `(id, workspace_id)` or `(id, workspace_id, subject)`.
- `mandates.subject` references `identities(subject)`.
- `mandates.workspace_id` references `workspaces(id)`.
- Event scope is enforced by the composite FK `mandates(workspace_id,event_id) -> access_events(workspace_id,id)`.
- Division scope is enforced by the composite FK `mandates(workspace_id,event_id,division_id) -> access_divisions(workspace_id,event_id,id)`.
- `mandates.parent_id` references `mandates(id)`.

### Consequence for the current registry proposal

The proposal's simple mandate FKs validate that a mandate exists, but do not by themselves assert that it belongs to the same workspace as the GIS row. The proposal also stores decision `actor_subject` separately from `actor_mandate_id`, but its FKs do not prove that both identify the same person.

Do not invent a composite FK to `mandates(id,workspace_id)`: the exact staging schema has no matching UNIQUE constraint. A revision must explicitly choose and test one of these database-enforced designs:
1. Add a redundant candidate-key constraint on the existing mandate identity/workspace tuple, then use composite FKs; or
2. Keep the existing IAM keys untouched and use carefully designed database trigger/command validation for workspace and subject consistency, with concurrency and mutation tests.

The choice is a migration design decision, not something to execute automatically. Do not alter the IAM model or apply either option without Product Owner approval.

The proposal also currently creates registry/version/decision/scope tables with read-only policies but no write command lifecycle. It must not be presented as a complete operational dataset registry until append-only protection, actor validation, atomic state transitions, scope grant/revoke commands, and exact runtime grants are implemented and tested.


## V2 schema proposal review checkpoint (2026-12-25)

A separate non-numbered draft has been added at `database/postgres/proposals/gis_migration_a_registry_v2.sql`. It is explicitly not in the migration runner and must not be executed.

V2 improves the first proposal by:
- removing mutable version status and representing lifecycle through decision events;
- replacing mutable scope revocation timestamps with append-only grant/revoke events;
- making dataset/version/decision/scope records immutable through database triggers;
- validating actor mandate, actor subject, and workspace in database insert guards without assuming a nonexistent composite unique key on mandates;
- keeping direct application writes ungranted and leaving lifecycle/scope commands unexposed;
- explicitly keeping feature allowlist grants disabled until a validated feature-code inventory exists.

### Static review blockers (still open)

- Lifecycle command functions are not implemented; this is currently a protected schema skeleton, not an operational registry.
- Scope grant/revoke command functions are not implemented.
- Need per-table trigger tests, including selected mandate mismatch, actor-subject mismatch, target mandate cross-workspace, and owner/assistant scope.
- Need disposable PostgreSQL 17.12 execution tests for DDL, RLS, trigger behavior, SECURITY DEFINER ownership, ACLs, and rollback.
- Need verify that all function owners and role grants match the actual migration execution role.
- Need validate lock order and concurrent revocation semantics in command functions before adding them.
- No staging SQL execution or deployment has been authorized or performed.

Do not assign a numbered migration until all blockers are closed and the Product Owner approves a staging change window.


## Controlled lifecycle command proposal checkpoint (2026-12-25)

A separate command-function draft is now present at `database/postgres/proposals/gis_migration_a_registry_commands_v1.sql`. It is dependent on the V2 registry schema proposal and is not executable as a standalone migration.

Draft commands:
- `gis_create_dataset`
- `gis_submit_dataset_version`
- `gis_decide_dataset_version` (return, approve_for_uat, reject)
- `gis_archive_dataset`

All commands derive actor identity from `staging_actor(true)`, require an unscoped owner/assistant in the target workspace, and are SECURITY DEFINER with fixed search_path. Direct table INSERT grants remain absent. Approval requires the source/license/attribution/checksum/CRS/topology/feature-code evidence set.

### Required static-review corrections before test execution

1. Submit-request replay currently compares the request identity, actor, reason and version identifiers but must compare every immutable version input (source release, validity, CRS, format, feature count, checksums, evidence references and election metadata). A reused request UUID with a different payload must always conflict.
2. Decision ordering uses timestamp plus UUID tie-break. Replace this with a deterministic per-version sequence/ordering invariant or an equivalent serialized event-order mechanism; UUID ordering is not chronological.
3. Verify PostgreSQL composite-record behavior and every trigger branch; ensure the guard rejects no actor row without relying on an unassigned record.
4. Confirm command-function owner and nested function EXECUTE privileges in the exact migration execution context.
5. Verify the Worker sets `ayn.subject`, `ayn.session_token`, and `ayn.mandate` transaction-locally on the same connection before invoking commands.
6. Add disposable PostgreSQL 17.12 tests for replay conflict, concurrent decisions/archive, mandate revoke races, cross-workspace targets, role scope, RLS and rollback.

No SQL proposal has been executed. The command draft is not approved for staging, and route flags remain unchanged.


## Lifecycle hardening + scope command checkpoint (2026-12-25)

Two proposal files were revised/added:
- `database/postgres/proposals/gis_migration_a_registry_v2.sql` — decision records now include explicit `decision_no` and canonical `request_payload`; a per-version unique decision sequence index prevents duplicate sequence numbers; insert guard uses an explicit boolean rather than reading an unassigned PL/pgSQL record.
- `database/postgres/proposals/gis_migration_a_registry_commands_v1.sql` — actor helper now locks the selected mandate row and revalidates `staging_actor(true)` after lock; submission replay compares all supplied immutable version fields; decisions use explicit sequence number rather than timestamp/UUID ordering.
- `database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql` — draft append-only grant/revoke commands, limited to `all_features`; feature allowlists remain disabled pending validated feature-code inventory.

### Important unresolved blockers discovered during review

1. The current V2 decision CHECK constraint permits only submitted sequence 1 and a single terminal decision sequence 2. The `returned` action is currently treated as terminal in command logic. If the intended lifecycle requires resubmitting the same version after return, the schema/command design must be expanded; current draft instead requires a new immutable version for corrections.
2. The decision command draft must persist and compare the exact request payload for every action. Verify that request replay behavior is identical for every function and concurrent duplicate requests serialize cleanly.
3. The current scope command has an unused `p_event_id` input and must be simplified or tied to a meaningful caller request/event contract before use.
4. Scope grant locks the target mandate before dataset/version, while the registry actor helper locks the caller mandate first. This is a lock-order inconsistency; establish one global lock order and test deadlock scenarios before accepting these functions.
5. Revoke must serialize concurrent revocations and verify the grant belongs to the same workspace; the append-only unique request constraint alone does not guarantee one revoke per grant.
6. `gis_registry_insert_guard` and the `gis_assert_*` helpers are SECURITY DEFINER. Their owner, nested EXECUTE privileges, effective role membership, and direct-insert restrictions require exact ACL verification.
7. No PostgreSQL disposable test environment has been run from this workspace. The drafts remain unverified SQL proposals.

No staging SQL has been executed. No feature flag, deployment, or production setting has been changed.


## Branch/PR checkpoint after proposal updates (2026-12-25)

GitHub compare reports `feat/gis-01-jakarta-foundation` is 142 commits ahead of `main`, 0 behind at this checkpoint. PR #63 remains OPEN and DRAFT. This is materially different from the earlier handoff's 9-commit estimate; use the current compare result, not the stale count. The compare includes substantial non-GIS changes already present on this branch, so do not merge PR #63 solely because the GIS proposal files are ready. Review the full PR diff and establish the intended release boundary first.

Current GIS proposal status:
- Registry V2, lifecycle command draft, and scope command draft are present.
- They remain non-numbered proposals.
- No database execution, deployment, feature-flag change, or production change has occurred.


## Follow-up static review checkpoint (2026-12-26)

The proposal files were re-read after the prior checkpoint. Two concrete SQL defects were corrected:
- The V2 generic trigger function's dollar-quoted PL/pgSQL body now has a proper `DECLARE` section and closing delimiter; the mandate consistency helper now takes a row-level `FOR UPDATE` lock.
- Scope grant/revoke now persist the caller-supplied event UUID and compare it during idempotent request replay.

### Remaining blockers — do not execute

1. **No PostgreSQL parser/runtime is available in this workspace.** `psql`, `postgres`, Docker, and `pglast` were not available, so no syntax or behavioral test is claimed.
2. **Concurrent replay is not fully idempotent.** Two simultaneous calls with the same request UUID may still cause one transaction to receive a unique-constraint error rather than returning the original result. This must be handled deliberately and tested for create, submit, decide, archive, grant, and revoke.
3. **Scope revoke concurrency is safe-fail, not replay-safe.** A second concurrent revoke may see the existing revoke and error; verify desired API behavior and add deterministic replay handling.
4. **Decision lifecycle is intentionally strict:** a version can be submitted once and then receive exactly one terminal decision (returned, approved_for_uat, or rejected). A correction after return/rejection must use a new version ID. If product workflow expects resubmission of the same version, redesign the event model before implementation.
5. **Authorization scope remains broader for registry metadata:** RLS read policies allow owner/assistant mandates across the workspace. They do not yet restrict dataset metadata visibility to explicit per-dataset scope grants. Confirm this policy against the AYN access blueprint before implementation.
6. **Scope lock order and revocation semantics still need concurrency tests.** Exercise grant/revoke while target mandate is revoked, and prove that a completed revoke prevents subsequent scope use in the consuming API.
7. **SECURITY DEFINER and trigger ownership/ACLs remain unverified** under the exact migration role and Hyperdrive application role. The current grants are proposal assumptions only.
8. **The generic insert trigger still needs negative tests for all four table branches**, including workspace mismatch, subject mismatch, wrong selected mandate, and non-owner/assistant mandate.

No PostgreSQL tests, migrations, staging changes, feature-flag changes, Worker deployments, or production changes have been performed.

## CI follow-up — 2026-12-26

- GitHub Actions run `51858489582` on commit `12c10f6` completed with 18/19 tests passing.
- The remaining assertion is the expected fail-closed result for a new scope grant after the target mandate is revoked (`42501`). The test query wrapper had hidden the database error code under `Error.cause`, so the assertion could not see it.
- Commit `3282343` preserves the underlying database error code on the diagnostic wrapper. This is a test-harness correction; it does not weaken or change authorization behavior.
- The latest commit still requires a fresh CI run before the PGlite test can be called green.
- PGlite coverage is not a substitute for PostgreSQL 17.12 integration tests. Before any staging migration, run real PostgreSQL tests for two-session lock ordering, replay races, RLS, SECURITY DEFINER ownership/ACLs, and the staging request-scope integration.
- No migration has been applied to staging or production. PR #63 remains draft; production remains NO-GO.


## Supabase environment discovery and CI checkpoint — 2026-12-26

### Current environment facts (read-only account inspection)

- AYN Office project `nscbitmsewmixfcojaka` is `ACTIVE_HEALTHY`, region `ap-southeast-1`, PostgreSQL `17.12.0.010` (GA).
- Its migration history currently ends at `ayn_0057_passive_archive_hold_reseal` (version `20261225100340`). No GIS Migration A proposal is present in the applied migration history.
- The AYN Office project currently has no Supabase development branches. No disposable PostgreSQL 17.12 branch is available for concurrency testing.
- The separate `ayn-office-private-storage` project is also PostgreSQL 17.12, but it is not a disposable GIS test database and must not be repurposed for these tests.
- No database branch was created and no SQL was executed as part of this inspection.

### Verified CI checkpoint

GitHub Actions run `51859096729` for commit `72f4bb3516352c306df9afaa8804a7c7d0e6f65d` completed successfully. The workflow's PGlite/source regression suite passed. The subsequent documentation-only commit `b78aa9dbdd8ce809e61a302b7a4ce54ca88dcd0a` records that checkpoint; the successful run is attached to the parent code commit, not the documentation commit.

### Superseding status and release gate

This checkpoint supersedes earlier statements in this document that the proposal test suite had no passing CI result. It does not supersede any PostgreSQL runtime blocker. PGlite success is not PostgreSQL 17.12 two-session concurrency, RLS, or SECURITY DEFINER verification.

A Supabase development branch may incur hourly compute charges. Do not create one until the quoted cost is known and the Product Owner explicitly approves it. Until then, continue source review and local CI only. Keep Migration A non-numbered and proposal-only; no staging migration, feature flag, Worker deployment, import, PR merge, or production change is authorized.
