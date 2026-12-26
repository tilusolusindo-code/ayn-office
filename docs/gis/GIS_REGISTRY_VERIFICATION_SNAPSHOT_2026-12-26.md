# GIS Registry — Verification Snapshot

Date: 2026-12-26  
Branch: `docs/gis-source-governance-20261226`  
Status: static inspection only; no SQL execution and no database mutation.

## Exact proposal revisions inspected

| File | Blob SHA | Lines |
|---|---|---:|
| `database/postgres/proposals/gis_migration_a_registry_v2.sql` | `4e4b43e918faafbd6aa580a76d37fb1c89641090` | 282 |
| `database/postgres/proposals/gis_migration_a_registry_commands_v1.sql` | `e762b157c05f7406328c77422b792e175466a541` | 455 |
| `database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql` | `c26ea9f68a844cd0942fe8097f73666266d70f6c` | 156 |

## Static contract check

| Required capability | Schema proposal | Command proposal | Result |
|---|---|---|---|
| Producer / steward separated | absent | absent | BLOCKED |
| Exact artifact URL and metadata URL per version | absent | absent | BLOCKED |
| Explicit reuse status | absent | absent | BLOCKED |
| Intended operations constrained by permitted operations | absent | absent | BLOCKED |
| Normalized immutable version evidence table | absent | absent | BLOCKED |
| Evidence write command bound to dataset/version | absent | absent | BLOCKED |
| Evidence refs JSON object contract | currently array | current command accepts array | BLOCKED |
| Existing publisher coupling removed | still present | still referenced | BLOCKED |

This confirms the SQL proposal files remain at the pre-implementation baseline. The design and PG17 test-plan documents describe the target contract, but they do not implement it.

## Decision

1. Keep PR #72 in draft.
2. Do not assign a numbered migration or apply SQL to staging/production.
3. Implement the schema, submit command, decision command, evidence writer, grants/RLS, and tests as one coherent change.
4. Parse and execute the package only on a disposable PostgreSQL 17.12 database with the AYN IAM dependencies.
5. Require all permission, replay, ACL, isolation, and concurrency tests to pass before requesting staging approval.

## Explicitly not claimed

- No PostgreSQL parser or runtime test has passed.
- No PostgreSQL 17.12 disposable instance was available for this check.
- No GIS migration was applied.
- No PostGIS extension or geometry import was performed.


## Follow-up contract commit

A single canonical implementation contract was added after this snapshot:

- File: `docs/gis/GIS_REGISTRY_V3_IMPLEMENTATION_CONTRACT.md`
- Commit: `74a38299e8c0ca8f2f58339649eab2b123e44c67`
- It resolves the vocabulary mismatch by adopting the design's exact reuse-status values and requires version-bound evidence, operation-scope checks, replay semantics, ACL/RLS and PostgreSQL 17.12 tests.

This is a design/acceptance contract only. The proposal SQL remains unchanged and the implementation blockers above remain open.
