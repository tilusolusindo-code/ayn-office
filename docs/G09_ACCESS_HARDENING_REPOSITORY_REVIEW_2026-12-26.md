# G09 Access Hardening — Repository Review and Implementation Plan

Date: 2026-12-26
Base: `9bf4b1b66296dc3555f9e23e4649a07c0cc72e5a` (GIS PR #63 merge)
Branch: `security/g09-access-hardening-review-20261226`
Status: repository-only remediation draft added in migration 0058 with a focused regression-test update. Not executed; no staging data, feature flags, or deployments changed.

## Scope

Follow-up to `docs/GIS_G09_ACCESS_AUDIT_ADDENDUM_2026-12-26.md`. This review traced the database audit and notification paths in the dedicated PostgreSQL staging application. The review is deliberately separate from GIS geometry and does not alter the G01–G09 blueprint.

## Source files inspected

- `apps/api/src/postgres-staging.ts`
- `apps/api/src/postgres/request-scope.ts`
- `apps/api/src/access/postgres-sessions.ts`
- `apps/api/src/access/postgres-password.ts`
- `apps/api/src/access/postgres-notifications.ts`
- `apps/api/src/access/postgres-delegation.ts`
- `apps/api/src/access/notification-routes.ts`

## Verified application data paths

### Session and password audit writers

`postgresSessions.startSession()` inserts a session and an `access_audit` row in one CTE statement. `revokeSession()` updates the session and inserts its audit row in one statement.

`postgresPasswords.login()` creates a session and a `session.started.password` audit row in one CTE statement. `issueSetupToken()` creates a password setup token and `password.link.issued` audit row in one statement. `redeemSetupToken()` consumes the token, updates credentials, revokes sessions, and inserts `password.set` audit in one statement.

These paths currently write directly to `access_audit`; they are not all routed through a dedicated audit command function. Their atomicity is useful and must be preserved during migration.

### Delegation and role-change path

`postgresDelegation.changeRole()` executes `ayn_office.change_mandate_role(...)` inside the existing workspace-locked transaction. The `parent` CTE checks session hash, subject, email, expiry, and selected mandate before the command is called. The repository request scope sets transaction-local `ayn.subject`, `ayn.session_token`, and `ayn.mandate`.

This confirms application-layer session and workspace checks in this path. It does not remove the database-level inconsistency: the SECURITY DEFINER function itself compares the owner mandate subject to `ayn.subject` and does not call `verified_staging_subject()`. Preserve the API checks, but make the database command independently validate the session context so a direct permitted database caller cannot rely on a caller-set subject GUC alone.

### Notification read and mark-read path

`postgresNotifications.list()` constructs a verified viewer CTE from session hash, subject, email, session expiry/revocation, and active mandate existence. The access-notification rows are filtered by recipient subject and mandate/workspace visibility. `markRead()` repeats the viewer CTE and recipient filter for each notification family before updating `read_at`.

The HTTP repository path therefore has recipient checks. The database policies inspected separately remain broader than the API predicate, so direct SQL under the IAM role does not receive equivalent recipient isolation. The remediation should tighten the database boundary without breaking the existing API read path or the task/comment/approval notification families.

## Findings and required changes

### A. Audit writes need a controlled database boundary

Current direct writers:
- session start and revoke in `postgres-sessions.ts`;
- password login, setup-link issue, and password redemption in `postgres-password.ts`;
- role change command and lifecycle trigger paths.

The staging IAM role's broad INSERT ability on `access_audit` means application-role SQL can create arbitrary action rows. Because the lifecycle trigger uses the existence of a `mandate.role_changed` row to suppress a duplicate revoke audit, a caller-writable row can undermine the evidentiary value of the audit chain.

Required implementation:
1. Introduce narrow SECURITY DEFINER command functions only for the atomic workflows that need elevated insert privileges.
2. Validate session/actor context inside each command; use fixed search_path, explicit owner, PUBLIC EXECUTE revoked, and exact role grants.
3. Make the role-change/revoke audit relationship cryptographically or transactionally attributable to the trusted command path; do not accept a matching free-form audit row as proof.
4. Migrate every direct writer before removing IAM INSERT.
5. Keep append-only semantics and preserve existing atomicity/idempotency.

Do not implement this as a simple REVOKE: it would break the currently inspected session/password writers.

### B. Role-change command must verify session independently

The current `change_mandate_role()` body performs ownership, hierarchy, workspace, expected-role, delegation-rule, child, and expiry checks. Its identity predicate is still only the transaction-local subject GUC.

Required implementation:
1. Call `verified_staging_subject()` (or an equivalent narrowly scoped verifier) and require its result to equal the actor mandate subject.
2. Require the selected mandate context to match the target owner mandate where the API contract expects that binding.
3. Preserve the existing API-side parent CTE and workspace lock.
4. Test missing token, malformed token, wrong subject, wrong mandate, expired session, revoked session, and valid owner session.

### C. Notification recipient isolation must exist in SQL policies too

The API query already filters recipients, but the IAM RLS policies inspected on `access_notifications` permit broad SELECT/INSERT predicates.

Required implementation:
1. Replace broad policies with fail-closed recipient-aware policies based on the verified session subject and current active mandate context.
2. Ensure mark-read only updates the recipient's own notification and only the `read_at` field.
3. Keep trigger inserts working through a trusted controlled path; test trigger execution under the exact application role and SECURITY INVOKER semantics.
4. Test direct SELECT, INSERT, and UPDATE attempts across two identities, including forged notification recipient, foreign mandate, revoked mandate, and stale session.

The same policy review must cover `visible_team_task_notifications`, `visible_team_comment_notifications`, and `visible_approval_notifications` rather than assuming their view definitions or grants match.

## Implementation order

1. Inventory all `access_audit` writers, triggers, grants, RLS policies, and dependent tests across the repository and migration history.
2. Design command functions and audit event invariants; include the lifecycle suppression case and transaction concurrency.
3. Implement and test the role-change verifier change independently.
4. Implement controlled audit writers and migrate session/password paths without changing their external repository contracts.
5. Tighten notification RLS and test trigger + API behavior using two distinct identities.
6. Run PostgreSQL 17.12 integration tests with the exact Hyperdrive IAM role, plus API regression tests.
7. Only after passing tests, request explicit Product Owner approval for a separate staging migration and backup/rollback plan.

## Required tests before any staging SQL

- A forged `mandate.role_changed` insert cannot suppress a genuine `mandate.revoked` audit event.
- A normal role change creates the intended role-change event and does not create a duplicate revoke event.
- A direct IAM caller cannot create arbitrary `access_audit` actions.
- Session start/revoke and password login/setup/redeem continue to write exactly one expected audit event atomically.
- The role-change function rejects absent, malformed, expired, revoked, wrong-subject, and wrong-mandate session context.
- Identity A cannot select or mark-read Identity B's access, task, comment, or approval notification through direct SQL or API.
- Notification trigger inserts succeed only through the intended trusted execution path.
- Concurrent revoke/role-change operations serialize and produce deterministic audit history.
- PUBLIC, anon, and authenticated cannot execute privileged command functions.

## Disposition

**No code patch or database migration is included in this commit.** The source review identifies where the changes belong and the order required to avoid breaking session/password flows or weakening audit history. The next implementation commit should be a narrow IAM/G09 change with tests, not a GIS geometry change.

GIS remains not ready for staging UAT until G09, the operational registry/API, and the official data gates are complete. Production remains NO-GO.


## Follow-up source inspection: audit writer dependency map (2026-12-26)

The API currently writes directly to `ayn_office.access_audit` from these PostgreSQL paths:

- `apps/api/src/access/postgres-sessions.ts`: `session.started` and `session.revoked`.
- `apps/api/src/access/postgres-password.ts`: `session.started.password`, `password.link.issued`, and `password.set`.
- `apps/api/src/access/postgres-delegation.ts`: delegation/invitation audit events are primarily emitted by database triggers around mutations; verify each trigger path before changing grants.

The password and session repositories run through the scoped request client, but their audit CTEs are still direct table INSERTs. Therefore, revoking IAM INSERT on `access_audit` now would break session creation/revocation and password setup/login flows. A safe least-privilege change requires replacing those CTE writes with narrowly scoped database command functions, preserving the existing atomicity and response behavior, then adding regression coverage for all five event types. This is intentionally not attempted as a blanket grant revocation.

The latest draft migration's audit trigger function delimiter was corrected in commit `5b0dac2`. This is a source edit only; it has not been executed by PostgreSQL. Do not infer migration validity or test success from the GitHub commit.

## Current stop condition

Do not revoke `access_audit` INSERT yet. First implement and test the session/password command-function boundary, then test both identities against notification SELECT/UPDATE and test that a fabricated `mandate.role_changed` row cannot suppress a genuine `mandate.revoked` audit. Only after PGlite and PostgreSQL 17.12 validation should a staging migration be considered.
