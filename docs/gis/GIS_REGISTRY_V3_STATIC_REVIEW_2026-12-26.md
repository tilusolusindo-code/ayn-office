# GIS Registry V3 — Static Review Snapshot

Date: 2026-12-26  
Branch: `feat/gis-registry-v3-implementation-20261226`  
Status: **NOT READY TO APPLY**. Proposal-only; no staging or production changes.

## Changes made in this review pass

- Repaired a duplicated, malformed DDL tail in `gis_registry_v3_schema.sql`; the file now has one evidence table, one decision table, and one terminal COMMIT.
- Added `gis_require_registry_actor_pair(text,text)` to the V3 command layer. It locks actor and target mandate rows in deterministic ID order and revalidates the actor after acquiring both locks.
- Updated the scope command proposal's dependency header to reference the V3 schema and command files.

Commits:
- `de13e4c` — remove invalid duplicate DDL tail.
- `da542d1` — deterministic actor/target mandate locking helper.
- `f566eeb` — align scope-command dependency documentation.

## Static checks performed

| Check | Result |
|---|---|
| Schema has a single COMMIT and one evidence/decision table | Pass after repair |
| Schema and command layer use version-bound evidence table | Pass |
| Command layer has public EXECUTE revokes and Worker grants | Present; ACL ownership still requires database verification |
| Scope helper is now defined in V3 command layer | Pass |
| Scope command dependency header points to V3 files | Pass |
| PostgreSQL 17.12 clean install (schema + command + scope proposal files) | Pass — GitHub Actions run `51933764425` |
| Vitest V3 contract suite | Pass — GitHub Actions run `51933764425` |
| Isolated PostgreSQL 17.12 clean install (schema + command + scope proposal files) | Pass — run `51934640709`, commit `6488bc06` |
| Vitest V3 contract suite, including pending-version archive guard | Pass — run `51934640709`, commit `6488bc06` |
| Negative ACL/RLS smoke (no session context: fail-closed reads, no direct table writes, no helper EXECUTE, required command EXECUTE, no BYPASSRLS/superuser) | Pass — run `51934640709`, job `160571306558` |
| Positive authenticated-session RLS visibility, cross-workspace isolation, Worker `gis_create_dataset()` invocation, identical replay, and changed-payload rejection | Pass — PostgreSQL 17.12 run `51935515349`, job `160574033409`; PR run `51935518726`, job `160574043098` |
| Positive test fixture rollback | Pass — transaction ends with `ROLLBACK` in both PostgreSQL runs |
| Full version/evidence/decision/archive lifecycle acceptance | Not run |
| Two-connection races (create/submit/evidence/decision/archive and scope grant/revoke) | Not run |

## Remaining blockers

1. **Do not execute on staging or production.** Clean-install, contract, negative ACL/RLS, positive authenticated-session RLS, cross-workspace isolation, Worker create command, and create replay checks pass in disposable PostgreSQL 17.12. They do not prove the full version/evidence/decision/archive lifecycle or concurrency safety.
2. The scope proposal still needs a full review against the V3 helper signatures, grant/revoke replay behavior, and concurrent revoke behavior.
3. Confirm the actual `staging_actor(true)`, `active_mandates`, mandate locking, and role ownership semantics from the current integration schema. Positive-session tests now exercise the owner context and Worker create command in an isolated synthetic database, but this is not a substitute for reviewing the exact deployed staging schema.
4. Confirm SECURITY DEFINER owner, search_path, function ACL, table ownership, RLS bypass/force-RLS behavior, and inherited role grants in a disposable database.
5. Approval records the evidence references and declared permitted/intended operation arrays, but a human reviewer must inspect the captured permission document and attest that it actually authorizes every intended operation. A checksum alone is not a legal permission.
6. Check request replay semantics for evidence and dataset creation against exact actor identity and full canonical payload; test changed-payload UUID reuse.
7. Add test coverage for rejected -> resubmit lifecycle if that transition is intended. Current decision sequence constraints only allow decision_no 1 and 2 per version; a returned/rejected version cannot simply be resubmitted without a deliberately designed next-version or decision-sequence model.
8. Add scope command tests for target revocation race, duplicate concurrent revoke, grant-vs-archive race, and revoked actor waiting on workspace lock.

## Required next gate

The latest push run `51935515349` and pull-request run `51935518726` both passed their contract and PostgreSQL 17.12 jobs. The positive-session job confirms own-workspace visibility, cross-workspace isolation, Worker dataset creation, identical replay, and changed-payload rejection; the synthetic transaction rolls back. Next add full version/evidence/decision/archive lifecycle tests and two-connection race tests for command replay and scope grant/revoke/archive interactions. Confirm function owner/ACL and session-context semantics against the exact integration schema. Only then prepare a numbered staging migration for explicit Product Owner approval.

**No migrations were applied. No geometry was imported. No PostGIS extension was installed. Production remains NO-GO.**
