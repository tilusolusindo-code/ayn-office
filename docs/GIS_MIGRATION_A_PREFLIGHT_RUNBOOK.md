# GIS Migration A — Preflight Execution Runbook

Status: ready for operator-assisted, read-only execution.
Target: Supabase project `nscbitmsewmixfcojaka`, schema `ayn_office`.
Script: `database/postgres/preflight/gis_migration_a_preflight.sql`.

## Why this step is required

The Supabase connector currently returns a permission-denied response for read operations on this project in this session. This is a connector authorization limitation, not evidence that the database is unavailable. Do not infer PostGIS availability, IAM key shapes, or RLS policy behavior from the connector failure.

## Operator steps

1. Open the Supabase project `nscbitmsewmixfcojaka`.
2. Open SQL Editor.
3. Open the repository file `database/postgres/preflight/gis_migration_a_preflight.sql` from branch `feat/gis-01-jakarta-foundation`.
4. Review that the script contains only SELECT statements and a read-only transaction.
5. Run it using the normal project SQL Editor role. If possible, separately run a second copy using the actual staging application role through the approved operational path; do not impersonate a role by changing grants or role attributes.
6. Save the complete result sets for:
   - database identity and PostgreSQL version
   - PostGIS extension/version
   - IAM primary/unique/foreign keys
   - `staging_actor()` signature and definition
   - GIS table RLS flags, policies, triggers, and grants
7. Share the output with the implementation reviewer. Redact emails, subject identifiers, tokens, connection strings, and any secrets before sharing.

## Acceptance interpretation

- If PostGIS is absent, Migration A may still be designed without geometry. Migration B remains blocked until a separate PostGIS decision is made.
- If IAM keys do not include workspace consistency, do not add guessed composite foreign keys. Design validated constraints against the exact keys that exist.
- If `staging_actor()` returns a different shape or role vocabulary than the proposal assumes, update the proposal to match actual IAM. Do not alter IAM to fit the GIS proposal.
- If the application role has BYPASSRLS or is superuser, stop: policy tests must be redesigned and the runtime role threat model reviewed.
- If any GIS policy grants workspace-wide reads, compare it with the explicit mandate-scope requirement. Do not enable new GIS endpoints until the discrepancy is resolved.
- If direct table writes are granted to the application role, verify append-only and lifecycle enforcement at the database layer before proceeding.

## Test cases after schema review

| Case | Expected result |
| --- | --- |
| Owner/reviewer in authorized workspace | Can read only datasets permitted by policy |
| Assistant with explicit dataset grant | Can read granted dataset/version |
| Assistant without grant | Denied |
| Event-scoped mandate | Cannot read broad workspace GIS |
| Division-scoped mandate | Cannot read broad workspace GIS |
| Mandate from another workspace | Denied |
| Revoked dataset scope | Denied immediately |
| Direct UPDATE/DELETE on decision history | Denied |
| Invalid lifecycle transition | Denied |
| Concurrent approval attempts | Exactly one valid transition |
| Dapil allow-list excludes feature | Feature not returned |
| BIG dataset requested as Dapil | Rejected by type validation |

## Safety

- This runbook does not authorize or perform a migration.
- Do not run the proposal SQL.
- Do not install PostGIS, change grants, enable flags, import geometry, or deploy a Worker as part of preflight.
- No Quick Count and no voter-level personal data.
