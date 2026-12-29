# Registered GIS Geometry Ingestion Contract

Date: 2026-12-26
Status: design contract; no ingestion endpoint, database write function, migration, or runtime release is implemented.

## Goal
Define the minimum safe path from an already registered, rights-reviewed dataset version to one immutable GeoJSON payload. This is not permission to download or import official data.

## Trust boundaries
1. The API authenticates the session and resolves the exact active selected mandate using the existing trusted request-scope mechanism. Client-supplied subject, role, workspace, or mandate claims are never authorization evidence.
2. The API parses bounded request bytes before JSON parsing. Enforce a hard 5 MiB body limit at the HTTP boundary and reject content types other than application/json.
3. The dependency-free geometry validator accepts only GeoJSON FeatureCollection containing Polygon/MultiPolygon in EPSG:4326, and enforces feature, vertex, ring, topology-work, canonical-byte, coordinate, ID, and ring-topology limits.
4. The canonical JSON string is hashed with SHA-256. The server, not the client, computes feature count, vertex count, canonical byte length, validator version, and checksum. A client-provided checksum is ignored.
5. The selected dataset/version must already exist in the same workspace. The version's rights evidence must explicitly permit the intended operation (at minimum store_copy and transform for this ingestion path) and the version must be approved for UAT. A checksum proves byte identity, not legal permission.
6. A database write function must re-resolve the active selected mandate from transaction-local verified session context and serialize against archive/version lifecycle changes. It must accept only exact workspace/dataset/version IDs and server-derived validation metadata.
7. The write must be atomic: insert exactly one payload for the immutable dataset version, or return a deterministic conflict if one already exists. No UPDATE or DELETE path is provided.
8. The payload remains unreadable directly by the application role. A separate exact selected-mandate read boundary must authorize the exact active grant, approved version, unrevoked grant, and non-archived dataset before returning content in the same transaction.

## Database contract
- Composite foreign key binds payload to (workspace_id, dataset_id, version_id).
- Unique constraint allows one payload per dataset version.
- FORCE ROW LEVEL SECURITY; no broad policy and no direct Worker SELECT/INSERT/UPDATE/DELETE grants.
- The ingestion function owner must be a dedicated NOLOGIN, NOSUPERUSER, NOBYPASSRLS role with pinned search_path, narrowly scoped table privileges, and EXECUTE ACL limited to the Worker role.
- The database must compare the server-computed canonical checksum and byte count to the supplied values only as integrity metadata; the database cannot independently prove that the original source artifact legally permits reuse.
- Archive, approval, rights status, and dataset-version identity must be checked under a lock order consistent with the existing command functions. Two-session tests must cover ingestion racing with archive, approval reversal/decision, and duplicate request replay.
- Payload identity is immutable. Corrections require a new dataset version and a new payload.

## Required tests before implementing a route
### HTTP and validator
- malformed JSON, wrong content type, oversized body, deeply nested/non-JSON values, invalid CRS, unsupported geometry types, invalid coordinates, ring self-intersection, shell/hole crossing, overlapping holes, topology budget exhaustion, canonical byte limit.
- Verify server derives all metadata and ignores caller-supplied checksum/counts/validator version.

### Authorization and provenance
- wrong workspace, wrong selected mandate, same-subject different mandate, inactive/revoked mandate, no approval, archived dataset, missing permission, permission_requested, prohibited reuse, missing store_copy/transform permission.
- An approved dataset with a grant is still not ingestible if its reuse rights do not permit storage/transformation.

### Database concurrency and idempotency
- concurrent duplicate payload inserts for one version: exactly one succeeds; second returns deterministic already-exists conflict.
- ingestion vs archive: no payload may become newly readable after archive wins.
- ingestion vs revoke/mandate revocation: no unapproved read visibility.
- identical request UUID and identical canonical payload hash returns the original outcome; same request UUID with different payload hash returns conflict.
- rollback leaves neither partial payload nor partially recorded evidence.

### Read path
- Exact grant is for same workspace + selected active mandate + dataset + version.
- Grant must be unrevoked, dataset not archived, exact version approved, and rights allow view_service.
- Authorization and payload read occur in the same database transaction.
- Missing row, ambiguous actor, stale version, forged GUC, RLS denial, and database error fail closed.

## Release gates
1. PostgreSQL 17.12 disposable tests for owner, RLS, ACL, transaction context, and concurrency.
2. Static review of the exact staging schema and request-scope integration.
3. UAT with synthetic fixture geometry only.
4. Separate Product Owner approval before any numbered migration, staging mutation, PostGIS extension, official data acquisition/import, or production deployment.

## Explicit non-goals
- No automatic source downloads or scraping.
- No PostGIS install or spatial query endpoint.
- No official BIG/KPU data import or assumption that public availability equals reuse permission.
- No feature allowlist, voter-level data, personal location data, Quick Count, or production GIS analytics.
- No client-side-only authorization or public tile URL.