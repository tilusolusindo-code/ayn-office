# GIS Registry V3 — Static Review Snapshot

Date: 2026-12-26  
Branch: `feat/gis-registry-v3-implementation-20261226`  
Status: **NOT READY TO MERGE OR APPLY**. Proposal-only; no staging or production changes.

## Verified implementation and acceptance

- Dataset identity and version provenance are immutable; evidence is bound to a specific dataset version.
- Decision stream is append-only. A version has one submission and one terminal decision.
- Resubmission model: a returned/rejected version is never edited or resubmitted in place. Corrections create a new `version_id` under the same dataset, preserving the previous version, evidence, and decision history.
- Submission rejects a second unresolved version for the same dataset.
- Approval requires the complete eight-kind evidence set, exact evidence ID/kind binding, checksum match to the artifact, license URL match, metadata URL match, and a captured permission artifact checksum.
- Archival is blocked while any version remains unresolved; submission after archival is rejected.
- Scope grant/revoke commands use the V3 actor-pair helper, which locks actor and target mandates in deterministic ID order and revalidates the actor after locking.
- Direct application table writes remain revoked; application reads are RLS-protected; command functions are explicitly granted.

## Latest CI evidence

Current PR head: `2f7f71903e1ec95e4c9d0eb1dfde52d4f85b44cf`  
PR #73: https://github.com/tilusolusindo-code/ayn-office/pull/73

| Gate | Result |
|---|---|
| PostgreSQL 17.12 clean install of synthetic IAM prerequisites + V3 proposal SQL | Pass — push run `51938144157`, PR run `51938151158` |
| GIS Registry V3 contract tests | Pass — same push and PR runs |
| Negative ACL/RLS smoke: fail-closed reads, no direct writes, private helper EXECUTE denied, no app-role BYPASSRLS/superuser | Pass in earlier isolated run `51934640709` |
| Positive authenticated-session RLS, cross-workspace isolation, Worker create command, create replay and changed-payload rejection | Pass — isolated runs `51935515349` / `51935518726` |
| Full lifecycle: create, submit, pending archive rejection, evidence capture, incomplete/misbound evidence rejection, approval, late-evidence rejection, archive/replay, post-archive submit rejection | Pass — included in current PostgreSQL acceptance workflow |
| Returned version followed by corrected submission using a new version ID | Pass — lifecycle fixture asserts the prior version remains immutable and the new version can be submitted |
| Two-session create race and submit replay race | Pass — current concurrency runner |
| Archive racing with unresolved submission | Pass — current concurrency runner confirms archive is blocked |
| Evidence/decision replay and changed-payload UUID reuse coverage | Incomplete |
| Scope grant/revoke concurrency and replay matrix | Incomplete |
| SECURITY DEFINER owner, owner role attributes, table ownership, inherited grants, FORCE RLS behavior | **Fail / design blocker:** CI owner is superuser `postgres`; GIS RLS is enabled but not forced, and policies do not cover a least-privilege function owner |
| Exact live integration schema/session-context compatibility | Requires review; synthetic CI is not proof of deployed staging compatibility |
| Legal permission evidence review for intended reuse operations | Human/legal review required |

## Remaining blockers

1. **SECURITY DEFINER trust boundary (confirmed blocker):** proposal SQL is installed by PostgreSQL CI superuser `postgres`; functions created without explicit ownership therefore inherit that owner in this acceptance environment. The five GIS tables enable RLS but do not use `FORCE ROW LEVEL SECURITY`, and their read policies target only `ayn_staging_iam_agenda`. The SECURITY DEFINER commands and insert triggers therefore currently execute in a superuser-owned context in CI, bypassing the intended RLS boundary. This is a material security gap, not just missing evidence. Before merge, design a dedicated NOLOGIN/NOSUPERUSER/NOBYPASSRLS function-owner role and least-privilege grants; decide table ownership/FORCE RLS and narrowly scoped policies for the function owner; then prove commands and triggers still work while cross-workspace access and direct writes fail. Do not assign ownership blindly.
2. **Scope command concurrency:** current scope proposal has no two-connection acceptance tests. Add tests for duplicate concurrent revoke, grant-vs-archive, target mandate revocation while a command waits, grant/revoke replay, and request replay/payload mismatch.
3. **Idempotency coverage:** add replay and changed-payload request-ID reuse tests for evidence and decision commands, including actor identity binding.
4. **Integration compatibility (static comparison started):** integration migration `0009_staging_iam_agenda_role.sql` defines `ayn_staging_iam_agenda` as `NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`; migration `0022_staging_request_scope.sql` defines `verified_staging_subject()` and `staging_actor(boolean)` and grants their EXECUTE to that role. `staging_actor(true)` resolves the selected active mandate from the verified session subject. The GIS actor helper additionally takes a workspace row lock and mandate row lock. Remaining gap: the exact integration DDL has broad role-level SELECT policies on several IAM tables and update-lock semantics; validate the GIS helper's SELECT FOR UPDATE privileges/policies and concurrency behavior in disposable PostgreSQL, and confirm actual function owner/ACL after role setup. Static source comparison is not proof of deployed staging state.
5. **Permission evidence:** a checksum proves file identity, not legal authority. A human reviewer must verify that the captured permission actually authorizes each intended operation, including download, storage, transformation, redistribution, and commercial use where selected.

