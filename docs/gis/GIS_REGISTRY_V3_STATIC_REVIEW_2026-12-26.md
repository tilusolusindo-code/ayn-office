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
| Rollback / re-install failure / runtime ACL-RLS / replay / two-connection race tests | Not run |
| PostgreSQL 17.12 concurrency and RLS tests | Not run |

## Remaining blockers

1. **Do not execute on staging or production.** The isolated PostgreSQL 17.12 CI clean-install gate now passes, but it is not a runtime security/concurrency acceptance suite and does not authorize deployment.
2. The scope proposal still needs a full review against the V3 helper signatures, grant/revoke replay behavior, and concurrent revoke behavior.
3. Confirm the actual `staging_actor(true)`, `active_mandates`, mandate locking, and role ownership semantics from the current integration schema. Do not assume these dependencies from a proposal.
4. Confirm SECURITY DEFINER owner, search_path, function ACL, table ownership, RLS bypass/force-RLS behavior, and inherited role grants in a disposable database.
5. Approval records the evidence references and declared permitted/intended operation arrays, but a human reviewer must inspect the captured permission document and attest that it actually authorizes every intended operation. A checksum alone is not a legal permission.
6. Check request replay semantics for evidence and dataset creation against exact actor identity and full canonical payload; test changed-payload UUID reuse.
7. Add test coverage for rejected -> resubmit lifecycle if that transition is intended. Current decision sequence constraints only allow decision_no 1 and 2 per version; a returned/rejected version cannot simply be resubmitted without a deliberately designed next-version or decision-sequence model.
8. Add scope command tests for target revocation race, duplicate concurrent revoke, grant-vs-archive race, and revoked actor waiting on workspace lock.

## Required next gate

Clean-install and contract gates passed on disposable PostgreSQL 17.12 (run `51933764425`, commit `57013ae3`). Next run rollback/re-install failure, negative ACL/RLS, replay, and two-connection race tests, including grant-vs-archive and duplicate concurrent revoke. Confirm function owner/ACL and session-context semantics against the exact integration schema. Only then prepare a numbered staging migration for explicit Product Owner approval.

**No migrations were applied. No geometry was imported. No PostGIS extension was installed. Production remains NO-GO.**
