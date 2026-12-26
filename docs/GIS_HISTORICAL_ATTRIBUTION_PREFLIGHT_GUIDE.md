# GIS Historical Attribution — Extended Preflight Result Guide

Date: 2026-12-26
Companion SQL: `database/postgres/preflight/gis_migration_a_preflight.sql`
Status: read-only evidence collection only.

The companion preflight now includes sections 10–15 for campaign/location tables. These queries inspect catalog metadata only; they do not read campaign row contents and do not change the database.

## Additional result sets

| Section | Result | Review |
|---|---|---|
| 10 | Target table existence, relkind, RLS/FORCE RLS, comments | Confirm exact table names and partition/view status |
| 10 | Column names, data types, nullability, defaults | Establish exact FK/type mapping; preserve codes as text |
| 11 | PK/unique/FK/check/exclusion constraints | Verify same-workspace/campaign integrity from actual constraints |
| 12 | RLS policies | Inspect USING and WITH CHECK for every command |
| 12 | Table grants | Compare Worker role operations with route requirements |
| 12 | Index definitions | Check lookup and uniqueness support; do not add indexes during preflight |
| 12 | Non-internal triggers | Identify derived values and immutability guards |
| 13 | Campaign authorization helper definitions | Inspect subject, mandate, workspace checks, lock order, SECURITY DEFINER, search_path, and EXECUTE ACL |

## Important interpretation

- A missing target table is evidence that this exact name is absent in schema `ayn_office`; it is not proof that no equivalent table exists under another name.
- An empty policy result is not enough to conclude data is accessible or inaccessible. Pair it with `relrowsecurity`, grants, views, helper functions and the actual Worker execution role.
- The SQL Editor connection's `current_user` is not automatically the Cloudflare Worker's Hyperdrive role.
- Catalog metadata does not establish runtime RLS behavior or two-session race safety.
- Function definitions may reveal implementation details. Review before sharing; redact secrets or environment-specific private values if any appear.
- Do not share session rows, raw token settings, credentials, cookies, or authorization headers. The preflight intentionally does not select session table contents.

## Output to return

Return result grids for sections 1–15, including empty grids. If the SQL editor only displays the last result, execute one section at a time while retaining the outer read-only transaction, or export all result grids. Do not modify the SQL to print session tokens or change database state.

## Gate remains

No executable attribution DDL should be drafted until the exact campaign/location keys, helper definitions, constraints, RLS, grants, and migration head are reviewed. No migration, extension, data backfill, storage change, feature flag, or deployment is authorized by this guide.


## Preflight hardening note

The SQL was hardened after static review:
- Campaign table existence checks now resolve the target schema first and join each relation by both name and schema OID, avoiding false matches from same-named objects in other schemas.
- Worker table/function privilege checks now return NULL when the referenced object is absent, rather than aborting the entire preflight. NULL means not applicable/not present; it is not a grant.
- The script remains SELECT-only inside a READ ONLY transaction and ends with ROLLBACK.

Latest SQL commit: `c3f3810`.


## Campaign and mandate function inventory

Sections 14–15 now enumerate all `ayn_office` functions whose names contain campaign, mandate, delegation, or revoke. The result includes overload signatures, definitions, owners, SECURITY DEFINER, function settings, raw ACL, and effective EXECUTE checks for the staging Worker role and PUBLIC.

This is deliberately broader than the known TypeScript call-site names. Review every returned function that mutates campaign plans/source links/catalog bindings or mandate authority. Function names alone do not establish semantics; inspect the SQL body and lock behavior.

The preflight remains catalog-only and read-only. Function definitions may be long; export complete result grids for review. Section 15 checks PUBLIC EXECUTE by expanding the effective function ACL (including PostgreSQL defaults) and checks the Worker role only when that role exists.