## Least-privilege function-owner implementation plan

Do not solve the superuser-owner finding by running `ALTER FUNCTION ... OWNER TO` alone. The function owner is not a table owner, so RLS applies to its queries. The current GIS policies target only `ayn_staging_iam_agenda`; simply transferring ownership would likely break commands or tempt a broad RLS bypass.

Required isolated-CI implementation sequence:

1. Create `ayn_gis_registry_definer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`.
2. Grant only required schema usage and narrowly scoped table privileges for the GIS command/trigger call graph; include the exact `workspaces` and `mandates` row-lock privileges and the minimum IAM view/function access needed by `staging_actor(true)`.
3. Add explicit, workspace-bound RLS policies for this non-login role. Policies must derive workspace authorization from the verified session context, not from caller-supplied workspace IDs alone. Do not use `BYPASSRLS`, superuser, table ownership, or an unconditional policy.
4. Transfer ownership of every GIS `SECURITY DEFINER` command, helper, and trigger function to this role. Revoke temporary schema CREATE privilege after ownership transfer.
5. Assert owner role attributes, function owners, function EXECUTE ACLs, role memberships, table privileges, and RLS policy presence in CI.
6. Run positive command/lifecycle tests and negative cross-workspace/direct-write tests after the ownership transfer. Also test trigger execution under the new owner.
7. Decide whether `FORCE ROW LEVEL SECURITY` is required for GIS tables after verifying all table-owner and trigger paths; do not enable it blindly.

The exact IAM call graph matters: `staging_actor(true)` reads `active_mandates`, which depends on verified subject/session context. Existing integration migrations grant the application role broad IAM SELECT policies, but those policies do not automatically apply to the new definer role. The new role needs its own narrow read path or a separately audited helper. This is why the ownership fix must be implemented and tested as a coherent package.

## SECURITY DEFINER inventory and privilege dependencies

Static source inventory across the three proposal SQL files identifies these functions as SECURITY DEFINER and therefore in scope for explicit owner/ACL assertions:

| File | Functions |
|---|---|
| `gis_registry_v3_schema.sql` | `gis_assert_mandate_workspace(text,text,text)`, `gis_registry_insert_guard()` |
| `gis_registry_v3_commands.sql` | `gis_require_registry_actor(text)`, `gis_lock_command_request(text,uuid)`, `gis_create_dataset(...)`, `gis_submit_dataset_version(...)`, `gis_record_dataset_version_evidence(...)`, `gis_decide_dataset_version(...)`, `gis_archive_dataset(...)`, `gis_require_registry_actor_pair(text,text)` |
| `gis_migration_a_registry_scope_commands_v1.sql` | `gis_grant_dataset_scope(...)`, `gis_revoke_dataset_scope(...)` |

`gis_reject_history_mutation()` is a normal invoker-context trigger function, not SECURITY DEFINER; do not accidentally include it in the definer-owner transfer list. It still needs an explicit function ACL review.

### Required privilege call graph for the dedicated owner

- Registry actor helper: calls `staging_actor(true)`, reads the selected workspace, and locks `workspaces` and `mandates` rows.
- Actor-pair helper: reads `staging_actor(true)`, locks actor and target `mandates` in deterministic ID order, then revalidates the actor.
- Mandate assertion trigger helper: reads and locks `mandates`, then reads `staging_actor(true)`; scope-event inserts validate both actor and target mandate.
- Command functions: read/write GIS datasets, versions, evidence, decisions, and scope events; issue request/dataset advisory locks; call private helpers.
- Scope grant: additionally locks dataset and version rows and reads the approval/archive decision stream.
- Scope revoke: reads and locks the original grant event and checks prior revocation.

