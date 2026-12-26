# GIS API Read-Route Audit

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: source inspection only; no runtime, database, deployment, or feature-flag changes.

## Purpose

Inventory the existing GIS-related read routes before introducing registry-backed Jakarta layers. This audit distinguishes synthetic rehearsal data and legacy catalog aggregates from future approved dataset consumption. A successful owner/assistant check is not, by itself, a grant to consume a registered dataset.

## Route inventory

| Route module | Current data | Access and release boundary | Classification |
|---|---|---|---|
| `apps/api/src/gis/catalog-gis-routes.ts` | Counts from `gis_catalog_activity_counts`, using the existing synthetic location catalog | Development profile only; release callback defaults to false; request is bound with `scopePostgres`; database function checks workspace/mandate context and owner/assistant role | Legacy synthetic aggregate; not a registered boundary/layer endpoint |
| `apps/api/src/gis/catalog-observation-routes.ts` + `postgres-catalog-observations.ts` | Captured snapshots of current catalog activity counts | Development profile only; enable callback defaults to false and staging mount additionally requires V3.3 + observations flag; owner/assistant workspace mandate; same-origin POST; bounded JSON; no-store responses | Synthetic observation history; not a registered dataset endpoint |
| `apps/api/src/gis/versioned-gis-fixture-routes.ts` | Persisted boundary/replay fixture records | Development profile only; mounted only when local `gisFixtureReads` is true; loopback-only runtime wrapper; verifies session, identity, selected active owner/assistant mandate and workspace | Synthetic boundary/replay rehearsal; explicitly `synthetic: true`, `official: false` |
| `apps/api/src/gis/fixture-boundary-registry.ts` | Synthetic boundary envelopes and lifecycle events | Verifies the bound actor/session and owner/assistant workspace mandate; workspace-scoped fixture IDs | Fixture registry only; publication does not make geometry official |
| `apps/api/src/gis/fixture-area-aggregate-release.ts` | Synthetic screened area aggregates | Fixture IDs only; boundary checksum/version must match fixture registry; owner-only append, owner/assistant read; minimum-count suppression in fixture output | Fixture-only aggregate; not an approved disclosure policy for real data |

## Findings

1. **No registry-backed production or staging layer read route was found in the inspected GIS route modules.** The three existing read families are synthetic catalog aggregates, synthetic observation snapshots, and synthetic fixture reads. They must not be described as real Jakarta administrative geometry or official GIS layer delivery.
2. **Existing owner/assistant authorization is not equivalent to dataset scope authorization.** The current catalog and fixture routes do not consume the new GIS registry scope-event model. Their existing role/workspace checks must not be copied as the authorization rule for future registered dataset reads.
3. **The GIS registry proposals are not mounted by these routes.** The registry SQL remains proposal-only. No route currently resolves an active grant from `gis_mandate_dataset_scope_events` before returning registered dataset content.
4. **The current scope proposal only supports `all_features`.** It does not establish district-specific or feature-allowlist access. A future API must not claim region-level restrictions until a validated feature inventory and matching authorization design exist.
5. **The catalog aggregate function is a legacy synthetic-location calculation.** Its location catalog and current-row coverage semantics are not a substitute for validated BIG/Jakarta Satu geometries or a spatial join.
6. **Fixture aggregate suppression is not a production privacy policy.** The fixture threshold and fixture-only payload constraints do not approve real population/electorate disclosure, differencing protection, or campaign analytics.

## Registry scope-read design review

The proposal schema and command functions were reviewed together with the route inventory.

