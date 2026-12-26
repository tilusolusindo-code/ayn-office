# GIS Jakarta — Official Source Register and Intake Status

Audit date: 2026-12-25
Status: source discovery only; no data downloaded, transformed, imported, or activated.
Target: AYN Office V3.1 GIS, Jakarta-first.

## 1. Administrative boundaries — BIG

### Candidate source A: BIG RBI administrative boundary map service

- Publisher: Badan Informasi Geospasial (BIG).
- Service: `BATASWILAYAH/BATAS_WILAYAH/MapServer`.
- Official endpoint: https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_WILAYAH/MapServer
- Service metadata lists administrative polygon layers at province, kabupaten/kota, kecamatan, and desa/kelurahan levels (including polygon layers 12–15), with spatial reference EPSG:4326.
- BIG copyright is declared by the service.
- A separate BIG service `Administrasi_AR_KabKota_50K` describes a September 2023 administrative village/kelurahan geodatabase update and supports GeoJSON queries for kabupaten/kota polygons.
- BIG's RBI index download portal publishes open-data terms requiring clear BIG attribution and states data may be used, processed, integrated, and redistributed subject to those terms.

Candidate references:
- https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_WILAYAH/MapServer
- https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/Administrasi_AR_KabKota_50K/MapServer
- https://geoportal.big.go.id/indekspetarbi/

### Intake cautions

The existence of a public MapServer does not by itself complete official dataset intake. Before importing a specific Jakarta extract, record:
- Exact layer ID and feature query/filter.
- Data edition / last update and validity date.
- Publisher and copyright/attribution.
- Usage terms applicable to the exact service/export.
- Source CRS, returned geometry type, feature count, and source identifiers.
- Download/export timestamp and original artifact SHA-256.
- Geometry validity, topology, administrative code hierarchy, and reconciliation against the selected reference edition.

Do not mix administrative boundary lines with administrative area polygons. Select polygon geometry for choropleth, point-in-polygon and coverage analysis.

## 2. Jakarta local spatial reference — Jakarta Satu

- Publisher/operator: Pemerintah Provinsi DKI Jakarta.
- Portal: https://jakartasatu.jakarta.go.id/geoportal/informasi/tentang
- The portal describes itself as an integration of spatial data from Jakarta provincial agencies, publicly accessible and periodically updated, using a single provincial basemap.
- Potentially useful for local cross-checks, base context, and discovery of provincial datasets.

Intake status: reference/discovery only. Do not substitute Jakarta Satu layers for BIG administrative boundaries without recording the actual publishing agency, dataset title, edition, terms, and authoritative status for each layer.

## 3. Electoral boundaries — KPU

### 2024 election legal and publication references

- PKPU No. 6 Tahun 2023 is the legal instrument for 2024 DPR, DPRD Provinsi, and DPRD Kabupaten/Kota constituencies and seat allocation. It states the constituency maps are established by a KPU decision.
- KPU's 2024 public election portal publishes separate DPR and DPRD Provinsi Dapil lists for DKI Jakarta.
- The official 2024 DKI Jakarta KPU decision No. 100/2024 contains elected-candidate results by provincial DPRD constituency; decision No. 33/2024 concerns the provincial DPRD election results.
- These documents and tables are authoritative references for the 2024 election context, but they are not, by themselves, a validated machine-readable polygon dataset.

References:
- https://jdih.kpu.go.id/peraturan-kpu/detail/nGvMK0LGSNj-Ca3cnxtYMW95di9GSU1XUEZSMi9KaVhzWlBRVVE9PQ
- https://infopemilu.kpu.go.id/Pemilu/2024/Dapil_dpr
- https://infopemilu.kpu.go.id/Pemilu/2024/Dapil_dpr_prov
- https://jdih.kpu.go.id/data-provinsi/dkijakarta/data_kepkpud/2024kpt100.pdf
- https://jdih.kpu.go.id/data-provinsi/dkijakarta/data_kepkpud/2024kpt68.pdf

### Critical versioning note

Do not label 2024 Dapil as a current/future constituency map. KPU DKI Jakarta reported in April 2026 that it was discussing post-Law No. 2/2024 (DKJ) Dapil arrangement and highlighted geographic-contiguity issues in the then-current map. A new election cycle must use the new applicable legal decision and dataset, not silently reuse the 2024 version.

Reference:
- https://jdih.kpu.go.id/dkijakarta/jakpus/blog/read/23295/kpu-kota-jakarta-pusat-hadiri-fgd-penataan-dapil-dan-alokasi-kursi-dprd-pasca-berlakunya-uu-dkj

### Intake status

- 2024 DPR RI Dapil: official published list found; machine-readable geometry not yet verified.
- 2024 DPRD Provinsi DKI Dapil: official published list and legal/result references found; machine-readable geometry not yet verified.
- 2024 DPRD Kabupaten/Kota Dapil: not yet separately sourced/verified for the relevant local election context.
- Post-DKJ future Dapil: legal/official decision and final geometry must be rechecked before use; the 2026 FGD article is evidence of review, not a final boundary decision.

Never derive Dapil polygons from district names alone. Administrative areas may be assigned to multiple constituencies at subdistrict level; use the exact KPU decision/map and reconcile every feature code.

## 4. Basemap decision

- Renderer: MapLibre GL JS (already installed and used by `PoraMap`).
- Basemap: OSM-derived tiles only for controlled staging/UAT after request-volume and attribution checks; no production tile-provider/SLA selection is made here.
- AYN thematic layers are independent and source-versioned. BIG boundaries and KPU Dapil must not be inferred from OSM.
- Current `PoraMap` fixture coordinates/bounds and rectangular region polygons are explicitly synthetic and are not Jakarta boundary geometry. Do not place an OSM basemap beneath them and imply that they are Jakarta.
- The live map should switch to Jakarta extent only after an approved Jakarta dataset version is available. Until then, the existing synthetic fixture must remain clearly labelled.

## 5. GIS data intake status

| Layer | Candidate publisher | Source discovery | Machine-readable geometry | Approved for staging |
|---|---|---|---|---|
| Province/kabupaten/kota/kecamatan/kelurahan | BIG | Found | Service lists polygon layers; exact Jakarta extract not yet validated | No |
| Jakarta local reference layers | Pemprov DKI / Jakarta Satu | Found | Dataset-specific inspection pending | No |
| DPR RI Dapil 2024 | KPU | Found | Not verified | No |
| DPRD Provinsi DKI Dapil 2024 | KPU | Found | Not verified | No |
| DPRD Kab/Kota Dapil | KPU | Partial | Not verified | No |
| Post-DKJ future Dapil | KPU | Review reported | No final geometry/decision verified | No |

## 6. Next engineering gates

1. Obtain and hash the exact BIG Jakarta polygon extract from an official service; preserve original artifact and metadata.
2. Validate geometry, CRS, feature count, hierarchy and administrative codes before any import proposal.
3. Obtain the exact KPU Dapil maps/geometry for each election level and year. Reconcile against the applicable KPU legal decision.
4. Keep the 2024 Dapil as a historical version only; do not present it as future/current.
5. Build a source manifest and validation report, then submit a migration/import plan for Product Owner approval.
6. Only after a validated Jakarta polygon dataset is available, enable Jakarta basemap extent and layer styling in MapLibre.

## 7. Explicit exclusions

- No fabricated boundary or Dapil geometry.
- No Quick Count.
- No individual voter/DPT data.
- No election result inference from candidate names or constituency labels.
- No source data import, migration, flag change, or deployment in this discovery step.