Consequences for implementation:
- `SELECT ... FOR UPDATE` on IAM rows needs appropriate row-level privileges and RLS policies for the dedicated owner; ordinary SELECT grants alone are insufficient.
- The owner must not receive a general-purpose ability to impersonate arbitrary workspace actors. Access to `staging_actor(true)` must continue to rely on verified transaction/session context.
- A SECURITY DEFINER owner that is not a table owner will be subject to RLS. Add only policies that bind the row workspace to the verified actor context; never add an unconditional owner policy.
- Transfer and assert ownership for the entire list atomically in disposable CI, including trigger functions, before running positive and negative acceptance. Do not partially transfer only public commands.

## Verified-session RLS design constraints for a non-owner definer role

The IAM dependency inspection confirms that `active_mandates` is declared `WITH (security_invoker = true)`. Its recursive query reads `mandates` and `access_delegation_rules` under the invoking role's privileges and RLS. `staging_actor(true)` calls `verified_staging_subject()`, which reads `sessions` and validates the subject, token digest, revocation state, and expiry.

Therefore the dedicated GIS definer role cannot safely be enabled by granting table SELECT alone. Its policy path must be designed and tested as one unit:

1. **Session proof:** grant only the minimum read access to `sessions`; its RLS predicate must restrict rows to the current `ayn.subject` and the digest derived from the current `ayn.session_token`, with strict token-format validation. This is the trust anchor for `verified_staging_subject()`. Never use an unconditional session policy.
2. **Mandate visibility:** allow the role to read only mandates belonging to the subject returned by `verified_staging_subject()`. This must support the recursive `active_mandates` view while preventing cross-subject mandate enumeration.
3. **Delegation rules:** grant read access only if required by the view; verify whether the table is RLS-enabled and whether its contents are non-sensitive, static authorization configuration. Do not infer that from the view definition.
4. **Lock privileges:** `SELECT FOR UPDATE` on `workspaces` and `mandates` requires the corresponding row-lock privilege path, including the necessary UPDATE privilege and UPDATE policy. For `workspaces`, the existing application pattern uses an UPDATE policy that permits row locking but rejects row changes with `WITH CHECK (false)`; test that exact behavior under the new role. For `mandates`, a narrow no-op UPDATE privilege/policy must be considered carefully and tested against the table's existing UPDATE triggers and policies.
5. **GIS data:** grant only the table operations needed by command functions and triggers. Add workspace-bound policies tied to the verified session/selected mandate; do not use caller-supplied workspace IDs as the sole authorization predicate.
6. **Ownership:** transfer every SECURITY DEFINER command and assertion/insert-guard function to the dedicated role. Keep the history-mutation trigger invoker-context unless a demonstrated requirement says otherwise. Revoke schema CREATE and assert function owners, role attributes, ACLs, memberships, table grants, and policies.
7. **Negative acceptance:** prove no session/mandate/GIS row leakage across subjects/workspaces, no direct GIS writes, no caller-selected workspace escalation, and no command success after session revocation or mandate deactivation. Include trigger execution for each table branch.

### Current conclusion

Do not create a production-ready definer role or transfer function ownership yet. The present proposal's broad application-role IAM policies do not automatically authorize a separate owner role, and the session/mandate RLS policy design is not yet implemented or proven. First build a disposable-CI-only policy harness, then execute the existing authenticated positive-session and negative-isolation tests under the dedicated role. This remains a merge blocker; no staging or production change is authorized by this review.

## Scope concurrency acceptance matrix

Implement these as two-session tests on disposable PostgreSQL 17.12, using separate connections and deterministic barriers (not timing-only sleeps):

| Race | Required invariant |
|---|---|
| Same revoke request ID + same payload | One `revoked`, other `replayed`; exactly one revoke event |
| Same revoke request ID + changed payload | One command wins; changed payload fails with unique-violation semantics; no extra event |
| Different request IDs revoking same grant | Exactly one revoke event; second gets already-revoked conflict |
| Grant vs dataset archive | Grant succeeds only if it serializes before archive; otherwise it fails after observing archived state; never grant after archive |
| Target mandate revoke vs new grant | Grant must not succeed using a target mandate that is no longer active after acquiring deterministic mandate locks |
| Actor mandate revoke vs grant/revoke command | Command must revalidate actor after locks and fail if actor authority was revoked first |

Every race must assert final immutable event counts and exact outcomes, not merely that both sessions returned without SQL errors.

## Decision and safety boundary

Keep PR #73 as draft. Do not merge, create a numbered migration, install PostGIS, import geometry, or apply SQL to staging/production yet. The current tests are isolated disposable PostgreSQL 17.12 acceptance only.

**No migrations were applied. No geometry was imported. No PostGIS extension was installed. Production remains NO-GO.**


