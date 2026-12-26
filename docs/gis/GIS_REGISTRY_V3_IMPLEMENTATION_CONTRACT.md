# GIS Registry V3 — Implementation Contract

Status: engineering contract only; not a migration and not an authorization to execute SQL.  
Target: PostgreSQL 17.12.  
Scope: registry metadata and approval evidence only. No geometry storage, PostGIS extension, external fetch, staging or production mutation.

## 1. Canonical vocabulary

The implementation must use the controlled values already specified by the publisher/steward design:

`reuse_status`:
- `unknown`
- `permission_required`
- `permission_requested`
- `permission_granted`
- `open_license_verified`
- `prohibited`

Do not introduce alternate spellings such as `permitted`, `restricted`, or `permission_approved`.

Operations are independent permissions, not one boolean:
- `view_service`
- `query_service`
- `download`
- `store_copy`
- `transform`
- `redistribute`
- `commercial_use`

The approval request must carry `intended_operations`; the database must prove that every intended operation is covered by the source permission evidence. An empty intended-operation set is invalid.

## 2. Dataset identity versus immutable version provenance

### `gis_datasets`
- `workspace_id`, `dataset_id`, `dataset_kind`, `jurisdiction_code`, `title`
- `producer_name`: source-attributed author/producer.
- `steward_name`: maintaining/distributing organization.
- `source_portal`: portal or service name.
- `source_url`: exact layer/service metadata URL, not a homepage.
- `source_item_id`: stable portal/layer identifier where available.
- `created_by_mandate_id`, `created_at`.

Remove the universal BIG/KPU publisher CHECK. Dataset kind must not imply producer. Any source-specific rule must be separately evidenced and scoped.

### `gis_dataset_versions`
Each version freezes the source artifact and the exact permission state reviewed:
- source release/item version and published date;
- `source_artifact_url`, `source_metadata_url`;
- producer, steward, portal and item-id snapshots;
- `retrieved_at`, metadata checked timestamp;
- license name/identifier and exact license URL;
- `reuse_status`, permitted operation array, intended operation array;
- exact attribution text and reuse evidence reference;
- validity dates, CRS, geometry format, feature count;
- artifact SHA-256 and optional normalized SHA-256;
- existing election year/electoral level fields.

A checksum proves byte identity only. It is never accepted as legal permission evidence.

## 3. Version-bound evidence ledger

Create `gis_dataset_version_evidence` with composite FK `(workspace_id,dataset_id,version_id)` to the version row and primary key `(workspace_id,dataset_id,version_id,evidence_id)`.

Required fields:
- `evidence_kind`: license, attribution, checksum, CRS, topology, feature_codes, source_metadata, permission.
- `evidence_uri`: exact HTTPS source/document URI or a documented immutable internal evidence URI.
- `evidence_sha256`: optional SHA-256 of the captured evidence artifact.
- `captured_at`, `captured_by_mandate_id`, `notes`.

Evidence rows are append-only. Evidence must be added before the terminal decision; after approval/rejection/return, the version evidence ledger is closed. A correction requires a new version ID.

Approval must resolve each evidence reference against this table for the same workspace, dataset and version. A free-form non-empty string is not evidence.

## 4. Approval invariant

`approved_for_uat` is permitted only when all are true:
1. `reuse_status IN ('permission_granted','open_license_verified')`.
2. `intended_operations` is non-empty and is a subset of `permitted_operations`.
3. Evidence includes license/permission, attribution, checksum, CRS, topology and feature-code inventory; source metadata evidence must also be present.
4. Every referenced evidence ID resolves to an evidence row attached to this exact version and has the expected evidence kind.
5. Artifact and metadata URLs are HTTPS and source item/version snapshots are populated.
6. Attribution text is non-empty and is captured verbatim from the source terms.
7. Human reviewer identity, mandate and decision timestamp are recorded.
8. A returned, rejected, archived or already decided version cannot be approved.

No approval may be inferred from a public service endpoint or successful GeoJSON query.

## 5. Command/API contract

Keep direct table writes revoked from PUBLIC and the Worker role. Expose SECURITY DEFINER commands only after ownership, fixed search_path and EXECUTE ACL review.

Required commands:
- `gis_create_dataset(... immutable identity ...)`
- `gis_submit_dataset_version(... full provenance + immutable version facts ...)`
- `gis_record_dataset_version_evidence(... version-bound evidence ...)`
- `gis_decide_dataset_version(... action + evidence IDs ...)`
- existing archive and scope commands, if included in the same release.

Every mutating command:
- derives actor from `staging_actor(true)`;
- locks workspace before mandate rows;
- revalidates active actor after lock;
- locks dataset/version rows in deterministic order;
- takes request advisory lock;
- stores a complete canonical request payload;
- returns the original result only for exact request UUID + exact payload + same actor;
- rejects UUID reuse with any changed field;
- performs no dynamic SQL or URL fetch.

## 6. PostgreSQL 17.12 acceptance matrix

| ID | Test | Expected |
|---|---|---|
| GIS-PROV-01 | producer differs from steward | accepted |
| GIS-PROV-02 | blank producer/steward/source portal | rejected |
| GIS-PROV-03 | HTTP artifact or metadata URL | rejected |
| GIS-PROV-04 | unknown or permission_requested reuse status | approval rejected |
| GIS-PROV-05 | permission_granted with missing store_copy permission while intended | approval rejected |
| GIS-PROV-06 | open_license_verified with intended operations outside license scope | approval rejected |
| GIS-PROV-07 | checksum without permission evidence | approval rejected |
| GIS-PROV-08 | evidence ID belongs to another version | approval rejected |
| GIS-PROV-09 | evidence mutation after decision | rejected |
| GIS-PROV-10 | same request UUID and identical payload/actor | original result replayed |
| GIS-PROV-11 | same request UUID with changed URL, permission, hash or reason | conflict |
| GIS-PROV-12 | revoked actor waits behind workspace lock | denied after revalidation |
| GIS-PROV-13 | concurrent approve versus reject/archive | one terminal outcome |
| GIS-PROV-14 | PUBLIC executes command/helper | denied |
| GIS-PROV-15 | Worker direct INSERT/UPDATE/DELETE | denied |
| GIS-PROV-16 | cross-workspace dataset/version/evidence reference | denied |
| GIS-PROV-17 | same producer and steward | accepted |
| GIS-PROV-18 | invalid or empty intended operation set | rejected |

All tests must run against PostgreSQL 17.12 with the actual AYN IAM dependencies loaded into a disposable database. Mocking `staging_actor(true)` alone is insufficient for concurrency and mandate-revocation acceptance.

## 7. Gate and rollback

- First implement the proposal in a dedicated feature branch; do not edit the current docs-only branch in place.
- Use a single coherent commit for schema, commands, ACL/RLS and tests.
- Run SQL parser, clean install, rollback, repeat-install failure checks, and the full acceptance matrix on disposable PostgreSQL 17.12.
- Static security review must verify every SECURITY DEFINER owner and ACL.
- Only after all tests pass, request explicit Product Owner approval to prepare a numbered staging migration.
- Production remains NO-GO until staging UAT and backup/restore gates are separately accepted.

## 8. Current known blocker

The current proposal files still use the legacy `publisher` field and array-shaped `evidence_refs`; they do not yet contain the producer/steward snapshots, version-bound evidence ledger, reuse-status operation checks, or evidence writer command. This contract is not evidence that those changes have been implemented.
