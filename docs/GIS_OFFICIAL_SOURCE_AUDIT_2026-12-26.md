# Jakarta GIS Official Source Audit — 2026-12-26

Branch: `feat/gis-01-jakarta-foundation`
Status: public-source discovery and metadata audit only. No source file was downloaded, imported, transformed, or approved.

## Executive decision

The public sources confirm useful discovery candidates, but they do **not** yet provide a complete, verified, legally approved Jakarta polygon package for AYN.

- BIG provides national administrative boundary services and metadata. The inspected 2023 administrative area metadata is a useful candidate, but its exact Jakarta feature extract, feature-code inventory, license/redistribution terms, and topology report still need direct verification.
- Jakarta Satu provides official local geospatial discovery and a 2025 tabular dataset describing kelurahan boundaries, but that dataset is not itself a polygon geometry package.
- KPU Open Data provides the 2024 Dapil territorial dataset as XLSX, not a verified polygon package. PKPU 6/2023 is the legal reference for 2024 Dapil, not a substitute for geometry.
- No candidate should be promoted to an AYN official layer based only on a web map, tabular boundary descriptions, a screenshot, or third-party SVG.

## 1. BIG — Badan Informasi Geospasial

### Candidate A: administrative area service, 2023 edition

Public metadata:
- Resource: `ADMINSITRASI_AR_KABKOTA`
- Edition: 2023, edition date 2023-09-07
- Scale: 1:50,000
- Spatial representation: vector
- Update frequency: annually
- Metadata describes area boundary inputs including RBI 1:25,000/1:50,000, adjudication results, Kemendagri digital boundaries, Permendagri decisions, coastline, and national boundary inputs.
- Metadata explicitly warns that indicative-status boundaries cannot be used as legal references.
- The metadata abstract also describes topology issues in a related `ADMINISTRASI_LN` line feature set (intersecting/unconnected line ends). Do not generalize that statement into a quantified polygon defect report; obtain the actual layer-specific validation report.

Links:
- Metadata: https://geoservices.big.go.id/rbi/rest/services/Hosted/Wilayah_Administrasi_Kabupaten__Kota/FeatureServer/0/metadata?f=html&format=default
- Service: https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/Administrasi_AR_KabKota_50K/MapServer
- A separate BIG service inspected for Kabupaten/Kota boundary lines advertises GeoJSON query support and spatial reference WKID 4326: https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/Administrasi_LN_KabKota_50K/MapServer/0

Assessment:
- **Candidate for investigation only**, not a ready Jakarta kelurahan polygon release.
- The inspected area service name and metadata identify Kabupaten/Kota. Do not assume it contains kelurahan polygons.
- The line service is polyline geometry, not area polygons. Do not use it to fill administrative polygons without an authoritative and reviewed construction process.
- The inspected service metadata reports EPSG/WKID 4326 for the line service. This does not establish the CRS of every other service or a future downloaded file.
- Before intake, inspect exact layer IDs, geometry types, edition, Jakarta feature coverage, publisher codes, status/indicative flags, service terms, and downloadable artifact checksum.

## 2. Jakarta Satu / Satu Data Jakarta

### Candidate B: Batas Wilayah Provinsi DKI Jakarta

Dataset page:
https://satudata.jakarta.go.id/dataset/batas-wilayah-provinsi-dki-jakarta

Visible metadata:
- Publisher/source unit: Biro Pemerintahan Sekretariat Daerah.
- Description: inter-kelurahan boundary information, stated as according to Kepgub 171/2007.
- Period shown in preview: 2025.
- Metadata created 2025-01-23; updated 2026-03-12; file data updated 2026-02-26.
- Update schedule: annually; classification: open.
- Preview contains 533 rows and fields for wilayah, kecamatan, kelurahan, and textual north/east/south/west boundary descriptions.
- The page reports no map preview data for this dataset.

Assessment:
- This is useful local administrative metadata and a cross-check source for names and textual boundary descriptions.
- The preview is tabular text, not polygon geometry. It must not be loaded into the spatial feature store as if it were a GeoJSON/Shapefile.
- The reference to Kepgub 171/2007 and annual period field need clarification from the data custodian: determine whether 2007 is the legal basis, whether the geometry has changed, and what the 2025 period means.
- Request the actual spatial layer/file, feature-code specification, CRS, edition/change history, and reuse/derivative terms from the custodian before any import.

Portal context:
https://jakartasatu.jakarta.go.id/geoportal/informasi/tentang

Jakarta Satu describes itself as the spatial data portal integrating datasets from Jakarta regional agencies and cites the national geospatial and One Map policy framework. Public visibility is useful for discovery, but it does not by itself establish the license or completeness of a particular layer.

## 3. KPU — electoral districts

### Candidate C: 2024 Dapil territorial dataset

KPU Open Data:
https://opendata.kpu.go.id/ds/190

The public listing identifies:
- Title: Data Wilayah Penyusunan Daerah Pemilihan Pemilu 2024.
- Coverage description: DPR RI, DPRD Provinsi, DPRD Kabupaten/Kota.
- Resource presented: XLSX.
- Portal disclaimer: data may be used freely without changing its contents and with source attribution.

