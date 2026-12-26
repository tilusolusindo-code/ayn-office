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

## Decision and safety boundary

Keep PR #73 as draft. Do not merge, create a numbered migration, install PostGIS, import geometry, or apply SQL to staging/production yet. The current tests are isolated disposable PostgreSQL 17.12 acceptance only.

**No migrations were applied. No geometry was imported. No PostGIS extension was installed. Production remains NO-GO.**