## Follow-up: cross-subject mandate visibility failure (Run #102)

The latest clean-install run confirms the precise failing point:

- Create and submit races passed.
- Same-request revoke replay passed.
- Changed-payload replay rejection passed.
- Different-request revoke race passed (one revoke event).
- The target-mandate seed/grant failed before entering its two-session barrier with `GIS target mandate unavailable` from `gis_require_registry_actor_pair(text,text)`.

The current `gis_definer_mandate_read` policy is:

```sql
USING (subject = ayn_office.verified_staging_subject())
```

That policy intentionally hides every other subject's mandate from the definer role. However, `gis_require_registry_actor_pair` must inspect and lock one exact target mandate in the actor's workspace. The current policy therefore makes cross-subject grants impossible. This is not evidence that the target mandate is inactive; it is an RLS visibility failure.

### Safe design requirements before changing policy

Do not broaden mandate SELECT to all rows in a workspace. That would allow the definer role to enumerate other members' subject IDs, role assignments, expiry and revocation state.

A replacement must satisfy all of these properties:

1. Authenticate the actor from a verified session and selected active workspace-wide mandate before target lookup.
2. Permit inspection of only the exact target mandate ID supplied to the authenticated command, and only when that mandate belongs to the already-verified actor workspace.
3. Return only the minimum information needed for authorization; do not expose a general mandate listing interface.
4. Lock actor and target rows in deterministic ID order and revalidate both after locks.
5. Verify the target is still active after locks, including its delegation chain, before inserting a grant event.
6. Keep direct SELECT by the application role and the dedicated definer role from enumerating other subjects' mandates.
7. Prove negative cases: wrong workspace, unknown target ID, revoked/expired target, inactive delegation parent, forged session subject/token, and direct table enumeration all fail.
8. Avoid recursive RLS predicates. A policy predicate that queries `active_mandates` or the same RLS-protected `mandates` relation risks recursive policy evaluation.

One possible implementation direction is a narrowly scoped authorization predicate/helper that validates the verified session, actor mandate, target ID and workspace internally and returns only a boolean or minimal row-lock result. Its owner, search_path, EXECUTE ACL, dependencies, and bypass behavior must be explicitly audited; it must not become a generic cross-workspace lookup function. Do not implement this direction until the disposable CI harness proves the positive and negative cases above.

### Current verified state

Run #102: contract job passed; PostgreSQL 17.12 clean-install job failed at target mandate availability. The actor-revocation race has not yet been accepted as passing. PR #73 remains Draft/open. No numbered migration, staging SQL, production SQL, PostGIS installation or geometry import is authorized.


## Consolidated QA addendum — 2026-12-26

### Findings confirmed by source inspection

1. **The current cross-subject failure is structurally expected.** The disposable-CI owner harness gives `ayn_gis_registry_definer` a mandate SELECT policy of `subject = verified_staging_subject()`. The actor-pair helper queries `mandates` by the actor and an arbitrary target ID in the same workspace. A target owned by another subject is therefore filtered by RLS before the helper can count or lock it. This is not evidence that the target is inactive.
2. **The helper's post-lock validation is incomplete as a reusable contract.** `gis_require_registry_actor_pair` revalidates the actor after locking both rows, but does not itself prove the target is still in `active_mandates`. The grant command currently performs that check after the helper returns. Keep this distinction explicit; any refactor must revalidate actor and target after both locks, before inserting the event.
3. **The current CI race harness contains non-representative revocation operations.** In `gis-registry-v3-concurrency-run.sh`, the target- and actor-revoke setup transactions directly update `ayn_office.mandates.revoked_at` while connected as the database bootstrap user. They do not exercise the application delegation mutation path. The actual application path in `apps/api/src/access/postgres-delegation.ts`:
   - starts a transaction through `mutate()`;
   - authenticates the parent through the `parent` CTE (session digest, subject, email, selected mandate and active delegation capability);
   - locks the authorized workspace row;
   - revokes only the child selected by the `child` CTE.
   
   Therefore the current race output must not be described as proof that the production actor/target revoke path races safely. Replace those test operations with the exact application SQL/role/session path, or keep those race cases explicitly blocked until a shared test helper can exercise it. Do not use a raw postgres-owner UPDATE as a substitute.