- Scope grants are append-only events tied to a workspace, target mandate, dataset, and exact version. A revoke is a separate event pointing to the original grant.
- A read must match the caller's currently selected active mandate to `target_mandate_id`; matching only the user subject or workspace is insufficient.
- A grant is active only when the exact grant event has no corresponding revoke event. The read must also confirm that the dataset is not archived and that the exact version has an `approved_for_uat` decision.
- The current registry SELECT RLS policies expose registry metadata only to workspace owner/assistant mandates. They do not give a delegated target mandate a direct way to inspect its own scope events. A future data-serving route must not assume a direct SELECT by that mandate will work.
- Recommended design for a future read boundary: a narrowly scoped, fail-closed database authorization helper (or equivalent transaction-bound query) that validates the session and active selected mandate, checks the exact active grant, approved version, and non-archived dataset, then returns only an authorization decision or the permitted dataset rows. If implemented as `SECURITY DEFINER`, its owner, fixed search path, execute ACL, transaction-local actor context, RLS behavior, and row exposure must be verified on PostgreSQL 17.12 before use.
- The route must pass workspace, selected mandate, dataset ID, and version ID from validated server-side/request context as bound parameters. It must not accept a caller-supplied role, subject, or grant status as proof of access.
- Do not widen registry metadata RLS to all workspace mandates merely to make the read route work; that could expose registry metadata beyond the intended owner/assistant audience.
- Multiple grants may exist for the same target/dataset/version. Authorization should use an `EXISTS` condition for at least one unrevoked exact grant, rather than relying on a non-unique “latest grant” assumption.
- Version authorization is exact-version authorization. A new version must not silently inherit an earlier version's grant unless a separate inheritance rule is designed, reviewed, and approved.

This is a design contract, not an implemented database function or API route. The existing proposal SQL does not yet contain a scope-read helper.

## Required contract for any future registered layer/analytics read route

Before a route can serve registered dataset content, it must:

- authenticate the session and resolve the active actor/mandate from trusted server-side context;
- validate workspace and selected mandate against the requested dataset/version;
- resolve the currently approved-for-UAT version and its provenance;
- verify an active, non-revoked grant for that exact workspace, mandate, dataset, and version (or a separately approved inheritance/versioning rule);
- fail closed when the grant is absent, revoked, expired, mismatched, or the version is not approved;
- keep registry metadata visibility separate from feature/geometry consumption authorization;
- avoid interpreting `all_features` as a district-specific permission;
- return provenance and synthetic/official status explicitly, with no fabricated geometry;
- have positive and negative tests for cross-workspace, wrong mandate, revoked grant, unapproved version, archived dataset, and unauthorized role.

## Next verification

- Add source regression checks that preserve the current route boundaries and prevent synthetic fixture routes from being represented as official.
- When a registry-backed read route is designed, add tests for active dataset-scope enforcement at the query boundary, not merely at the route/UI boundary.
- PostgreSQL 17.12 tests using the exact runtime role are still required for effective RLS/ACL and concurrency behavior. PGlite/source tests do not replace them.

## Change boundary

This document records a static source audit and authorization design review only. No migration, DDL, database write, import, feature flag, staging/production mutation, merge, or deployment was performed. Quick Count remains excluded; no voter-level personal data or fabricated official geometry is authorized.


## 2026-12-26 follow-up: route wiring and regression guard

A fresh source inspection on `feat/gis-01-jakarta-foundation` confirms:
- `catalogGisRoutes` is mounted only inside the development-profile block. Its release callback is wired to the V3.3 flag, and the route itself additionally requires `APP_MODE==='development'`. The response labels its location catalog `synthetic`.
- `catalogObservationRoutes` is also mounted only in development and requires both V3.3 and `ENABLE_POSTGRES_STAGING_GIS_OBSERVATIONS==='true'`; its repository explicitly requires an owner/assistant workspace mandate and labels observations synthetic.
- `versionedGisFixtureRoutes` is mounted only when the local `gisFixtureReads` option is true. Its route requires development mode and loopback-only runtime host checks; persisted records are returned as `synthetic:true, official:false`.
- `fixtureBoundaryRegistry` describes itself as a disposable rehearsal; even its published lifecycle state does not activate a boundary.
- `fixtureAreaAggregateReleases` accepts only `synthetic_fixture` / `fixture_only` inputs and is not a real-data privacy or disclosure policy.
- `GIS_REGISTERED_DATASET_READ_DESIGN.md` remains design-only. It specifies exact selected active mandate + exact dataset/version + approved-for-UAT + unrevoked grant + non-archived dataset checks, but there is no feature storage table or serving route.

### Regression tests added