Assessment:
- This is a structured territorial/reference dataset, not verified polygon geometry.
- Preserve the original XLSX and its rows unchanged if it is later used for reference. Do not treat the spreadsheet as a spatial layer.
- The public listing does not establish a polygon schema, CRS, geometry precision, or a feature-level geographic crosswalk.
- Treat 2024 Dapil as historical only.

Legal reference:
https://jdih.kpu.go.id/peraturan-kpu/detail/dSgKXI6JE7p4QLmZ1pbrp1k3aWxxL0tOWlBxWnVOaGtNQlpYaGc9PQ

PKPU No. 6 Tahun 2023 is the legal instrument for 2024 DPR RI, DPRD Provinsi, and DPRD Kabupaten/Kota districting and seat allocation. It defines the 2024 Dapil context; it is not a downloadable boundary geometry dataset.

KPU One Map page:
https://satupetadata.kpu.go.id/hasil_perhitungan

This page describes election-result maps and states that its map reference is BIG and that it is intended for KPU's One Map Data Pemilu. It is not evidence that a reusable Dapil polygon export is available for AYN. Avoid election-result layers for this GIS foundation.

## 4. Candidate register

| Candidate | What is verified publicly | Missing before AYN intake | Disposition |
|---|---|---|---|
| BIG 2023 administrative area service | Edition metadata, 1:50,000 scale, vector, annual update, indicative-boundary warning | Exact Jakarta layer/coverage, feature codes, file checksum, terms, polygon topology report | Investigate |
| BIG administrative line service | Polyline geometry, advertised WKID 4326, query formats | Polygon product, exact edition/license, topology/continuity validation | Reference only |
| Jakarta Satu 2025 boundary dataset | Open tabular data, 533 preview rows, textual boundary fields, custodian | Actual geometry artifact, CRS, feature codes, legal/currentness clarification, reuse terms | Attribute cross-check only |
| KPU 2024 Dapil XLSX | Open Data listing, XLSX, coverage levels, attribution disclaimer | Actual file checksum/schema, official geographic codes/crosswalk, separate validated polygon source | Historical reference only |
| PKPU 6/2023 | Legal Dapil and seat-allocation instrument for 2024 | Geometry artifact (not its purpose) | Legal reference only |

## 5. Required evidence request

Before a Product Owner approves an official dataset intake, obtain:

1. Exact downloadable file or service layer and stable source URL.
2. Publisher/custodian confirmation, edition, publication/retrieval date, and jurisdiction.
3. SHA-256 of the exact original bytes and archive manifest.
4. License/reuse terms covering storage, transformation, display, and redistribution.
5. Geometry type, CRS/SRID, datum, coordinate dimensions, and scale/resolution.
6. Official feature-code inventory and hierarchy.
7. Status of each boundary (definitive/indicative where applicable) and legal references.
8. Topology/coverage report, known exceptions, and documented update history.
9. Attribution text and any required disclaimer.
10. Human review sign-off by the data owner/custodian or authorized reviewer.

## 6. Implementation decision

- Do not import any of these candidates yet.
- Do not create a geometry migration or install PostGIS based on these web pages.
- Do not scrape map tiles or reverse-engineer private service endpoints as a substitute for a permitted download.
- Do not infer kelurahan polygons from text boundary descriptions or polyline features.
- Do not treat third-party rendered maps as authoritative geometry.
- Keep BIG administrative boundaries and KPU electoral boundaries as distinct datasets and versions.
- Continue to use synthetic fixtures only for UI/contract tests; never label them as official Jakarta geography.

Next safe step: request and verify the exact Jakarta kelurahan polygon artifact and its reuse terms from BIG/Jakarta Satu, while keeping KPU 2024 Dapil as a separately versioned historical reference until an official polygon source and legal crosswalk are verified.

## Sources reviewed

- BIG 2023 administrative area metadata: https://geoservices.big.go.id/rbi/rest/services/Hosted/Wilayah_Administrasi_Kabupaten__Kota/FeatureServer/0/metadata?f=html&format=default
- BIG administrative area service: https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/Administrasi_AR_KabKota_50K/MapServer
- BIG administrative line layer: https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/Administrasi_LN_KabKota_50K/MapServer/0
- Jakarta Satu boundary dataset: https://satudata.jakarta.go.id/dataset/batas-wilayah-provinsi-dki-jakarta
- Jakarta Satu portal context: https://jakartasatu.jakarta.go.id/geoportal/informasi/tentang
- KPU Open Data 2024 Dapil: https://opendata.kpu.go.id/ds/190
- JDIH KPU PKPU 6/2023: https://jdih.kpu.go.id/peraturan-kpu/detail/dSgKXI6JE7p4QLmZ1pbrp1k3aWxxL0tOWlBxWnVOaGtNQlpYaGc9PQ
- KPU One Map Data Pemilu: https://satupetadata.kpu.go.id/hasil_perhitungan

Web discovery is not legal review and does not substitute for custodian confirmation. All findings above are source-discovery findings, not approval to ingest or redistribute.
