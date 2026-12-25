# GIS PostgreSQL Preflight — Result Interpretation Guide

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: documentation only. This guide does not execute SQL or change the database.

Run the companion read-only script:
`database/postgres/preflight/gis_migration_a_preflight.sql`

## 1. Safe execution and sharing

1. Open the intended AYN PostgreSQL staging project, not the separate private-storage project.
2. Confirm the SQL editor is connected to the expected project and schema.
3. Run the complete script as a read-only inspection. It begins a READ ONLY transaction and ends with ROLLBACK.
4. Capture result grids for each SELECT, including empty result grids.
5. Before sharing, remove project identifiers if desired and always remove any credentials, cookies, session tokens, authorization headers, private URLs, or personal data. The script should not return raw session tokens.
6. Do not run a modified version that adds `SELECT current_setting('ayn.session_token')`, reads token values, or prints session rows.
7. Do not use service-role keys or paste credentials into GitHub.

The preflight's `current_user` and connection settings describe the SQL Editor connection. They do not prove that it is the same role or connection path used by Cloudflare Worker/Hyperdrive. Role privilege catalog checks name the Worker role but do not impersonate it.

## 2. Expected evidence

| Result set | What to inspect | Safe interpretation |
|---|---|---|
| Server | database, role, schema, version | Confirm target project and PG17.12 |
| Extensions | PostGIS rows | Empty means not installed; expected today |
| Roles | role attributes | Worker role must not be superuser or BYPASSRLS |
| Constraints | mandate/workspace keys | Verify actual staging schema, do not infer from D1 |
| Columns | identity/session/mandate columns | Confirm resolver dependencies exist |
| staging_actor | signature, owner, volatility, SECURITY DEFINER, definition | Inspect token hashing, expiry, revocation, mandate resolution |
| GIS tables | RLS/FORCE flags | Registry and observation tables must be reviewed individually |
| Policies | USING / WITH CHECK | Ensure policies match intended role and workspace boundary |
| Triggers | trigger definitions | Check derived actor/observation fields and write guards |
| Grants | table privileges | Review least privilege for Worker role |
| GIS functions | definitions and ACL | Inspect SECURITY DEFINER search_path and execute grants |
| Membership | role membership edges | Unexpected inherited memberships require review |
| has_* privileges | schema/table/function booleans | Compare with intended Worker capabilities |
| function settings | proconfig and ACL | SECURITY DEFINER functions need pinned safe search_path |
| hash functions | digest/SHA-256 candidates | Identify actual hash function and extension schema |
| connection settings | isolation, row_security, search_path, timeout | Applies only to SQL Editor connection |

## 3. Session resolver acceptance

Do not mark the session boundary passed unless the actual PostgreSQL `staging_actor()` function demonstrates:

- It reads the transaction-local subject, token, and selected mandate settings.
- It rejects empty/missing context.
- It hashes the presented raw token with the same algorithm and encoding used at session creation.
- It matches only the resulting digest against `sessions.id_hash`; raw token is never stored.
- It checks exact subject, `revoked_at IS NULL`, and expiry against a trusted clock.
- It resolves exactly the selected mandate for the same subject and checks active start/expiry/revocation.
- It verifies the selected mandate belongs to the correct workspace and permitted hierarchy.
- It returns no raw token, digest, or secret-bearing diagnostic.
- It fails closed on missing session, invalid hash, ambiguous mandate, or SQL errors.

If `staging_actor()` is SECURITY DEFINER:
- owner should be a tightly controlled non-login role;
- function should pin `search_path` to trusted schemas (prefer `pg_catalog` and explicitly qualified application objects);
- untrusted roles must not have CREATE on any schema in its search path;
- EXECUTE grants should be narrow;
- function body must qualify sensitive relations/functions to avoid object-shadowing.

## 4. Worker role acceptance

The Worker role should not be superuser, have BYPASSRLS, own protected tables, or inherit broad roles. It should have only required schema usage, table operations, and function execution.

A positive `has_table_privilege` result is not automatically a defect: inspect each table and operation against the route design. Conversely, no table-level SELECT grant does not by itself prove the API is safe; SECURITY DEFINER helpers may expose data and need separate review.

RLS must be tested with the actual Worker execution role and transaction context. Catalog metadata is necessary but not sufficient.

## 5. GIS grant acceptance

Before any feature read route is implemented, demonstrate database enforcement of:
- exact workspace;
- exact selected active mandate;
- exact dataset and immutable version;
- version approved for UAT;
- active, unrevoked grant for that exact mandate/dataset/version;
- dataset not archived;
- authorization and feature retrieval in the same transaction.

Owner/assistant role or broad metadata visibility is not a substitute for an explicit dataset grant.

## 6. What an empty result means

- No PostGIS row: extension is not installed; do not install it as part of preflight.
- No `staging_actor()` row: stop; resolver absent or in a different schema/name and must be located before assessing session security.
- No GIS policy rows: inspect whether RLS is enabled and whether access is intentionally absent; do not infer permissive access.
- No membership rows: no direct membership edge is visible; inspect inherited/SET role paths and deployment configuration if relevant.
- No digest function row: inspect installed extensions/schema and session-creation implementation; do not guess algorithm.

## 7. Current gate

Until actual preflight result grids and the matching Worker-role execution evidence are reviewed:
- session hash verification: UNKNOWN;
- Worker effective privilege boundary: UNKNOWN;
- RLS end-to-end behavior: UNKNOWN;
- grant/revoke concurrency: NOT TESTED;
- GIS feature reads: NOT APPROVED;
- staging and production deployment: NO-GO.

No SQL execution, DDL, DML, role change, policy change, extension installation, feature import, or deployment is authorized by this guide.