Extended `tests/unit/gis-api-read-route-boundary.test.ts` with two source-regression checks:
1. Ensure there is no registered dataset/geometry read path until storage and grant-bound authorization exist.
2. Ensure the offline DKI CSV audit utility remains local-only and preserves identifier strings.

The tests were added to source but have **not** been run. Do not report them as passing. They are static source assertions and do not prove PostgreSQL RLS, ACL, or concurrency behavior.

### Remaining gate before any GIS data-serving implementation

1. Complete a separate geometry/feature storage and provenance proposal; the registry alone does not contain geometry.
2. Implement the database-side exact-grant read predicate in a disposable PostgreSQL 17.12 environment with the actual Worker role and transaction-bound `scopePostgres` context.
3. Test revoked grants, mandate switching/revocation, wrong workspace/dataset/version, archived datasets, unapproved versions, and two-session grant/revoke races.
4. Only then implement a narrow API response contract and MapLibre adapter; do not expose raw feature service URLs or accept arbitrary layer/query parameters from the browser.
5. Keep the current MapLibre/PoraMap choice unchanged. No GIS UI or map library change is authorized by this audit.

No route, schema, database object, flag, deployment, or production setting was changed.


## 2026-12-26 follow-up: Worker request-scope transaction audit

### Verified implementation path

Files re-read on `feat/gis-01-jakarta-foundation`:
- `apps/api/src/postgres/request-scope.ts`
- `apps/api/src/postgres/client.ts`
- `apps/api/src/postgres-staging.ts`
- `apps/api/src/gis/catalog-gis-routes.ts`
- `apps/api/src/gis/catalog-observation-routes.ts`
- `apps/api/src/gis/postgres-catalog-observations.ts`
- `docs/GIS_REGISTERED_DATASET_READ_DESIGN.md`

The request-scope wrapper:
1. Takes the subject from the server-verified Cloudflare Access identity.
2. Takes the session cookie token from the request and selected mandate from the route's validated mandate ID.
3. Opens a database transaction for each scoped query (or one transaction for a multi-query repository operation).
4. Executes transaction-local `set_config(..., true)` for `ayn.subject`, `ayn.session_token`, and `ayn.mandate` before running the SQL operation.
5. Uses the transaction client passed into the callback; the normal query path does not execute the scoped SQL outside that transaction.

The PostgreSQL client implementation uses `READ COMMITTED` for `sql.begin` and sets a transaction-local 10-second statement timeout. This is compatible with the proposal's requirement that an advisory-lock waiter under READ COMMITTED can observe a row committed by the transaction it waited for, subject to actual PostgreSQL concurrency tests.

### Selected mandate trust boundary

The route parameter is not independently trusted as proof of authorization. It is passed into transaction-local context; database-side `staging_actor()` / `staging_actor(true)` must resolve the exact selected active mandate and verified session. The registered-dataset read design further requires exact workspace + selected mandate + dataset + immutable version + active grant + approved decision + non-archived dataset.

For catalog observations, the SQL CTE additionally constrains the resolved actor to the requested workspace and mandate ID and requires owner/assistant with no event/division scope. This is the synthetic observation feature's existing access rule; it is not a general GIS feature-read permission and must not be copied as a shortcut for dataset grants.

### Review notes / residual risks

- `scopePostgres` receives the raw session cookie token, not a hash. The database actor resolver must hash/compare it against the stored session hash internally; do not change this contract without reviewing the matching `staging_actor()` definition and auth tests.
- A route can only be as safe as the database resolver. The route must never accept subject, session token, or trusted workspace identity from request body/query.
- Multi-query authorization + feature retrieval must stay inside one scoped transaction. Do not authorize with one scoped query then fetch feature rows using the unscoped base client.
- The database client currently uses a pool size of one per created client. Do not assume this proves race safety; two-session PostgreSQL tests need two independent connections.
- This source audit does not prove Hyperdrive runtime role grants, RLS effective behavior, SECURITY DEFINER ownership, session-token hash comparison, or concurrent revoke/read semantics. The preflight SQL and exact Worker-role execution evidence remain outstanding.

### Regression checks added

Extended `tests/unit/gis-api-read-route-boundary.test.ts` with source checks for:
- transaction-local subject/session/mandate settings;
- the READ COMMITTED transaction wrapper and local statement timeout;
- no authorization based only on route parameters or UI roles;
- the exact selected mandate requirement in the registered dataset design.

