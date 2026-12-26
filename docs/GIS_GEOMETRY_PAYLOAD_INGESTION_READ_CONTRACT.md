# GIS Geometry Payload Ingestion and Read Contract

Date: 2026-12-26
Branch: `feat/gis-registry-v3-implementation-20261226`
Status: design contract only. No API route, ingestion function, database migration, or deployment is authorized by this document.

## Current implemented foundation

- `gis_dataset_geometry_payloads` is a proposal-only immutable table.
- One payload is permitted for each exact workspace + dataset + immutable version.
- Payload shape is limited to a GeoJSON FeatureCollection.
- Feature, vertex, canonical-byte, validator-version, and SHA-256 metadata are recorded.
- RLS is enabled and forced. There is no application table grant and no RLS policy, so direct application reads/writes remain default-deny.
- The dependency-free Worker validator bounds features, vertices, ring size, topology comparisons, and canonical JSON bytes.

This is storage structure only. It does not yet provide an ingestion path or a registered layer read API.

## Ingestion contract

A future ingestion command must:

1. Authenticate the request and resolve the active selected mandate using the existing trusted request-scope/session mechanism. Never accept subject, role, workspace membership, or mandate identity as client proof.
2. Require a dataset version in the same workspace and dataset, in submitted/eligible lifecycle state. The exact lifecycle transition and authorization command must be separately tested.
3. Enforce the source provenance and reuse permission for the intended operation. A checksum proves byte identity, not legal permission.
4. Parse a bounded request body before materializing a large object. Reject unsupported CRS, geometry types, malformed coordinates, invalid rings, topology budget exhaustion, excessive feature/vertex counts, and oversized canonical output.
5. Run `validateSyntheticGeometry` (or a separately reviewed production validator) and compute the canonical SHA-256 on the server. Never trust client-supplied counts, digest, validator version, or CRS.
6. Insert the canonical FeatureCollection and server-computed metadata as one transaction-bound operation. The database must bind the inserted row to the exact workspace/dataset/version and authenticated storing mandate.
7. Enforce one payload per exact version. Retries with the same request identity and canonical digest must be idempotent; a reused request identity with a different digest must conflict deterministically.
8. Keep the payload immutable. Corrections require a new immutable dataset version and a new approval/grant lifecycle; no in-place payload replacement.

## Read contract

A future read command must authorize and fetch in the same `scopePostgres` transaction. It must bind the exact workspace, currently selected active mandate, dataset, and immutable version. Authorization requires:

- the exact selected mandate is active and resolves from the authenticated server-side session;
- the dataset is not archived;
- the exact version is approved for UAT;
- at least one exact `all_features` grant exists for the selected mandate + dataset + version;
- no revoke event references that grant;
- the version's reuse status and permitted/intended operations allow `view_service`.

The database function must return only the exact authorized payload. No workspace-wide enumeration, grant-recipient listing, or fallback to role-only access is allowed. Missing, ambiguous, stale, revoked, mismatched, or errored context must fail closed.

After retrieval, the Worker must canonicalize the returned JSON using the same versioned canonicalization algorithm and compare the computed SHA-256 and byte count with stored metadata before returning any geometry. A mismatch must return a generic integrity failure, emit a redacted audit event, and never serve the payload.

## Database function security gate

Before a function can write or return geometry, isolated PostgreSQL 17.12 tests must prove:

- dedicated NOLOGIN/NOSUPERUSER/NOBYPASSRLS owner and no unintended role membership;
- fixed safe search_path, schema-qualified objects, and exact EXECUTE ACL;
- no direct application SELECT/INSERT/UPDATE/DELETE on the payload table;
- function cannot be used to enumerate arbitrary workspaces, datasets, versions, or mandate grants;
- exact selected mandate, workspace, dataset, and version are checked internally;
- grant/revoke/archive/mandate-revocation races serialize correctly;
- request replay with same/different canonical payload is deterministic;
- direct UPDATE/DELETE is rejected, and new versions do not inherit old grants.

Do not install PostGIS or use a SECURITY DEFINER owner with superuser/BYPASSRLS privileges to shortcut these checks.

## API and frontend gate

Only after the database boundary passes may a Worker endpoint be added. It must use bounded response sizes, no-store caching, explicit provenance and `synthetic/official` labels, and stable error semantics. The frontend map must not infer official geography from fixture or catalog data and must not treat UI roles as authorization.

## Explicit non-goals

No staging or production migration, PostGIS extension, official BIG/KPU import, external data redistribution, tile service, public map route, campaign/Quick Count analytics, or personal voter-location data is included. Those require separate source-rights, privacy, security, and Product Owner approval.
