# Jakarta Polygon Layer Technical Review — 2026-12-26

Branch: `feat/gis-01-jakarta-foundation`
Status: public REST metadata inspection only. No feature query/export/download/import was completed. No geometry was changed or approved.

## Executive result

Two concrete polygon candidates are now identified:

1. BIG national village/kelurahan boundary layer, edition Semester I 2025, in EPSG:4326.
2. DKI Jakarta DPMPTSP hosted kelurahan boundary layer, in EPSG:32748, with administrative names and PUM code fields.

Neither is ready for AYN ingestion. BIG's inspected layer exposes only OBJECTID and WADMKD in its public layer schema, so its feature identity and administrative parent/code attributes are insufficient for a safe authoritative join. The DPMPTSP layer has useful code fields but its inspected metadata does not disclose the edition/date, legal provenance, data custodian approval, or reuse license. Treat it as a local comparison candidate pending written source confirmation.

## 1. BIG national polygon candidate

Service:
https://geoservices.big.go.id/gis/rest/services/DAPIG/Prioritas_Sekolah_Terintegrasi/MapServer/8

Public layer facts:
- Layer: `Desa Kelurahan`, ID 8.
- Geometry: polygon.
- Edition: Geodatabase batas wilayah administrasi desa/kelurahan Semester I 2025, described as an update of September 2023.
- Source spatial reference: WKID 4326.
- Z coordinates present; M absent.
- Query formats advertised: JSON and GeoJSON.
- Public field list in the inspected layer metadata: `OBJECTID`, `WADMKD` only.
- Max record count: 1,000.

The layer description says the edition incorporates updates from technical boundary verification, local-government inputs, synchronization to Kemendagri Decree 300.2.2-2138/2025 and amendment 300.2.2-2430/2025, among other inputs.

The same description explicitly records data limitations:
- Undefined areas remain for some islands and lakes.
- Some coded villages/kelurahan do not yet have spatial representation.
- Some expansions are not spatially drawn because they lack a region code.
- Some village/kelurahan boundaries have not been aligned to regency/city boundaries.
- Indicative boundaries may still include overlapping claims.

Technical consequence:
- The layer is a genuine polygon candidate, but the public schema as inspected does not expose a stable administrative code or parent hierarchy.
- `WADMKD` is a name, not a safe unique key.
- Do not join this layer to campaign, electoral, or administrative records using names alone.
- The public layer metadata has a blank copyright text field. This does not establish an open license or redistribution permission.
- Obtain the downloadable source geodatabase, full data dictionary, official code crosswalk, source/legal documentation, license/attribution terms, and a Jakarta-specific quality report before intake.

## 2. BIG RBI administrative boundary service

Service:
https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_WILAYAH/MapServer

The inspected layer ID 15, `Area Batas Wilayah Administrasi Desa/Kelurahan`, is **polyline**, not polygon. Its metadata has richer boundary-line attributes including feature code, administrative code fields, boundary class, boundary status, and legal-reference text.

Relevant coded values include:
- Boundary class: kelurahan/desa boundary.
- Boundary status: official reference, agreed result, not yet affirmed, and other.
- Boundary type: including inter-kelurahan and village/kelurahan combinations.

Technical consequence:
- This service can help investigate boundary-line provenance and status.
- It cannot be substituted for a polygon layer.
- Do not polygonize or fill these lines without an approved authoritative workflow and topology evidence.
- The inspected layer extent and field schema alone do not prove Jakarta coverage or completeness.

## 3. DKI Jakarta DPMPTSP hosted polygon candidate

Service:
https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/85

Public layer facts:
- Layer: `Batas Administrasi Kelurahan DKI Jakarta`, ID 85.
- Geometry: polygon.
- Spatial reference: WKID 32748.
- Query formats: JSON, GeoJSON, PBF.
- Advertised max record count: 2,000.
- Fields include `wadmkd` (kelurahan), `wadmkc` (kecamatan), `wadmkk` (city/regency), `kdepum`, `kdcpum`, `kdpkab`, `luaswh`, `srs_id`, and calculated shape area/length fields.
- Layer metadata does not expose a meaningful description, copyright text, publication/edition date, or license in the inspected response.

Technical consequence:
- This is currently the more useful Jakarta-specific comparison candidate because it is polygon geometry and exposes administrative name/code fields.
- WKID 32748 is not interchangeable with BIG's EPSG:4326. Any comparison requires a documented transformation pipeline and preserved source coordinates.
- Code-field presence does not prove code correctness, currentness, or equivalence with BIG/Kemendagri codes. Validate the exact code system and uniqueness.
- The layer's existence on a DPMPTSP GIS host does not by itself prove DPMPTSP is the legal boundary-data custodian or that the data can be redistributed.
- No feature count or individual feature query result is asserted in this review.

## 4. Comparison matrix

| Candidate | Polygon | CRS | Identity fields | Main unresolved issue | Current disposition |
|---|---|---|---|---|---|
| BIG Semester I 2025 Desa/Kelurahan | Yes | EPSG:4326 | OBJECTID, WADMKD | No stable code/parent fields in inspected public schema; quality exceptions; license | Primary authority candidate, intake blocked |
| BIG RBI layer 15 | No, polyline | EPSG:4326 | Rich line/status/code attributes | Not polygon; Jakarta coverage and source edition need proof | Provenance cross-check only |
| DPMPTSP Jakarta layer 85 | Yes | EPSG:32748 | Names plus KDEPUM/KDCPUM/KDPKAB | Edition, legal provenance, custodian, license, code validation | Local comparison candidate only |

## 5. Required next verification

Before requesting Product Owner approval for an import:

1. Ask BIG for the official Semester I 2025 geodatabase distribution package, full schema/codebook, license, attribution, and source checksum.
2. Ask DPMPTSP / Jakarta Satu data custodian to confirm the polygon layer's publisher, source dataset, edition, legal basis, code system, last update, and reuse/redistribution terms.
3. Obtain a read-only, bounded feature inventory for DKI Jakarta from both sources; record exact query filters, timestamps, feature counts, null/duplicate code counts, and returned checksums.
4. Verify whether `KDEPUM`, `KDCPUM`, and `KDPKAB` map to the applicable Kemendagri code release. Do not infer the code semantics from field names alone.
5. Compare features using verified codes, not display names; report unmatched, duplicate, null, and geometry differences for human review.
6. Check polygon validity, multipart handling, empty geometry, overlaps/gaps, coastline/island coverage, and consistency with the applicable official administrative hierarchy.
7. Obtain written approval for storage, transformation, display, derivative generation, and redistribution.
8. Keep original source bytes immutable and separately checksum every normalized output.

## 6. AYN decision

- No official layer is approved for import yet.
- No data query/export was successfully completed in this review.
- No file was downloaded; no source checksum or feature count is claimed.
- No PostGIS extension, database schema, object storage, API route, feature flag, or deployment was changed.
- No synthetic geometry may be relabeled as official.
- Keep administrative geometry separate from KPU Dapil geometry and version them independently.

## Sources

- BIG Semester I 2025 polygon layer metadata: https://geoservices.big.go.id/gis/rest/services/DAPIG/Prioritas_Sekolah_Terintegrasi/MapServer/8
- BIG RBI village/kelurahan boundary-line layer metadata: https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_WILAYAH/MapServer/15
- DPMPTSP Jakarta kelurahan polygon layer metadata: https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/85
- DPMPTSP Jakarta layer collection: https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/layers

Public REST metadata is discovery evidence, not legal authorization, official source certification, or a substitute for custodian confirmation.
