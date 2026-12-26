# GIS Registry Publisher / Steward Model — Design Review

Status: proposal only; no migration authorization.
Branch: docs/gis-source-governance-20261226
Target PostgreSQL: 17.12

## Problem in current proposal

`gis_datasets.publisher` is constrained to `BIG`, `KPU`, or `other_reviewed`, and a CHECK forces administrative_boundary to BIG. This conflates the organization that produced the dataset with the portal or service that hosts/distributes it. It cannot truthfully represent a DKI-produced layer hosted by a DKI agency service.

## Recommended metadata model

Replace the publisher enum/check with explicit source provenance fields on `gis_datasets`:

- `producer_name text NOT NULL`: organization identified by source metadata as producing/authoring the dataset.
- `steward_name text NOT NULL`: organization responsible for maintaining/distributing the source, when distinct; may equal producer.
- `source_portal text NOT NULL`: human-readable portal/service name.
- `source_url text NOT NULL CHECK (source_url ~ '^https://')`: exact layer/service metadata URL, not a generic homepage.
- `source_item_id text`: stable portal item/layer identifier where available.
- `reuse_status text NOT NULL CHECK (...)`: controlled values `unknown`, `permission_required`, `permission_requested`, `permission_granted`, `open_license_verified`, `prohibited`.
- `reuse_evidence_ref text`: immutable evidence pointer; mandatory when status is permission_granted/open_license_verified/prohibited.
- `attribution_text text`: exact attribution requirement from source metadata/terms; do not synthesize.
- `metadata_checked_at timestamptz NOT NULL`: time the source metadata/terms were checked.

Do not use free-form publisher aliases to drive authorization. Keep `dataset_kind` independent of producer identity. If electoral datasets require KPU provenance, validate that as a separate dataset-specific policy backed by source evidence rather than a universal publisher CHECK.

## Version-specific provenance

The exact artifact can change independently of the dataset identity. Add to `gis_dataset_versions`:

- `source_artifact_url text NOT NULL CHECK (source_artifact_url ~ '^https://')`
- `source_metadata_url text NOT NULL CHECK (source_metadata_url ~ '^https://')`
- `source_item_version text`
- `retrieved_at timestamptz NOT NULL`
- `source_license_name text`
- `source_license_url text`
- `reuse_evidence_ref text NOT NULL`
- `attribution_text text NOT NULL`

Keep artifact SHA-256 and normalized SHA-256. A checksum proves byte identity, not legal permission. Approval must fail unless reuse evidence explicitly demonstrates a permitted use for the proposed operation (viewing, caching, downloading, mirroring, transformation, and redistribution are distinct).

## Approval invariant

For `approved_for_uat`, require:
1. source metadata and artifact URL are exact and reachable;
2. producer and steward are sourced, not inferred;
3. reuse status is `permission_granted` or `open_license_verified`;
4. evidence covers the intended use (including server-side copy/mirroring if applicable);
5. attribution text is captured;
6. CRS, feature codes, topology, checksum and feature inventory are verified;
7. human reviewer and review date are recorded.

A public FeatureServer endpoint or GeoJSON query capability alone is not proof of an open license.

## DPMPTSP candidate record (not approved)

- Service: DPMPTSP DKI Jakarta ArcGIS FeatureServer.
- Layer: Batas Administrasi Kelurahan DKI Jakarta (layer 0).
- Metadata describes polygon geometry, 85 features, GeoJSON query format, WKID 32748.
- Layer metadata exposes candidate code/name attributes: `wadmkd`, `wadmkc`, `wadmkk`, `kdepum`, `kdcpum`, `kdpkab`.
- Copyright Text is blank in the inspected layer metadata.
- No written reuse permission or explicit license evidence is currently recorded.

Therefore set reuse_status=`unknown`; do not bulk export, persist, mirror, or redistribute geometry. Ask the source steward to confirm permission and attribution in writing.

## Required SQL test matrix before numbered migration

### Schema constraints
- Reject blank producer, steward, portal, artifact URL, metadata URL.
- Reject non-HTTPS URLs.
- Reject unsupported reuse_status.
- Reject approval with reuse_status unknown/permission_requested/prohibited.
- Reject approval without reuse evidence and attribution.
- Accept distinct producer and steward for a DKI agency dataset.
- Accept producer=steward for a single-agency dataset.

### Security and authorization
- Worker role has SELECT only; no direct INSERT/UPDATE/DELETE.
- PUBLIC cannot execute SECURITY DEFINER command functions.
- Helper functions are not executable by PUBLIC or Worker.
- Workspace isolation and actor context are enforced.
- Revoked/expired actor cannot submit or approve.
- Target mandate revoke races serialize against scope grant/revoke.
- No source URL can be used to trigger server-side arbitrary fetch/SSRF from the database.

### Lifecycle and idempotency
- Identical request UUID + payload returns the original result.
- Same request UUID + changed payload fails.
- Only submitted versions can be decided.
- An approved version cannot bypass evidence gates.
- Concurrent approval/rejection/archive permits one valid terminal decision.
- Revoke is append-only and cannot be duplicated.

## Scope boundaries

This design does not authorize:
- PostGIS installation;
- geometry table creation or import;
- external data fetch from the Worker;
- staging migration;
- production changes.

Next engineering step: update the proposal SQL and its dedicated PostgreSQL 17.12 disposable test harness to this model, then review all SECURITY DEFINER ownership/ACL and concurrency cases before requesting staging approval.
