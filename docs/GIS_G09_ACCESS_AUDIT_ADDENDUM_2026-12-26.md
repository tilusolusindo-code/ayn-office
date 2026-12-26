# GIS V3.1 — G09 Access, Audit, and Runtime Evidence Addendum

Audit date: 2026-12-26
Repository: `tilusolusindo-code/ayn-office`
Base: merge commit `9bf4b1b66296dc3555f9e23e4649a07c0cc72e5a` (PR #63)
Status: evidence addendum on a documentation-only branch. No database writes, migrations, feature-flag changes, imports, Worker deployment, or production changes were performed.

## Purpose

Integrate the operator-provided PostgreSQL security audit into the existing GIS V3.1 G01–G09 readiness map. These findings belong to G09 (access, provenance, auditability and release governance), but they are cross-cutting dependencies for every GIS layer and workflow.

This addendum does not change the GIS blueprint or the formal 85-criterion AYN acceptance score.

## Overall GIS readiness map

| GIS area | Evidence-backed state | Remaining gate |
|---|---|---|
| G01 — Jakarta administrative boundaries | Not ready. Staging has no PostGIS and no validated Jakarta geometry; BIG source discovery exists, but no approved polygon artifact has been imported. | Validate exact BIG artifact, license/attribution, CRS, topology, checksum and area codes; implement operational registry and geometry storage. |
| G02 — Layer catalog and filters | Partial. Existing PORA/Agenda map and synthetic catalog exist. | Replace synthetic location assumptions with registered, versioned datasets and real area identities. |
| G03 — Agenda/PORA integration | Partial. Existing records can be aggregated against three synthetic catalog IDs; these are not Jakarta administrative areas. | Stable, validated geographic identity mapping; preserve private Agenda visibility rules. |
| G04 — Campaign Register location | Foundation only. Route/function foundation exists, but inspected Campaign Register and binding data were empty. | Operational records, source evidence, workspace/mandate authorization and real location mapping. |
| G05 — Activity coverage | Synthetic aggregate only. | Derive coverage from validated operational location facts and versioned boundaries. |
| G06 — Boundary version comparison | Fixture-only. | Real, approved boundary versions and deterministic feature-code reconciliation. |
| G07 — Screened aggregates | Fixture-only; no approved real-data disclosure policy. | Source-versioned aggregates, privacy/disclosure review and access enforcement. |
| G08 — Replay/history | Fixture-only; no operational Jakarta boundary/source chain. | Immutable receipts pinned to source cutoff, boundary version, method and checksums. |
| G09 — Access, provenance, audit and release governance | Partial; important database-level hardening findings recorded below. | Resolve identity validation, audit integrity, notification isolation, registry authorization, and test the exact Worker database role. |

These labels describe technical readiness, not a replacement for the formal AYN 85-criterion acceptance score.

## New PostgreSQL evidence — G09

Evidence below was supplied by the Product Owner from read-only SQL inspection of staging schema `ayn_office`.

### 1. Session verifier exists, but one SECURITY DEFINER command does not use it

`ayn_office.verified_staging_subject()` is SECURITY INVOKER and checks:
- `ayn.subject` matches a session subject;
- `ayn.session_token` has the expected 64-character lowercase hexadecimal shape;
- the SHA-256 hash of the token matches `sessions.id_hash`;
- the session is not revoked and has not expired.

The IAM and application roles have EXECUTE on this verifier. The existing `push_web_subject()` and `staging_actor(boolean)` helpers reference it.

By contrast, `ayn_office.change_mandate_role(text,text,text,text,text)` is SECURITY DEFINER, owned by postgres, and executable by the staging IAM and application roles. Its actor lookup compares the owner mandate subject only to `current_setting('ayn.subject', true)`; it does not call `verified_staging_subject()`.

The function still performs owner/target relationship, workspace, role-transition and child-mandate checks. The dedicated PostgreSQL API wrapper was previously inspected and performs session and workspace checks before invoking the function. Therefore, the evidence establishes an inconsistent database trust boundary; it does **not** establish an exploitable public HTTP endpoint. Direct database invocation and the trusted GUC/session setup must be tested separately.

### 2. Audit trail can be written directly by the IAM role

The IAM role has INSERT privilege on `access_audit`, with an INSERT RLS policy whose check is `true`. The table has no CHECK constraint restricting the `action` values.

The SECURITY DEFINER trigger `audit_mandate_lifecycle()` suppresses a `mandate.revoked` audit insert when it finds a `mandate.role_changed` row whose `previous_mandate_id` matches the revoked mandate. The official `change_mandate_role()` flow intentionally writes that row before revoking the old mandate.

Because the IAM role can also insert audit rows directly, the suppression condition trusts the presence of a matching row rather than proving that it was produced by the official command. This is a confirmed audit-integrity design weakness and a potential audit-suppression path. No runtime exploit was executed.

Writers in `postgres-sessions.ts` and `postgres-password.ts` were previously identified as direct audit writers. Do not revoke IAM INSERT until those paths are migrated to reviewed, controlled database commands and regression-tested.

### 3. Notification table has broad database policies

The IAM role has table-level INSERT and SELECT on `access_notifications`; table-level UPDATE is false. Earlier column-privilege inspection showed UPDATE on `read_at` only.

RLS is enabled but not forced. The inspected IAM policies include permissive INSERT with `WITH CHECK (true)`, SELECT with `USING (true)`, and UPDATE with broad row predicates. The API repository filters notification reads and updates by the verified session recipient. That application filter is useful, but it does not provide equivalent database-level recipient isolation for direct SQL access.

The `notify_access_change()` trigger function is SECURITY INVOKER. IAM and app roles do not have direct EXECUTE grants on it; this does not by itself prevent PostgreSQL from invoking it as a trigger. Its INSERT into notifications runs with invoker privileges.

### 4. Trigger chain confirmed

- `mandates`: UPDATE trigger `audit_mandate_lifecycle()` (SECURITY DEFINER).
- `access_audit`: AFTER INSERT trigger `notify_access_change()` (SECURITY INVOKER).
- The notification trigger handles only the listed lifecycle actions: invitation accepted, mandate renewed, handover accepted, mandate revoked, and mandate role changed.

The trigger chain is part of the audit/notification path; do not remove or alter it without migrating and testing all writers.

## G09 remediation sequence

1. **Identity boundary:** make `change_mandate_role()` validate the active session using the established verifier (or an equally strong transaction-bound identity contract). Preserve the API wrapper checks. Test missing, malformed, mismatched, expired and revoked session contexts.
2. **Audit integrity:** replace direct application INSERTs into sensitive audit records with narrowly scoped, atomic command paths. Make lifecycle suppression depend on trusted transaction state or a trusted command event, not merely the existence of a caller-writable row.
3. **Writer migration:** inventory and migrate session/password/delegation/invitation/lifecycle audit writers before changing table grants. Preserve append-only behavior and idempotency.
4. **Notification isolation:** enforce recipient-level SELECT and UPDATE rules at the database boundary, including column-level read-state mutation. Test cross-recipient list and mark-read attempts.
5. **GIS registry authorization:** keep metadata visibility distinct from dataset-use grants. Registered reads must verify the exact active selected mandate, workspace, dataset/version approval, and active non-revoked scope grant. Do not infer access from UI role or workspace membership alone.
6. **Verification:** add regression tests for two identities, cross-workspace and cross-mandate access, restricted event/division mandates, revoked/expired sessions, forged audit attempts, audit suppression, and notification recipient isolation. Run against the exact PostgreSQL version and Worker database role, not only a privileged SQL Editor session.
7. **Release gate:** retain default-off flags and do not import official geometry or activate registered layers until G09 and the relevant source/data gates pass.

## Cross-cutting GIS dependencies

G09 is not a standalone security dashboard. Its controls are prerequisites for:
- administrative boundary and Dapil registry management (G01);
- layer visibility and filters (G02);
- Agenda/PORA location projection (G03);
- Campaign Register location and field activity (G04);
- activity coverage and operational analytics (G05);
- boundary-version comparison (G06);
- screened demographic/electoral aggregates (G07);
- historical replay and audit receipts (G08).

No voter-level personal data, Quick Count, or fabricated official geometry is permitted.

## Current disposition

- GIS foundation PR #63 is merged at `9bf4b1b`; this addendum is a follow-up documentation branch, not a change to that merged PR.
- Migration A remains proposal-only and must not be applied until its SQL, authorization model, append-only guarantees, concurrency behavior, tests, backup and rollback plan are approved.
- No PostGIS installation, schema migration, source import, feature-flag enablement, Worker deployment, or production change is authorized by this document.
- **GIS staging UAT: not ready. Production: NO-GO.**
