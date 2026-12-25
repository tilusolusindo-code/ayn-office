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