These are static source assertions only. They have **not** been executed and do not constitute database security tests.

No Worker code, SQL proposal, database, role, feature flag, or deployment was changed.


## 2026-12-26 follow-up: session resolver evidence and preflight coverage

### Repository-source distinction

The repository's numbered `database/migrations/0001_identity_and_access.sql` is a SQLite/D1 migration, not the PostgreSQL staging schema. It defines a `sessions.id_hash` primary key with a 64-character check, plus subject, expiry, and revocation fields. It does **not** define PostgreSQL `ayn_office.staging_actor()`. Therefore the D1 migration must not be cited as proof of the live PostgreSQL resolver implementation.

The live PostgreSQL function must be inspected from the actual staging database catalog. The existing read-only preflight already retrieves `pg_get_functiondef(staging_actor)`; it was extended with:
- membership edges involving `ayn_staging_iam_agenda`;
- effective schema/table/function privilege checks for the Worker role;
- function owner, SECURITY DEFINER, per-function settings and ACL;
- installed `digest`/SHA-256 function candidates;
- transaction isolation, row_security, search_path, statement_timeout, and session_replication_role settings of the preflight connection.

The added connection-setting query is explicitly not proof of the Worker's Hyperdrive session settings. Likewise, `has_*_privilege` results describe catalog-effective privileges for the named role but do not impersonate the Worker or prove end-to-end RLS behavior.

### Evidence required to close the session-token question

The actual `staging_actor()` definition must demonstrate all of the following without exposing token values:
1. Read the transaction-local `ayn.subject`, `ayn.session_token`, and `ayn.mandate` settings.
2. Hash the presented token using the same algorithm/encoding used when sessions are created.
3. Match the hash to exactly one `sessions.id_hash` row.
4. Require matching subject, non-revoked session, and unexpired session.
5. Resolve the exact selected mandate for that subject, requiring active start/expiry/revocation state and correct workspace.
6. Fail closed for missing/empty settings, malformed token, missing session, ambiguous actor, or inactive mandate.
7. Avoid logging or returning the raw token/hash in errors or API responses.

A catalog inspection is necessary but not sufficient. Execute the read-only preflight using the same role/path as the Worker where safely possible, and separately test the function under the actual Worker transaction context using disposable identities and sessions. Never paste real session tokens into SQL editor history, GitHub, issue comments, or reports.

### Current conclusion

- Worker-side transaction-local propagation is verified from source.
- The repository's D1 session schema confirms the intended 64-character hash storage pattern only for D1; it is not proof of PostgreSQL staging schema.
- Live PostgreSQL `staging_actor()` implementation, effective Worker role, and RLS behavior remain unverified until preflight output is reviewed.
- No database connection or live SQL execution was performed in this checkpoint.

No schema, role, policy, function, credential, feature flag, or deployment was changed.


## 2026-12-26 follow-up: mounted catalog route classification corrected

A fresh read of `apps/api/src/postgres-staging.ts` confirms `catalogGisRoutes` **is mounted** inside the development-profile block, with its release callback bound to the V3.3 gate. The route itself also checks `APP_MODE==='development'`, and its callback defaults to false when used without an explicit gate.

The route returns a `catalog_activity_starts` metric and labels its location catalog as `synthetic`. It reads aggregate counts from the existing synthetic catalog function. It does not return GeoJSON, FeatureCollection, geometry, official administrative boundaries, or a registered dataset version.

The previous comment in `catalog-gis-routes.ts` saying that no entrypoint mounts the candidate was stale and has been corrected. The route remains a development-only synthetic aggregate; it must not be described as an official GIS layer.

A source regression assertion was added to check:
- the route remains mounted only inside the development profile and behind the V3.3 gate;
- the response remains explicitly synthetic and aggregate-only;
- no geometry/FeatureCollection payload is introduced by this route;
- the registered dataset design still records that Migration A has no geometry/feature table.

The assertion is source-level and has not been executed in this checkpoint. No endpoint behavior, data, database, flags, or deployment was changed.