4. **G09 is not a generic revoke API.** Migration `0059_g09_mandate_transition_locking.sql` defines `change_mandate_role(actor_id,target_id,expected_role,next_role,next_id)`; it revokes the target as part of a role transition and creates a replacement mandate. It is not semantically equivalent to `postgresDelegation().revokeMandate()`. Do not force G09 into the target-revoke test or claim it covers generic delegation revoke.
5. **The least-privilege role harness is not yet sufficient for target lookup.** It asserts the definer role is NOLOGIN/NOBYPASSRLS and transfers the 12 reviewed SECURITY DEFINER functions. Its mandate policy deliberately prevents cross-subject reads. Simply adding workspace-wide SELECT would violate the no-enumeration requirement; simply adding a caller-settable GUC target filter would also be unsafe because the application role can set custom GUC values. No policy relaxation or owner transfer should be merged without a non-forgeable exact-target authorization design.

### Required integrated fix package

The next implementation must land as one coherent change across the schema/command proposal, isolated owner harness, and acceptance tests:

- Define a narrow target-authorization primitive that accepts only the authenticated command's exact target ID, derives the workspace from the verified selected actor (never trusts the caller's workspace alone), checks target workspace and active/delegation-chain state, and returns only the minimum authorization result.
- Ensure the primitive cannot be used as a generic mandate enumeration or existence oracle. Its owner must have only the minimum underlying privilege; its search path and EXECUTE ACL must be pinned and asserted. Do not use BYPASSRLS, superuser, broad workspace-wide mandate visibility, or a caller-controlled GUC as the authorization capability.
- Lock order must be workspace first, then actor/target mandate IDs in deterministic order. After both locks, revalidate both actor and target from authoritative active state. The grant insert must occur only after this revalidation.
- Keep direct application SELECT on mandates constrained by existing policy. Add negative tests for other-subject enumeration, wrong workspace, unknown ID, revoked/expired target, inactive delegation parent, forged session subject/token, and attempted caller-controlled target context.
- Rework actor/target revoke concurrency tests to call the real application mutation path under `ayn_staging_iam_agenda`, using the same verified session context, workspace lock and child authorization as `postgresDelegation().revokeMandate()`. Do not mutate mandates as postgres in a test that claims to validate application authorization.
- Run the entire clean-install suite on disposable PostgreSQL 17.12 after all changes: definer role/ACL/RLS, authenticated positive session, negative isolation, full lifecycle, request replay, grant/revoke concurrency, archive races, actor/target revoke races, and final immutable event counts.

### Acceptance interpretation

- A passing contract test is not a passing database authorization test.
- A passing owner/ACL smoke test is not proof of cross-subject target authorization.
- A successful raw SQL UPDATE as postgres is not proof of application revoke authorization.
- A passing race test must assert the exact command outcomes and final event/mandate state.
- Keep PR #73 Draft until the complete integrated matrix passes. No numbered migration, staging/production SQL, PostGIS install or geometry import is authorized by this audit.


## CI evidence update — Run #106 (2026-12-26)

