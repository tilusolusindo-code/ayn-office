# GIS Historical Attribution — Idempotency and Concurrency Acceptance Contract

Date: 2026-12-26
Branch: feat/gis-01-jakarta-foundation
Status: static source review and acceptance contract only. No SQL, DDL, migration, API, feature flag, data write, or deployment change.

## 1. Source-level observation

Campaign repositories validate request payloads and delegate writes to PostgreSQL functions:

- campaign plan create/change: staging_change_campaign_plan(...)
- campaign source association: staging_attach_campaign_source(...)
- campaign catalog binding: staging_confirm_campaign_entry_catalog(...)

The TypeScript repositories do not expose the internal SQL lock sequence, idempotency table, canonical payload hash, or mandate-revocation serialization. Therefore, source-level function invocation is not proof that the database command is race-safe. The exact function definitions and real PostgreSQL two-session tests are required.

## 2. Required command contract for future attribution writes

A future append-only attribution command must accept a caller-generated request UUID and derive all actor identity from the verified request/session, never from user-controlled payload fields.

For each command, persist:
- workspace and command/request UUID;
- command type and target campaign/entry;
- canonical payload hash (stable field ordering, normalized UUIDs, normalized timestamps, explicit null handling);
- outcome and created attribution ID;
- accepted timestamp.

Replay semantics:
- same workspace + request UUID + same command type + same canonical payload hash returns the original outcome and attribution ID;
- same workspace + request UUID with different command type or payload hash returns a deterministic conflict;
- a retry after transaction rollback may execute normally because no committed request record exists;
- concurrent same-request calls serialize and return one committed result;
- uniqueness is enforced in PostgreSQL, not only in TypeScript.

Do not use a client-provided actor, mandate, timestamp, dataset grant, or role as an authorization source.

## 3. Lock order and revocation races

The implementation must document one global lock hierarchy and follow it consistently. Candidate order, to be reconciled with the actual campaign and IAM SQL before implementation:

1. workspace row;
2. selected campaign mandate row;
3. command idempotency advisory/request lock;
4. campaign register and entry rows in stable key order;
5. existing source-link or attribution assertion rows;
6. exact dataset/version/scope rows only when official feature data is involved.

This is a candidate review order, not an instruction to change existing lock order. The live function definitions are the source of truth. If the existing campaign path uses another established order, the attribution path must align with it or a separately reviewed global lock-order change must be proposed.

Mandate revocation and attribution write must serialize on the same mandate/workspace authority boundary. If revocation commits first, attribution write must fail closed. If the write commits first, it must be auditable as authorized at its commit point.

Dataset grant revocation and official feature read must be checked within the same transaction/connection scope that serves the feature. Do not authorize in one transaction and fetch geometry in another.

## 4. Append-only correction semantics

- Every accepted correction creates a new assertion ID.
- The new assertion references the prior assertion it supersedes.
- The old assertion is never updated or deleted by ordinary application roles.
- At most one accepted direct successor should supersede a given assertion unless an explicit branching correction model is designed.
- Concurrent corrections against the same expected prior assertion must produce one winner and one deterministic stale/conflict outcome, not two competing current assertions.
- A correction request replay returns its original successor, not a second successor.
- A correction must include reason/evidence reference and actor/mandate provenance.

## 5. Required two-session PostgreSQL tests

Run against an isolated disposable PostgreSQL 17.12 test database with the same relevant DDL, RLS, grants, triggers, helper functions and role configuration as staging. Do not use the live staging database for destructive concurrency tests.

| Test | Session A | Session B | Expected |
|---|---|---|---|
| Duplicate create | Submit request R/payload P | Submit same R/P concurrently | One row/result; both callers receive same attribution ID |
| Request collision | Submit R/P | Submit R/Q | One accepted; other deterministic conflict |
| Duplicate correction | Correct assertion X with R/P | Same R/P concurrently | One successor; same result returned |
| Competing correction | Correct X to Y | Correct X to Z | One successor wins; other stale/conflict |
| Mandate revoke race | Begin attribution write | Revoke selected mandate | Serialized; no write authorized after revocation commit |
| Workspace role change | Begin attribution write | Downgrade/revoke campaign role | No stale authorization after role change commits |
| Grant revoke race | Read official feature under grant | Revoke exact dataset-version grant | No subsequent read after revoke commits |
| Transaction retry | Force transaction rollback | Retry same request UUID | No phantom replay; command may execute once |
| Cross-workspace replay | Reuse request UUID in another workspace | Concurrent original request | Request key isolation; no cross-workspace disclosure |

Capture transaction outcomes, SQLSTATEs, final row counts and relevant lock observations. Do not use sleeps as the sole synchronization mechanism; coordinate with explicit transaction barriers/advisory locks in the test harness.

## 6. Static source acceptance before DDL

Before executable attribution DDL:
- inspect definitions for staging_change_campaign_plan, staging_attach_campaign_source, staging_confirm_campaign_entry_catalog, staging_campaign_actor, staging_campaign_source_visible, and mandate mutation/revocation functions;
- record owner, SECURITY DEFINER, fixed search_path, PUBLIC and role EXECUTE ACLs;
- verify request UUID uniqueness and payload-hash semantics from SQL, not names/comments;
- verify lock order against workspace/mandate IAM functions;
- inspect RLS and table privileges under the actual Worker database role;
- inspect migration head and exact PostgreSQL version.

## 7. Decision

The current TypeScript shows that campaign mutations delegate to PostgreSQL command functions. It does not prove their internal idempotency or concurrency behavior. The live read-only preflight is still outstanding, and the required two-session tests have not run.

No executable GIS attribution SQL should be drafted or applied until those gates are satisfied. No production or staging behavior is changed by this contract.
