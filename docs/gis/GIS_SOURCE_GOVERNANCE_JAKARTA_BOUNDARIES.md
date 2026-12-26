# GIS Source Governance — Jakarta Administrative Boundaries

Status: research decision / not an implementation approval  
Date: 2026-12-26  
Target: AYN Office GIS Migration A (staging only; production excluded)

## 1. Decision

Do not import or persist polygon geometry yet. Keep the existing GIS registry proposal metadata-only until the exact source artifact, publisher, reuse terms, download endpoint, version date, CRS, feature inventory, and checksum have been verified.

The current proposal explicitly excludes geometry storage and PostGIS. This is appropriate for the registry phase, but it must not be mistaken for a completed map-data pipeline.

## 2. Candidate source roles

### Jakarta Satu — primary candidate for DKI operational boundary reference

Official portal description says Jakarta Satu integrates spatial data from DKI Jakarta regional agencies and uses a single DKI base map; public information is updated periodically. Its Smart RDTR map exposes administrative boundary layers for province/city, district, urban village, RW, and RT.

References:
- https://jakartasatu.jakarta.go.id/geoportal/informasi/tentang
- https://jakartasatu.jakarta.go.id/geoportal/layanan/smart-rdtr/peta
- https://jakartasatu.jakarta.go.id/geoportal/informasi/panduan-teknis

Use as the first candidate for DKI-specific operational polygons only after the exact layer service, downloadable/exportable artifact, metadata, publisher, update date, attribution, and reuse terms are captured. Public visualization alone does not establish an open download license or permission to mirror the geometry.

### BIG / Ina-Geoportal — national reference and cross-check

Ina-Geoportal describes itself as a national geospatial sharing portal that renders data from source nodes. BIG's metadata guidance emphasizes metadata and quality information for geospatial datasets.

References:
- https://tanahair.indonesia.go.id/portal-web/
- https://tanahair.indonesia.go.id/portal-web/static/Metadata%20Editor%20v1.pdf

Do not hard-code publisher=BIG merely because BIG is the geospatial authority. Record the actual producing agency/publisher of each downloaded artifact. BIG can be the publisher only when the selected dataset's metadata identifies BIG as producer/publisher.

### Satu Data Jakarta — attribute/code cross-check

Use tabular administrative datasets for names, hierarchy, and official codes only where the dataset metadata identifies the source and date. A tabular dataset is not a substitute for polygon geometry.

## 3. Required evidence before a dataset can be approved for staging UAT

- Exact service/layer URL and source artifact URL.
- Publisher/producer and steward, recorded separately.
- Dataset title, identifier, version/update date, retrieval date.
- Terms of use / license evidence and required attribution.
- CRS authority and SRID; transformation procedure if needed.
- Geometry format and feature count.
- Administrative level and complete expected inventory (do not assume a count without an authoritative inventory).
- Stable feature code field and code-system evidence.
- Checksum of the exact downloaded artifact.
- Topology report: invalid geometries, gaps, overlaps, duplicate features, multipart handling, and coverage outside DKI.
- Known boundary disputes/indicative areas and a visible warning in map UI.
- Human review record and explicit staging-UAT approval.

## 4. Database preflight observations (staging, 2026-12-26)

Read-only preflight was executed against Supabase PostgreSQL 17.12.

- PostGIS and postgis_topology extensions were not present in pg_extension.
- The only existing table matching gis_% was ayn_office.gis_catalog_observations; RLS is enabled and FORCE RLS is false.
- Worker role ayn_staging_iam_agenda has USAGE on schema ayn_office and does not have CREATE.
- Worker role has SELECT on gis_catalog_observations; no write grants were returned for that table.
- The inspected campaign/delegation functions granted to the Worker role were not executable by PUBLIC.

Interpretation:
- No geometry storage capability is currently installed in this staging schema.
- Do not enable PostGIS, create GIS tables, grant additional privileges, or apply proposal SQL as part of source research.
- The preflight was read-only; no database state was changed.
- The final multi-query preflight runner returns the last result set only, so the explicit focused queries above are the evidence for the extension/table/privilege observations.

## 5. Proposal correction required

The current registry proposal constrains administrative_boundary publisher to BIG. Revise this before implementation so publisher/producer reflects the actual source metadata. The model should separate:
- publisher / producing organization,
- steward / portal hosting or distributing the data,
- source portal,
- source artifact URL,
- license and attribution evidence.

Keep dataset_kind validation independent from publisher identity. An official DKI polygon source must not be falsely recorded as BIG-produced solely to satisfy a CHECK constraint.

## 6. Implementation gates

1. Capture and review the exact Jakarta Satu boundary layer metadata and reuse terms.
2. Obtain the exact artifact or documented service endpoint and compute checksum.
3. Cross-check feature codes and hierarchy against a dated official administrative inventory.
4. Update registry schema/proposal and its tests to model producer vs steward correctly.
5. Run SQL and concurrency tests in disposable PostgreSQL 17.12, including SECURITY DEFINER owner/ACL, transaction-local actor context, idempotent replay, and mandate-revocation races.
6. Only after those pass, request explicit Product Owner approval for a numbered staging migration.
7. Geometry storage/PostGIS is a separate decision and migration; it is not implicitly authorized by registry approval.

## 7. Non-goals

- No production changes.
- No PostGIS installation.
- No geometry import.
- No automatic boundary adjudication.
- No voter-level profiling or Quick Count.