Workflow: [GIS Registry V3 isolated acceptance](https://github.com/tilusolusindo-code/ayn-office/actions/runs/51944698714)

Head commit: `cd861b865ec69d895bb40689ebb8e8247d98d0bb`.

Both workflow jobs completed successfully:

- `contract`: Vitest GIS Registry V3 contract test passed.
- `postgres-17-12-clean-install`: proposal install, least-privilege owner/ACL/RLS smoke checks, authenticated-session acceptance, synthetic lifecycle, and concurrency runner completed successfully on PostgreSQL 17.12.

The PostgreSQL log reports these explicit outcomes:

- PASS — two-session dataset create race (`created/replayed`).
- PASS — two-session version submit race (`submitted/replayed`).
- PASS — same-request scope revoke replay (one event).
- PASS — changed-payload replay rejected.
- PASS — distinct-request revoke race (one revoke event; competing request conflicts).
- BLOCKED — cross-subject target-mandate revoke-vs-grant; exact-target lookup remains unresolved under current RLS.
- PASS — archive-vs-grant race; archive wins and no late grant event is recorded.
- PASS — session-revoke-vs-GIS-command race; queued command is rejected and no dataset is created.

**Interpretation:** GitHub Actions reports the run as successful because the known cross-subject scenario is explicitly marked BLOCKED rather than asserted as a passing test. This run does not satisfy the complete authorization acceptance matrix and is not approval to merge PR #73. In particular, no claim is made that target-mandate revocation races safely against a new grant.

The next code gate remains the narrow, non-enumerating exact-target authorization primitive plus a real application-path target-revocation race test. Until those exist and pass on disposable PostgreSQL 17.12, PR #73 remains Draft. No numbered migration, staging/production SQL, PostGIS installation, or geometry import is authorized.


## Follow-up code-path review — exact-target authorization (2026-12-26)

Reviewed the current proposal implementations in:

- `database/postgres/proposals/gis_registry_v3_commands.sql`
- `database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql`
- `apps/api/src/access/postgres-delegation.ts`

### Confirmed implementation gap

`gis_require_registry_actor_pair(workspace_id, target_mandate_id)` currently performs its target lock through a direct query of `ayn_office.mandates`, constrained by workspace and the two exact IDs. It then counts visible rows and expects both actor and target to be visible. Under the current subject-scoped mandate RLS policy, a different-subject target is invisible to this definer context; the function raises `GIS target mandate unavailable` before grant/revoke can complete. The existing cross-subject race is therefore not a passing test and cannot be fixed by broadening the policy to all mandates in a workspace.

The grant command subsequently checks `active_mandates` after the pair helper returns, but that does not solve the initial RLS-hidden target row. The revoke command similarly calls the pair helper after locating the prior grant event. Neither path currently proves an exact-target lookup for another subject.

### Separate application-path gap

`apps/api/src/access/postgres-delegation.ts` implements `revokeMandate(childId)` using a direct `UPDATE ayn_office.mandates SET revoked_at=...` inside the delegated-access transaction. The current GIS concurrency runner does not invoke this Worker/API method. Its session-state race writes the session audit/session tables directly as the application DB role; this is useful database-level coverage, but it is not an API endpoint test and it is not a mandate-revocation race.

### Required design before implementation

Do not introduce a generic mandate lookup, workspace-wide mandate read policy, or caller-controlled subject/workspace authority. A candidate exact-target primitive must:

1. Derive the actor only from the verified session and selected active workspace mandate.
2. Accept only one explicit target mandate ID and the already-verified workspace ID.
3. Reveal only a minimal result for that target; it must not return rows or counts for other mandates.
4. Acquire actor/target locks in deterministic order and re-check actor, target expiry/revocation, workspace, and delegation-parent chain after the locks.
5. Have reviewed owner, SECURITY DEFINER, search_path, EXECUTE ACL, row_security/BYPASSRLS behavior, and function dependencies.
6. Fail closed for unknown target, wrong workspace, revoked/expired target, inactive delegation parent, forged session context, and direct table enumeration by the app role.

The current code does not yet meet these requirements. No speculative SQL helper was added because its safety depends on the actual definer owner and RLS execution semantics; implementing before those are proven could create a mandate disclosure path.

### CI status interpretation

Run [#51945278082](https://github.com/tilusolusindo-code/ayn-office/actions/runs/51945278082) completed both workflow jobs successfully. The concurrency log explicitly reports cross-subject target mandate revoke-vs-grant as `BLOCKED`; other listed races passed. This is a green workflow with a known excluded acceptance case, not a complete security acceptance and not merge approval.

**Decision:** PR #73 remains Draft. No numbered migration, staging/production SQL, PostGIS installation, or geometry import is authorized.


## Exact-target RLS design investigation — 2026-12-26

Inspection of the disposable owner harness (`tests/postgres/gis-registry-v3-definer-role.sql`) confirms the cross-subject limitation is intentional and explicit:

- `ayn_gis_registry_definer` is NOLOGIN, NOSUPERUSER, NOBYPASSRLS, with no role memberships.
- Its mandate SELECT policy is `subject = verified_staging_subject()`.
- Its mandate lock policy is also subject-scoped, with `WITH CHECK (false)` to prevent mutation through lock-only UPDATE privilege.
- The target fixture is a different subject's assistant mandate whose parent is the authenticated owner mandate.

Therefore the current helper cannot lock that target under the intended least-privilege role. This is not evidence that the target is inactive; the row is deliberately invisible.

### Candidate design to validate in disposable CI (not implemented)

A narrowly scoped transaction-local target context is a possible way to preserve RLS while enabling exact-ID access:

1. A private SECURITY DEFINER command authenticates the caller using `staging_actor(true)` before setting any target context.
2. It sets transaction-local context for exactly one requested target ID and the already authenticated workspace.
3. A policy granted only to `ayn_gis_registry_definer` may expose/lock a mandate row only when its ID equals that exact context, its workspace matches, and a verified active workspace-wide actor exists in that workspace. The ordinary subject predicate remains for the actor's own mandate.
4. The helper fetches and locks only actor + requested target in stable ID order; no list, count, search, or caller-controlled subject predicate is exposed.
5. The helper must validate the target's status and delegation chain by walking exact parent IDs under the same narrow context, not by trusting the subject-filtered `active_mandates` view to reveal cross-subject ancestors.
6. It clears the context before returning and returns only the minimal authorization result.

This is only a candidate, not a security-approved implementation. A custom GUC is caller-settable, so safety must come from the fact that only the non-login definer role receives the policy and only private, reviewed SECURITY DEFINER functions can execute under it. The test must explicitly attempt caller-supplied GUC values, direct application-role reads, direct execution of private helpers, target IDs in another workspace, unknown IDs, revoked/expired targets, and inactive/revoked ancestors. If any path exposes a row outside the exact command invocation, reject this design.

### Important ancestor-chain caveat

The active mandate model is recursive: a child is active only while every ancestor is active and delegation scope is valid. The current `active_mandates` view is `security_invoker` and reads `mandates` under the definer's subject-scoped RLS. A helper that only makes the target row visible is insufficient when an intermediate parent belongs to another subject. The acceptance must cover owner -> assistant -> event lead and other permitted chains, including a revoked/expired parent, without granting broad mandate visibility.

### Implementation gate

Before writing this helper into the GIS command proposal, add a disposable SQL prototype and prove the full positive/negative matrix with `SET ROLE ayn_staging_iam_agenda`, then verify function owner, pinned search_path, ACL, role memberships, and RLS policy behavior from catalog state. The prototype must not be included in a numbered migration. Until then, the current target authorization remains BLOCKED and PR #73 remains Draft.


## Integrated target-chain implementation review — 2026-12-26

Reviewed the current branch implementation in `database/postgres/proposals/gis_registry_v3_commands.sql`, `database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql`, and `tests/postgres/gis-registry-v3-definer-role.sql`. This review supersedes the earlier statement that the exact-target primitive was not yet implemented; the branch now contains a dedicated `ayn_gis_target_lookup_definer` and `gis_lookup_exact_target_chain()`.

### Confirmed progress

- The target lookup runs under a separate NOLOGIN/NOBYPASSRLS owner.
- The target lookup policy is limited to an exact mandate ID and workspace held in transaction-local context.
- The application role does not receive EXECUTE on the private lookup function.
- The helper walks parent links and checks expiry, revocation, role/scope delegation rules, and root-owner shape.
- The scope grant/revoke commands call the actor-pair helper rather than querying another subject's mandate directly.

### Two implementation blockers found by static review

1. **Uninitialized PL/pgSQL record access.** In `gis_lookup_exact_target_chain()`, `child_mandate` is declared as an untyped `record` but is not assigned before the first loop iteration evaluates `IF child_mandate.id IS NOT NULL THEN`. On the first iteration, accessing a field of an unassigned record can raise `record "child_mandate" is not assigned yet`. Initialize an explicit boolean/typed row state or guard the first iteration without dereferencing the record. Add a positive single-level target test and a multi-level chain test that prove this path executes.

2. **Mandate row-lock order is not deterministic.** The loop locks the requested target first, then each ancestor in parent traversal order. This does not satisfy the earlier acceptance requirement to lock all actor/target/ancestor mandate IDs in deterministic order. Concurrent commands starting at different descendants in the same chain can acquire overlapping rows in opposite order and deadlock. Under the workspace lock, first collect the exact ancestry IDs without locking, lock the complete set in sorted ID order, then re-read and revalidate the complete chain after all locks are held. Verify every mandate mutation path obeys the same workspace-first serialization contract; otherwise the workspace lock alone is not sufficient.

### Integrated package still required

Do not mark the feature complete after fixing only these two static findings. The same disposable PostgreSQL 17.12 package must cover: (a) single- and multi-level valid cross-subject targets; (b) revoked/expired target and revoked/expired intermediate parent; (c) wrong workspace, unknown ID, forged session and caller-set GUC; (d) direct app-role enumeration and direct private-helper EXECUTE denial; (e) concurrent grant/revoke and target-mandate revoke using the real application mutation path; (f) lock-order/deadlock repetition; and (g) final immutable event and mandate state assertions.

The current scope commands still need end-to-end validation against the actual API revoke implementation in `apps/api/src/access/postgres-delegation.ts`. A database session-state race is not a substitute for this test.

**Decision:** these are static review findings, not yet reproduced CI failures. Do not claim CI has failed on these findings until a run confirms it. Keep PR #73 Draft. No numbered migration, staging/production SQL, PostGIS install, or geometry import.


## Integrated acceptance update — CI #189 — 2026-12-26

This section supersedes earlier status statements above where they describe exact-target authorization or scope lifecycle as still blocked. It records only the evidence available at the current PR head.

Current PR head: `fd4c4c3e9285a3228f0d50257c195b732744e953`  
CI: https://github.com/tilusolusindo-code/ayn-office/actions/runs/51954686588  
PR #73 remains Draft and open.

### Verified in CI #189

- Contract suite: 9 tests passed across 2 files, including the authenticated PostgreSQL Worker API revoke integration test.
- PostgreSQL 17.12 clean-install job passed.
- Exact-target lookup: application-role direct execution denied; exact workspace-bound target lookup succeeds only through the private definer boundary; transaction-local context cleanup verified.
- Cross-subject scope lifecycle: grant, revoke, audit-event assertions, and revoke replay after target mandate revocation passed.
- Scope revoke idempotency: same-request concurrent replay produced one revoke event; changed-payload replay rejected.
- Distinct-request concurrent revoke against one grant: one revoke succeeded, the competing request conflicted, and exactly one revoke event remained.
- Dataset create and version-submit races passed.
- Archive-vs-grant and archive-vs-pending-submit serialization passed.
- Database session-state revoke-vs-GIS-command race passed: the queued GIS command was rejected after the mandate became inactive.
- The API-level mandate revoke integration test passed: authenticated DELETE route returned 204; mandate became inactive; access audit and notification were recorded; repeated DELETE returned 404 without duplicate audit; the exact-target chain helper rejected the revoked target.

### Important boundary of the evidence

The API-level revoke test is a route-level integration test using PGlite and the PostgreSQL repository adapter. It proves the Worker route calls the PostgreSQL mandate revocation path and that the GIS exact-target authorization helper rejects the revoked target afterward. It does **not** yet prove a real two-connection race in which the Worker/API DELETE request competes concurrently with a GIS scope grant/revoke command against PostgreSQL 17.12.

The PostgreSQL 17.12 concurrency runner explicitly labels its revoke-vs-GIS-command case as a database session-state race; it does not invoke the Worker/API endpoint. Do not describe that race as end-to-end API concurrency.

### Remaining acceptance before merge

1. Add a disposable PostgreSQL 17.12 multi-connection harness that invokes the actual mandate-revoke repository/API mutation path while a GIS scope grant is waiting, then asserts the command fails closed and no late scope event is written. If invoking the Worker route from the real PostgreSQL harness is impractical, document and test the repository transaction path directly, while retaining the route-level test as a separate gate.
2. Add the inverse ordering: scope grant completes before mandate revoke; assert the scope event remains immutable but the target mandate is inactive and no future authorization can use it.
3. Verify that downstream GIS data access actually consults the current active mandate chain and the immutable scope grant/revoke event stream. The current command/event tests alone do not prove every future GIS reader enforces those events.
4. Finish the implementation surface: numbered migration only after approval, PostGIS deployment and geometry import, API read paths, and map UI remain unimplemented/not authorized.
5. Human/legal review of source reuse permissions remains mandatory before importing or redistributing any real boundary dataset.

**Decision:** CI #189 is green for its declared contract, clean-install, lifecycle, exact-target, replay, and current concurrency matrix. This is not a production GO. Keep PR #73 Draft. No staging/production SQL, numbered migration, PostGIS installation, geometry import, or merge is authorized.


## Integrated acceptance update — CI #194/#195 and inverse-order mandate test — 2026-12-26

Current branch head before this update: `5fa59d91a8fc64110cb9abcaecfa1154b6b4697d`.

- Push CI #194: PostgreSQL 17.12 clean install and contract/API revoke tests passed.
- PR CI #195: PostgreSQL 17.12 clean install and contract/API revoke tests passed.
- The two-session repository mandate-revoke-vs-GIS-grant case passed in the disposable PostgreSQL runner. It exercises the same repository SQL transaction shape, while the authenticated Worker DELETE route remains separately covered by the Vitest/PGlite integration. Do not call this a real HTTP request racing across PostgreSQL connections.
- Scope grant/revoke replay, distinct-request revoke conflict, cross-subject target lookup, archive-vs-grant, and target revocation checks remain green under the current runner.
- Added an inverse-order acceptance case: grant scope to an active target mandate, revoke that mandate, then assert a subsequent scope grant is denied while the original grant event remains present and unchanged. This proves the command path fails closed after mandate revocation; it does not yet prove downstream GIS read endpoints enforce scope events because those read paths are not implemented.
- Workflow path filters now include the cross-subject SQL fixture so future changes to this test actually trigger CI.

**Still not a production GO:** downstream GIS read authorization, numbered migration, PostGIS deployment, geometry import, map UI, and legal reuse permission review remain outstanding. PR #73 stays Draft. No staging/production changes, migration application, PostGIS installation, geometry import, or merge.
