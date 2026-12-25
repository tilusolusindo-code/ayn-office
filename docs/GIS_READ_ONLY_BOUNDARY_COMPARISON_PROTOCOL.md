# GIS Read-only Boundary Comparison Protocol — Jakarta

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: execution protocol only. No feature export, geometry download, transformation, import, or database write was performed.

## 1. Purpose

Define a reproducible, bounded, read-only comparison for Jakarta kelurahan boundaries. The comparison must detect identity/code defects before any geometry comparison. It is not a legal determination and does not authorize ingestion.

## 2. Candidate endpoints and corrected source inventory

### BIG national polygon (primary authority candidate)
`https://geoservices.big.go.id/gis/rest/services/DAPIG/Prioritas_Sekolah_Terintegrasi/MapServer/8`

- Polygon; Semester I 2025 edition; source WKID 4326.
- Publicly exposed attribute schema is very small (OBJECTID and WADMKD in the inspected layer response; display field metadata may refer to NAMOBJ). Treat this as a schema ambiguity to resolve from the actual layer JSON before writing any parser.
- BIG layer description lists unresolved/indicative/unsynchronized areas and code-less expansions. These must be treated as explicit quality flags, not silently discarded.

### DPMPTSP Jakarta polygon service
`https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/85`

- Polygon; WKID 32748.
- Fields include WADMKD, WADMKC, WADMKK, KDEPUM, KDCPUM, KDPKAB, LUASWH, SRS_ID, and shape metrics.
- The service layer metadata does not prove publication date, legal source, license, or currentness.

### DPMPTSP alternate export service (new candidate)
`https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Admin_Kelurahan_max/FeatureServer/0`

- Polygon; WKID 4326.
- Exposes WADMKD, WADMKC, WADMKK, KDEPUM, KDCPUM, KDPKAB, LUASWH, SRS_ID and GlobalID fields.
- Its extent appears Jakarta-focused, but extent is not proof of feature completeness.
- It is hosted by the same GIS domain; do not assume it is independent corroboration of the other DPMPTSP layer.
- It has no better provenance/licensing evidence in the inspected public metadata. Keep it as an alternate technical candidate only.

### BIG RBI boundary line layer
`https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_WILAYAH/MapServer/15`

- Polyline, not polygon. May support boundary-status/provenance review, never substitute for a polygon source.

## 3. Non-negotiable rules

1. Use HTTP GET only. Never call ArcGIS `applyEdits`, `append`, `deleteFeatures`, `updateFeatures`, `addToDefinition`, or any POST/edit operation.
2. Start with service/layer metadata and `returnCountOnly=true`; do not request full geometry until a bounded sample is explicitly approved.
3. Do not use `where=1=1` to retrieve all geometry. Count-only aggregate is acceptable if service terms permit it.
4. Do not treat OBJECTID, GlobalID, or display names as official administrative codes.
5. Preserve codes as strings; leading zeroes are significant.
6. Never compare names alone. No fuzzy-name auto-join.
7. Never transform coordinates until source WKID, datum, axis order, and transformation pipeline are confirmed.
8. Never infer a license from a public endpoint or blank copyright field.
9. Keep BIG, DPMPTSP, and any Jakarta Satu table as separate source artifacts. No source overwrites another.
10. Do not place returned personal data or non-public tokens into the repository. The expected layers are geographic, but verify schema before querying attributes.

## 4. Phase A — metadata snapshot

For each endpoint, store:
- Exact service URL and layer ID.
- Retrieval timestamp in UTC.
- Raw JSON metadata bytes and SHA-256.
- Layer name, geometry type, WKID/latestWKID, extent, maxRecordCount, supportsPagination, fields, nullable flags, and copyright/description.
- Any metadata changes from prior snapshot.

Stop if geometry type, WKID, field list, or service owner differs unexpectedly.

## 5. Phase B — bounded counts and code diagnostics

Only after confirming the field names from raw metadata, run count-only queries.

For DPMPTSP polygon layers, calculate separately:
- Total feature count.
- Count with null/empty KDEPUM, KDCPUM, KDPKAB.
- Count of distinct KDEPUM, KDCPUM, KDPKAB.
- Duplicate KDEPUM count and duplicate full administrative key count.
- Count of null/empty WADMKD/WADMKC/WADMKK.
- Count of features whose WADMKK is not within the expected DKI Jakarta administrative names, after normalizing only whitespace/case for diagnostic grouping.
- Distinct SRS_ID values.

Use server-side statistics/group-by where supported, and request counts only. If the service cannot safely compute an aggregate, do not download all features to work around it; record the limitation and request an approved export.

For BIG:
- Total polygon count.
- Count of null/empty WADMKD and NAMOBJ if each is present in the current metadata.
- Distinct name counts only as diagnostics; names do not form join keys.
- If no administrative code exists, mark the BIG layer as non-joinable by stable identity until the custodian provides a code crosswalk.

For all candidates, capture the exact query URL/parameters, response timestamp, response JSON checksum, and service error/warning. No count is asserted until the query is actually run.

## 6. Phase C — code system validation

Do not assume field names prove code semantics. Obtain authoritative codebook and release from the custodian.

Verify:
- KDPKAB corresponds to the intended city/regency code and exact code release.
- KDCPUM corresponds to the intended district code and parent.
- KDEPUM corresponds to the intended village/kelurahan code and parent.
- Code lengths, padding, leading zeroes, uniqueness rules, retired/replaced codes, and effective dates.
- Whether Kepulauan Seribu islands and any special administrative units are represented consistently.
- Whether code assignments follow Kemendagri Kepmendagri 300.2.2-2138/2025 and amendment 300.2.2-2430/2025 or another explicitly declared release.

Use composite hierarchy checks (city + district + kelurahan) and parent-child validation. Never auto-correct a code based on a name match.

## 7. Phase D — feature comparison

Only after a custodian-approved code crosswalk exists and an authorized bounded export is available:

1. Preserve original source packages unchanged; hash before extraction.
2. Work in an isolated local scratch directory, not in staging or production.
3. Transform copies to one explicitly chosen comparison CRS using a named library/version and documented transformation.
4. Validate geometry before comparison; do not silently repair invalid polygons.
5. Join by verified official codes, never by names or OBJECTID.
6. Produce a report of:
   - codes only in BIG;
   - codes only in DPMPTSP;
   - duplicate/null codes;
   - parent hierarchy mismatches;
   - invalid/empty geometries;
   - geometry type/multipart differences;
   - symmetric-difference area and Hausdorff/boundary-distance summaries in an appropriate projected CRS;
   - overlaps/gaps within and between administrative levels;
   - coastline/island and special-unit exceptions.
7. Explain tolerances and precision. Do not interpret small coordinate differences as a legal boundary change without source documentation.
8. Human review each material mismatch with the source custodian.

A matching code and similar polygon do not establish legal authority. A spatial difference is a QA signal, not a legal conclusion.

## 8. Phase E — Jakarta Satu tabular cross-check

Use the Jakarta Satu 533-row table only as a descriptive attribute cross-check:
- compare kelurahan/kecamatan/kota names after recording original strings;
- compare north/east/south/west textual boundary descriptions;
- record unmatched and duplicate names;
- do not derive polygon geometry from text;
- do not use this table as a substitute for a codebook or legal boundary artifact.

## 9. Acceptance gates

A candidate may be recommended for Product Owner review only when all are true:
- Custodian and legal/source provenance documented.
- Exact edition and effective date known.
- License and storage/derivative/display/redistribution terms confirmed.
- Stable official codes and hierarchy verified.
- Full Jakarta coverage and known exceptions documented.
- Source bytes and all derived artifacts checksummed.
- CRS transformation reproducible.
- Geometry validation and mismatch report reviewed.
- Human approval and attribution text recorded.

Failure of any gate means keep candidate as reference-only. No production release is implied by UAT approval.

## 10. Output artifacts expected from a future approved comparison

- `source-metadata/*.json` — raw metadata snapshots.
- `source-manifest.json` — source URLs, retrieval time, checksum, terms, edition.
- `code-audit.csv` — code/null/duplicate/hierarchy diagnostics.
- `geometry-qa.json` — validation and comparison metrics.
- `mismatch-review.csv` — issue, source feature codes, evidence, reviewer, disposition.
- `decision.md` — approved/rejected/reference-only decision and rationale.

Do not commit raw geometry or large source packages to Git. Store approved source artifacts in a separately authorized private archive with immutable versioning.

## 11. Current execution status

| Step | Status |
|---|---|
| Identify BIG polygon candidate | Metadata inspected |
| Identify DPMPTSP polygon candidate | Metadata inspected |
| Identify alternate DPMPTSP 4326 export candidate | Metadata inspected |
| Capture raw metadata JSON/checksums | Not done |
| Count-only queries | Not run |
| Codebook/custodian confirmation | Not done |
| Feature export | Not done |
| Geometry comparison | Not done |
| Import / database changes | Not done |

## Sources

- BIG Semester I 2025 polygon layer: https://geoservices.big.go.id/gis/rest/services/DAPIG/Prioritas_Sekolah_Terintegrasi/MapServer/8
- DPMPTSP kelurahan polygon layer: https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/85
- DPMPTSP alternate 4326 export layer: https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Admin_Kelurahan_max/FeatureServer/0
- BIG RBI boundary line layer: https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/BATAS_WILAYAH/MapServer/15
- Jakarta Satu boundary dataset: https://satudata.jakarta.go.id/dataset/batas-wilayah-provinsi-dki-jakarta

Public REST metadata and this protocol are not legal authorization, source certification, or permission to store or redistribute the data.


## 12. Metadata verification checkpoint — 2026-12-26

A second inspection of the public ArcGIS layer pages resolves one important schema ambiguity and confirms the limits of what can be claimed.

### BIG layer 8 — exact public field list

The layer page reports:
- Display field: `NAMOBJ`.
- Actual listed fields: `OBJECTID` (OID) and `WADMKD` (string, length 50).
- Geometry: polygon; WKID 4326; maximum record count 1,000.
- The renderer labels polygons using `WADMKD`, despite the `NAMOBJ` display-field metadata.

Therefore, treat `NAMOBJ` as a metadata inconsistency, not as a confirmed queryable field. BIG layer 8 does not expose a stable administrative code in the listed schema. It cannot be joined to DPMPTSP by an official code using this public schema alone. Request a custodian-provided code crosswalk or an authoritative code-bearing release before any identity comparison.

### DPMPTSP layer 85 — confirmed field definitions

The layer page confirms:
- `wadmkd`, `wadmkc`, `wadmkk`: nullable strings, length 50.
- `kdepum`: nullable string, length 10.
- `kdcpum`: nullable string, length 6.
- `kdpkab`: nullable string, length 4.
- `luaswh`: nullable double.
- `srs_id`: nullable string, length 50.
- `fid`: OID; shape area/length fields are also exposed.

The field names and lengths are evidence of the exposed schema only. They do not independently establish codebook semantics, currentness, legal status, or license.

### DPMPTSP alternate layer 0 — service-level confirmation only

The service and layer listing confirms a polygon layer in WKID 4326 with a Jakarta-focused extent and a high advertised maximum record count. Its listing reports the same administrative-name and code-field family as layer 85. The individual layer page could not be retrieved through the available inspection route during this checkpoint. Do not treat the service-level response as a substitute for a raw layer JSON snapshot.

### Read-only query status and inspection limitation

- No `returnCountOnly=true` request was successfully executed in this checkpoint.
- No feature attributes or geometry were requested or downloaded.
- The ArcGIS query pages are discoverable, but the inspection route did not return a usable count-only JSON response. Do not infer feature counts from extent, maxRecordCount, or map rendering.
- No raw JSON bytes or SHA-256 metadata snapshots were captured. The public page inspection is not a reproducible source package.
- Next safe gate: obtain the custodian's written confirmation of dataset edition, legal provenance, license/terms, codebook, and a sanctioned read-only API/export route. Then run only bounded count/statistics requests and preserve exact request/response checksums.

### Decision update

BIG layer 8 remains a useful national reference for broad context, but its publicly listed schema is insufficient for code-based kelurahan identity matching. DPMPTSP layer 85 currently has the richer code-bearing schema, but remains an unverified technical candidate rather than an approved source. The alternate DPMPTSP layer 0 remains a secondary technical candidate, not independent corroboration. No source is approved for ingestion.


## 13. Additional BIG RBI candidate and authority caveat — 2026-12-26

A separate BIG RBI service was identified:

`https://geoservices.big.go.id/rbi/rest/services/BATASWILAYAH/Administrasi_AR_KelDesa_10K/MapServer`

Layer 0: `Batas_Wilayah_Kelurahan_Desa`

Public service metadata reports:
- Polygon layer, WKID 4326, national extent.
- Layer fields include `KDEPUM`, `KDCPUM`, `KDPKAB`, `KDPPUM`, `KDCPUM`, `WADMKD`, `WADMKC`, `WADMKK`, `WADMPR`, `TIPADM`, and BPS code fields.
- The item description identifies BIG as the custodian and calls the service "Peta Batas Desa".
- The service document info explicitly dates the geodatabase edition to October 2020 (updated from March 2020), with publication information dated 23 October 2020.
- Its description explicitly records unresolved/undefined areas (including forest, conservation, lake/reservoir, and island areas), missing spatial records for some newly formed villages/kelurahan, and boundary segments not yet adjusted to definitive regency/city boundaries.
- Layer metadata reports `Supports Statistics: false`, `Supports Pagination: false`, and `Supports Distinct: false`; max record count is 4,000. Do not assume a server-side aggregate/count workflow is available on this layer.
- Item metadata has a blank `licenseInfo`; public access is not a license grant.

This is a more useful code-bearing BIG reference than DAPIG layer 8, but it is an October 2020 edition and has documented coverage/alignment limitations. It must not be presented as a current 2025/2026 official boundary release or as a legally definitive kelurahan polygon source.

### Updated candidate decision

| Candidate | Identity/code utility | Currency/provenance | Decision |
|---|---|---|---|
| BIG DAPIG layer 8 | No exposed stable administrative code in inspected field list | BIG service; schema ambiguity; documented quality issues in its source description | Reference only; not joinable by official code |
| BIG RBI KelDesa 10K layer 0 | Exposes PUM and BPS administrative code fields | October 2020 edition; explicit known gaps and non-alignment caveats; blank licenseInfo | Code-bearing historical reference only |
| DPMPTSP layer 85 | Exposes KDEPUM/KDCPUM/KDPKAB and names | WKID 32748; no confirmed edition/effective date/license in public metadata inspected | Jakarta technical candidate; custodian confirmation required |
| DPMPTSP alternate layer 0 | Similar code/name family, WKID 4326 | Same DPMPTSP host; raw layer JSON and independent provenance not confirmed | Secondary technical candidate only |

### Codebook and legal release checkpoint

The official legal record identifies Kepmendagri 300.2.2-2138/2025 as effective 25 April 2025 and records that it was amended by Kepmendagri 300.2.2-2430/2025, effective 23 June 2025. Any code comparison must therefore use the consolidated applicable release and the actual official annex, not assume the unamended April 2025 list is final.

The field aliases on the DPMPTSP service explicitly describe `KDEPUM` as a PUM kelurahan/desa code, `KDCPUM` as a PUM kecamatan code, and `KDPKAB` as a PUM kabupaten/kota code. The same service also exposes BPS code fields; do not mix BPS and PUM identifiers or join on the wrong code family.

### Next safe action

1. Obtain the actual BIG/RBI layer-0 field metadata JSON and DPMPTSP layer-85 JSON as timestamped raw snapshots, then checksum them.
2. Obtain the consolidated official Kemendagri code annex effective after the June 2025 amendment and establish Jakarta's expected administrative hierarchy.
3. Ask BIG/DPMPTSP custodians for the current Jakarta boundary edition, legal status (definitive/indicative per administrative level), effective date, license, and an approved count-only or bounded export procedure.
4. Do not use the October 2020 BIG RBI service as the selected production/UAT boundary source. Do not run bulk feature queries to compensate for its lack of aggregate capabilities.
5. Keep all candidates reference-only until the provenance, edition, license, codebook, and coverage gates are satisfied.


## 14. Kemendagri legal-code baseline — DKI Jakarta — 2026-12-26

### Primary legal documents checked

1. Kepmendagri 300.2.2-2138 Tahun 2025, effective 25 April 2025, is the base national code/data decision. Its main decision text lists the six DKI Jakarta administrative second-level units: Kabupaten Administrasi Kepulauan Seribu and the five Kota Administrasi (Jakarta Pusat, Utara, Barat, Selatan, Timur).
2. Kepmendagri 300.2.2-2430 Tahun 2025, effective 23 June 2025, amends the 2138 decision only for the Aceh and Sumatera Utara portions specified in its operative clause. It expressly leaves the 2138 decision in force wherever not amended. Therefore, the DKI Jakarta portions of the base 2138 decision remain the relevant legal baseline after the June amendment.

Official legal references:
- Base decision: `https://peraturan.bpk.go.id/Details/322942/keputusan-mendagri-no-nomor-30022-2138-tahun`
- Base decision PDF: `https://peraturan.bpk.go.id/Download/384752/Kepmen%20300.2.2-2138%20Tahun%202025.pdf`
- Amendment: `https://peraturan.bpk.go.id/Details/322912/keputusan-mendagri-no-30022-2430-tahun-2025`
- Amendment PDF: `https://peraturan.bpk.go.id/Download/384720/Kepmendagri%20Nomor%20300.2.2-2430%20Tahun%202025.pdf`

### Important limitation in the legal annex retrieval

The BPK-hosted base decision PDF retrieved in this checkpoint is only 15 pages and contains the main decision text and a list of DKI Jakarta's six administrative municipalities/regency. It does not expose the full detailed DKI Jakarta kecamatan/kelurahan annex in that retrieved PDF. Do not claim that the six-unit list is the complete DKI hierarchy, and do not manufacture kecamatan or kelurahan codes from the DPMPTSP field names.

The amendment PDF's operative clause explicitly changes only Aceh and North Sumatra annex sections. The province-level table still lists DKI Jakarta as province code `31`, but that table alone does not provide the 44 kecamatan/267 kelurahan records.

### Secondary administrative count cross-check

A 2026 DKI Jakarta government PPID document states that DKI Jakarta has 5 administrative cities and 1 administrative regency, and reports the province's area. A secondary 2025 code-boundary repository reports 44 kecamatan and 267 kelurahan for province code 31, but it is not the legal custodian and must not be used as the authoritative code list.

For this project, use the following as a provisional coverage expectation only:
- 1 province (code `31`);
- 6 administrative second-level units (1 Kabupaten Administrasi + 5 Kota Administrasi);
- 44 kecamatan;
- 267 kelurahan.

The last two counts remain cross-check targets pending the official detailed Kemendagri annex or an authenticated extract from the Directorate General of Regional Administration. No individual kecamatan/kelurahan code rows have been verified from the official detailed annex in this checkpoint.

### Hierarchy-validation rule

Do not infer a DKI district/kelurahan's parent solely from matching names. For each record, require:
- official PUM code as a string (retain leading zeroes);
- official name exactly as published;
- parent code from the same consolidated legal edition;
- administrative level/type (kabupaten administrasi, kota administrasi, kecamatan, kelurahan);
- source page/annex reference and effective edition;
- separate BPS code field if present, never conflated with PUM.

The expected count check (44/267) is necessary but not sufficient. Exact code rows, parent-child relations, and source provenance must all pass before the codebook is approved for joining to spatial features.

### Next action

Obtain the complete detailed annex for the base 2138 decision (including DKI Jakarta's kecamatan and kelurahan code rows) directly from Kemendagri/JDIH or a custodian-authenticated export. Then compare it against DPMPTSP layer 85's PUM code fields using exact code strings, and report missing, duplicate, unexpected, and parent-mismatch records. Continue to prohibit geometry download/import and database changes until source licensing and custodian approval are documented.


### Correction to the annex retrieval note (2026-12-26)

The BPK legal-record page separately lists the base decision PDF and a distinct file titled `Lampiran-Kepmen 300.2.2-2138 Tahun 2025.pdf`. The annex is therefore available as a separate official document link; the earlier statement that the retrieved 15-page main decision PDF did not expose the detailed annex must not be interpreted as saying that no annex exists.

The annex preview page was reachable, but its page content did not load through the available inspection route, and the direct PDF download could not be retrieved in this session. Consequently, the detailed DKI Jakarta kecamatan/kelurahan code rows have still **not** been read or verified. The correct next step is to retrieve and inspect that separate annex, not to infer that the annex lacks the data.

Official annex preview:
`https://peraturan.bpk.go.id/Read/384753/Lampiran-Kepmen%20300.2.2-2138%20Tahun%202025.pdf`

Official annex download:
`https://peraturan.bpk.go.id/Download/384753/Lampiran-Kepmen%20300.2.2-2138%20Tahun%202025.pdf`

All provisional 44/267 count references remain secondary cross-check targets until the actual annex tables are inspected.


## 15. Official DKI aggregate counts verified from the 2025 annex — 2026-12-26

The complete 2025 decision annex was located in a publicly accessible copy of the signed Kepmendagri 300.2.2-2138 Tahun 2025 PDF. Its Lampiran A province summary explicitly lists DKI Jakarta (province code `31`) with:
- 1 kabupaten;
- 5 kota;
- 44 kecamatan;
- 267 kelurahan;
- 0 desa.

This verifies the **aggregate** counts 44 kecamatan and 267 kelurahan against the official decision annex. The same annex's DKI section under Lampiran B lists the six administrative second-level units: Kabupaten Administrasi Kepulauan Seribu and Kota Administrasi Jakarta Pusat, Utara, Barat, Selatan, and Timur.

The official decision text states that Lampiran B contains kabupaten/kota details and Lampiran C contains kecamatan code details. In the accessible annex copy inspected, the detailed Lampiran B and C sections appear to enumerate other provinces but do not provide a usable detailed DKI kecamatan/kelurahan code table. A text search for DKI code prefix `31.71` did not locate any DKI kecamatan code rows. Do not claim that all 44 kecamatan names/codes or 267 kelurahan names/codes have been extracted from this annex.

The separate June 2025 Kepmendagri 300.2.2-2430 amendment concerns the agreed transfer of four islands between Aceh and North Sumatra. It does not change DKI's aggregate rows in Lampiran A. Continue to use 2138/2025 as the DKI aggregate baseline, with 2430/2025 recorded as the later amendment to the national decision.

### Evidence and interpretation

- Primary signed decision/annex copy: `https://data.blitarkab.go.id/public/assets/upload/pdf/regulasi/Keputusan_Menteri_Dalam_Negeri_Nomor_300.2.2-2138_Tahun_2025.pdf`
- Official BPK legal record and separate annex listing: `https://peraturan.bpk.go.id/Details/322942/keputusan-mendagri-no-nomor-30022-2138-tahun`
- Amendment legal record: `https://peraturan.bpk.go.id/Details/322912/keputusan-mendagri-no-30022-2430-tahun-2025`

The aggregate baseline is now **officially verified**; the complete DKI hierarchy codebook is still **not** verified. The count is a dataset acceptance check, not a substitute for row-level codes, parent-child validation, source licensing, or geometry provenance.


## 16. DKI kelurahan code-format cross-check — legacy vs current PUM — 2026-12-26

A DKI Jakarta JDIH-hosted Pergub 14/2017 document contains Table 4, "Daftar Kode Kelurahan di Provinsi DKI Jakarta", listing kelurahan names, their kecamatan and municipality/regency, and a 10-digit legacy code. This is a useful historical cross-check, but it is not the 2025 Kemendagri PUM codebook.

A current DKI government kelurahan profile for Pulau Tidung displays:
- hierarchy: Kepulauan Seribu Selatan → Kabupaten Administrasi Kepulauan Seribu → DKI Jakarta;
- "Kode Kelurahan": `31.01.02.1002`.

The 2017 Pergub table lists Pulau Tidung as `3101010001`. These are visibly different code values for the same named kelurahan. Therefore:
- Never use the 2017 Pergub code as a current PUM identifier.
- Never join the 2017 10-digit legacy code directly to DPMPTSP `KDEPUM` without a documented crosswalk and version evidence.
- Preserve code values as strings and preserve punctuation/leading zeroes exactly as published.
- Treat old code lists as historical aliases only; do not infer the code transformation from one example.

A separate current DKI government profile for Kamal Muara displays `31.72.01.1005`, providing a second example of the dotted PUM-style format. These two profile pages establish examples only, not a complete 267-row authoritative codebook.

### Sources inspected

- DKI JDIH, Pergub Provinsi DKI Jakarta No. 14 Tahun 2017, Table 4 (pages 37–46 in the PDF): `https://jdih.jakarta.go.id/link/download-fulltext/6038`
- DKI government profile, Pulau Tidung: `https://simbksd.jakarta.go.id/benyamin-s-award/kelurahan/47`
- DKI government profile, Kamal Muara: `https://simbksd.jakarta.go.id/benyamin-s-award/kelurahan/10`

### Additional caution: RDTR identifiers are not PUM

The Jakarta Satu Smart RDTR page lists 44 kecamatan with `KODBLK` values 1–44. Those are RDTR/Sub-Wilayah-Perencanaan identifiers, not PUM administrative codes. Do not use `KODBLK` as a substitute for `KDCPUM` or as a join key for administrative boundary polygons.

### Current decision and next verification gate

- Official aggregate baseline: 44 kecamatan / 267 kelurahan (verified separately).
- Current code format: at least two DKI government profile examples use dotted PUM-style identifiers.
- Complete current PUM row inventory: not yet acquired.
- 2017 Pergub code table: historical only; demonstrably not interchangeable with current PUM values.
- RDTR KODBLK list: planning identifiers only; not PUM.

Next, request or retrieve a complete current PUM code export from the DKI/Kemendagri data custodian and obtain the DPMPTSP layer-85 raw JSON/attribute sample through an authorized read-only route. Only then compare exact current PUM strings, parent codes, names, missing rows, duplicates, and unexpected rows. No bulk geometry retrieval or database write is authorized by this metadata review.


## 17. 2026 DKI administrative arrangement framework and Jakarta Satu code-pair evidence — 2026-12-26

### Perda DKI Jakarta No. 2 Tahun 2026 — legal effect for GIS baseline

The official JDIH record lists Perda No. 2 Tahun 2026 as promulgated on 23 February 2026 and currently in force. The regulation establishes the framework for:
- formation, renaming, boundary change, and abolition of kecamatan (Articles 2–11);
- formation, renaming, boundary change, and abolition of kelurahan (Articles 2, 12–20);
- formal boundary affirmation by coordinate points, using cartometric methods and/or field survey, represented by a boundary map and coordinate list, then established by a Governor Decree (Article 22);
- transition terms to be included in each implementing Perda or Governor Decree (Article 23).

Article 25 preserves recognition of kecamatan and kelurahan formed before this Perda until a later formation or abolition is made under the new regulation. This Perda is therefore a legal framework, not itself a new boundary dataset or evidence that the current 44/267 hierarchy has already changed. The GIS baseline must change only when a specific subsequent Perda or Governor Decree establishes the relevant formation, name, scope/boundary, abolition, coordinates, and transition.

Official sources:
- JDIH record: `https://jdih.jakarta.go.id/dokumen/detail/14848/peraturan-daerah-nomor-2-tahun-2026tentang-pembentukan-pengubahan-nama-batas-dan-penghapusan-kecamatan-dan-kelurahan`
- BPK-hosted full text: `https://peraturan.bpk.go.id/Download/408961/PERDA%20NO.2%20TAHUN%202026.pdf`

### Satu Data Jakarta — 267-row administrative code-pair candidate

The official Satu Data Jakarta dataset "Data Potensi Desa/Kelurahan" advertises 267 rows and period_data 2024. Its preview exposes both `idkel` and `idkemendgari` (spelled exactly that way in the dataset), plus village/kelurahan, kecamatan, administrative city/regency, and province names.

Two sample rows demonstrate that these are not interchangeable identifiers:
- Pulau Tidung: `idkel=3101010001`, `idkemendgari=3101021002`; the latter matches the dotted PUM-style value `31.01.02.1002` shown on the DKI government Pulau Tidung profile when punctuation is removed.
- Ragunan: `idkel=3171020002`, `idkemendgari=3174041004`, with parent labels Pasar Minggu, Jakarta Selatan, DKI Jakarta.

This provides a concrete official DKI data-pair candidate for separating the legacy/BPS-style identifier from the Kemendagri identifier. It also explains why the Pulau Tidung values previously compared as a mismatch were not evidence of a failed current-code crosswalk: the Satu Data row explicitly carries both identifiers.

However, this dataset is a 2024 Potensi Desa/Kelurahan statistical/administrative profile, not the consolidated legal code annex and not a boundary-coordinate artifact. The 267-row count alone does not establish 2026 currentness, uniqueness, completeness by administrative level, or legal effect. The entire XLSX/CSV/API response has not yet been downloaded, checksummed, or audited; only the public preview/sample rows were inspected.

Official dataset:
`https://satudata.jakarta.go.id/dataset/data-potensi-desakelurahan`

### Revised code interpretation

- Treat `idkel` and `idkemendgari` as distinct source fields; never overwrite one with the other.
- Preserve both as strings and retain their original values.
- Treat `idkemendgari` as a candidate Kemendagri/PUM crosswalk value, pending full-row and current codebook validation.
- Keep BPS/statistical identifiers separate from PUM identifiers in every registry, CSV, API response, and GIS join.
- For a join to DPMPTSP `KDEPUM`, test only against the verified `idkemendgari` candidate column, not `idkel`; still require source edition, uniqueness, parent hierarchy, and custodian semantics to pass.
- Do not infer current 2026 administrative changes from the 2024 dataset.

### Next read-only gates

1. Retrieve the complete 267-row CSV/XLSX or documented API response from Satu Data Jakarta; preserve raw bytes and calculate SHA-256.
2. Audit row count, nulls, duplicate `idkel`, duplicate `idkemendgari`, duplicate pairs, parent-label consistency, and code prefix/length patterns without normalizing away punctuation in the preserved source values.
3. Compare the `idkemendgari` column against DPMPTSP layer 85 `KDEPUM` only through an approved, bounded, read-only attribute query; do not fetch geometry.
4. Separately obtain the current consolidated Kemendagri codebook and any implementing DKI Perda/Gubernur Decrees issued under Perda 2/2026. The 2024 Satu Data export remains a crosswalk candidate, not final legal authority.
5. Keep the DPMPTSP layer reference-only until source owner, edition, effective date, license, and code semantics are confirmed.

No geometry was downloaded, no feature service was edited, no database schema or data was changed, and no deployment was performed.


## 18. Satu Data Jakarta full-row audit availability checkpoint — 2026-12-26

### Dataset metadata rechecked

The official Satu Data Jakarta landing page currently advertises:
- 267 rows, CSV/XLSX formats;
- `periode_data=2024`;
- source: BPS Provinsi DKI Jakarta;
- metadata created 3 June 2025;
- metadata updated 13 January 2026;
- file data updated 4 June 2025;
- annual update schedule; open data.

This distinction matters: a metadata refresh in January 2026 does **not** mean the underlying 2024 file was refreshed. Treat the data as a 2024 statistical profile with a file timestamp of 4 June 2025 unless the custodian provides a newer file.

The portal's searchable preview reports 1–10 of 267 rows and exposes both `idkel` and `idkemendgari` for those visible rows. The page advertises an API endpoint, but the inspection route in this checkpoint did not expose a complete, directly retrievable 267-row response or a stable download URL. The national data.go.id mirror also currently flags the CSV/XLSX resource URLs as problematic and notes that the dataset is still in the process of fulfilling Satu Data Indonesia principles.

Sources:
- Satu Data Jakarta dataset and metadata: `https://satudata.jakarta.go.id/dataset/data-potensi-desakelurahan`
- data.go.id mirror and resource availability status: `https://data.go.id/dataset/dataset/data-potensi-desa-kelurahan1`

### What has and has not been audited

| Check | Result |
|---|---|
| Advertised dataset row count | 267 |
| Visible preview rows | 10 |
| `idkel` / `idkemendgari` fields | Both visible in preview |
| Example code pairs | Observed in visible rows only |
| Full-row null audit | Not performed |
| Full-row duplicate audit | Not performed |
| Full-row 267-code uniqueness | Not established |
| Full-row parent consistency | Not established |
| Full-row SHA-256/source snapshot | Not captured |
| Current 2026 legal codebook equivalence | Not established |

Do not extrapolate the visible sample into a statement about all 267 rows. In particular, the preview's example pairs are useful to establish that the two columns are distinct identifiers, but they do not establish that `idkemendgari` is complete, unique, current, or semantically identical to the DPMPTSP `KDEPUM` field for every row.

### Revised safe next step

1. Request the original CSV/XLSX or a stable API URL from Diskominfotik/BPS DKI, preserving the original file and its metadata.
2. Once the complete file is available, run a local read-only audit: exactly 267 rows; null/blank counts; duplicate counts for each identifier and pair; duplicate hierarchy tuples; distinct city/district counts; and parent-label consistency. Keep identifiers as strings.
3. Compare the full `idkemendgari` set against DPMPTSP `KDEPUM` only after DPMPTSP's source edition, code semantics, and approved query route are confirmed. A code match is not proof of legal boundary authority.
4. Separately check for implementing DKI Perda/Gubernur Decrees under Perda 2/2026. Do not assume that the framework Perda alone changed the 44/267 roster or that the 2024 statistical file captures later changes.
5. If the full file/API remains unavailable, keep the 267-row dataset as a sample-backed crosswalk candidate and record the custodian export as a blocker. Do not manufacture the missing 257 records.

No full-row download, geometry request, feature-service edit, database write, migration, or deployment was performed in this checkpoint.


## 19. Perda 2/2026 promulgation vs commencement metadata — legal-date caution — 2026-12-26

A focused recheck of the official JDIH DKI record and the promulgated PDF confirms:
- JDIH records the Perda as enacted 20 February 2026 and promulgated 23 February 2026, status "Berlaku".
- Article 28 of the signed text says the Perda begins to apply when Law 2/2024 on the Special Region of Jakarta comes into force.
- The BPK metadata page separately displays "Tanggal Berlaku 25 April 2024", which predates the Perda's 2026 enactment and promulgation dates.

Do not silently reconcile these different date representations. For source metadata, preserve both the JDIH promulgation date and the exact Article 28 commencement wording; flag the BPK date field as a metadata discrepancy requiring legal interpretation. For GIS operational baseline, do not infer that a specific district/kelurahan has changed merely from this commencement clause. Require a specific enacted territorial arrangement instrument and its official map/coordinate annex before changing feature identities or geometry.

Official references:
- JDIH DKI record: `https://jdih.jakarta.go.id/dokumen/detail/14848`
- Signed full text, especially Article 28: `https://jdih.jakarta.go.id/dokumenPeraturanDirectory/0031/2026PERDA00312.pdf`
- BPK record showing the separate "Tanggal Berlaku" metadata: `https://peraturan.bpk.go.id/Details/345625/perda-prov-dki-jakarta-no-2-tahun-2026`

This is a legal-date metadata flag for Product Owner/legal review, not a legal opinion. It does not authorize boundary changes, geometry import, or codebook replacement.


### Correction to Section 19 — interpretation of the two dates

The 25 April 2024 BPK "Tanggal Berlaku" value is consistent with Article 28's express commencement clause: the Perda says it applies when Law 2/2024 on the Special Region of Jakarta came into force. The JDIH dates (20 February 2026 enactment; 23 February 2026 promulgation) describe when this Perda was enacted and promulgated. These are different legal date concepts, not necessarily a contradictory metadata error.

For audit purposes, preserve all three dates and their meanings:
- 25 April 2024: commencement date incorporated by reference in Article 28;
- 20 February 2026: date enacted/signed;
- 23 February 2026: date promulgated.

The apparent retroactive effect of the commencement clause should be referred to legal counsel/official legal custodian if it affects a specific administrative act or data release. It does not, by itself, establish that any particular kecamatan/kelurahan boundary, name, or code changed on 25 April 2024. Such changes still require the specific implementing legal instrument and official coordinate/map annex.



## 20. DPMPTSP layer 85 live metadata snapshot — 2026-12-26

A fresh read-only GET of the layer JSON (`?f=pjson`) was successfully inspected. The response confirms:
- Layer name: `Batas Administrasi Kelurahan DKI Jakarta`, ID 85.
- Geometry: polygon.
- WKID/latestWKID: 32748 (WGS 84 / UTM zone 48S).
- `maxRecordCount=2000`; `standardMaxRecordCountNoGeometry=16000`.
- `supportsStatistics=true`, `supportsPagination=true`, `supportsDistinct=true`, `supportsCountDistinct=true`, `supportsAdvancedQueries=true`.
- `capabilities="Query"`; supported query formats JSON, geoJSON, PBF.
- Fields and types confirmed: `wadmkd`, `wadmkc`, `wadmkk` nullable strings length 50; `kdepum` nullable string length 10; `kdcpum` nullable string length 6; `kdpkab` nullable string length 4; `luaswh` nullable double; `srs_id` nullable string length 50; object ID `fid`.
- `editingInfo.lastEditDate=1730434635195` (2024-11-01T approximately; preserve the raw epoch value in any snapshot).
- `copyrightText` and layer `description` are blank.
- The layer metadata exposes geometry-update/edit-related capability properties, but its advertised layer `capabilities` string is Query only. Treat this as an inconsistency requiring custodian clarification; do not attempt any edit endpoint.

The metadata JSON itself is now materially more informative than the earlier HTML inspection, but this inspection did not preserve raw response bytes to a local file or calculate SHA-256. It is therefore a live metadata review, not a reproducible checksum snapshot.

### Count-only query attempt

A GET request to the layer's ArcGIS `/query` endpoint with `where=1=1`, `returnCountOnly=true`, and `f=pjson` was attempted through the available inspection route, but the route returned an access/inspection error rather than a usable ArcGIS JSON response. No feature count is asserted. No attributes, IDs, or geometry were requested or retrieved.

### Decision

Layer 85 remains a technically query-capable Jakarta polygon candidate with useful PUM-like code fields, but it remains reference-only because:
- source edition/effective date and legal provenance are not established;
- codebook semantics and current hierarchy have not been custodian-certified;
- license/redistribution terms are not established (blank copyrightText is not a license);
- count-only response could not be verified;
- no raw metadata checksum snapshot is available.

Next step: request from DPMPTSP the source dataset edition, legal basis, codebook release, license/terms, authoritative contact, and a sanctioned read-only count/statistics endpoint. If the endpoint is later queried successfully, record exact request parameters, UTC timestamp, raw response bytes, checksum, and service errors. Do not use bulk features or geometry as a workaround.

No feature attributes or geometry were downloaded; no feature-service edit was performed; no database change, migration, or deployment occurred.


## 21. DPMPTSP service-family comparison and count-query limitation — 2026-12-26

A fresh public catalog inspection identifies multiple DPMPTSP-hosted administrative polygon services:
- `Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/85`: layer 85, WKID 32748, fields include KDEPUM/KDCPUM/KDPKAB.
- `Hosted/Batas_Admin_Kelurahan_max/FeatureServer/0`: export layer 0, WKID 4326, Jakarta-focused extent; catalog reports a very high maxRecordCount.
- `Hosted/batas_administrasi_kelurahan_dki/FeatureServer/0`: another export layer 0, WKID 4326, with the same administrative code/name field family and GlobalID.

All are hosted on the same DPMPTSP GIS domain. They are not independent corroborating custodians. Similar field aliases and extents do not prove that they share the same source edition, feature rows, legal basis, or update cycle.

A further DPMPTSP layer, `ADMINISTRASI_AR_RW/FeatureServer/18`, exposes a richer schema with explicit BPS/PUM pairs (`KDEBPS` and `KDEPUM`; `KDCBPS` and `KDCPUM`), plus administrative type and parent-name fields. Its metadata says `Capabilities: Query`, while the operation list includes other service operations. It is a potentially useful code-semantics reference, but it is a RW-level layer and must not be mistaken for the kelurahan polygon dataset. Do not query or use RW features for this kelurahan identity audit.

The public layer-85 metadata page confirms the polygon schema and advanced query support. However, the direct count-only REST URL inspection returned an access error through the available web inspection route. This does not establish that the ArcGIS server itself rejects count-only requests; it establishes only that this inspection path did not yield a usable JSON response. No count, distinct-code result, null count, or feature attributes are asserted.

### Source-selection decision

- Keep layer 85 as the primary **technical query candidate** for a future approved attribute-only audit because its schema is confirmed and query capabilities are advertised.
- Keep the two 4326 export layers as same-custodian alternates only. Do not call them independent validation.
- Keep ADMINISTRASI_AR_RW layer 18 as schema/semantics context only, not a kelurahan polygon source.
- Do not rank any of these as an authoritative or legally approved boundary dataset until DPMPTSP confirms custodian role, source lineage, edition/effective date, license, update history, and official PUM code semantics.
- Do not use the 10-million maxRecordCount or large extent as evidence of completeness or as permission to bulk download.

Sources inspected:
- Layer 85 catalog metadata: `https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Administrasi_Kelurahan_DKI_Jakarta/FeatureServer/layers`
- Alternate 4326 export: `https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/Batas_Admin_Kelurahan_max/FeatureServer/layers`
- Second 4326 export: `https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/batas_administrasi_kelurahan_dki/FeatureServer/layers`
- RW-level schema context: `https://gis-dpmptsp.jakarta.go.id/arcgis/rest/services/Hosted/ADMINISTRASI_AR_RW/FeatureServer/18`

No feature rows, geometry, or attachments were retrieved. No service edits, database writes, migrations, or deployments were performed.


## 22. Offline CSV audit utility and source preview checkpoint — 2026-12-26

### Source preview rechecked

The official Satu Data Jakarta page still advertises 267 rows, CSV/XLSX downloads, and a programmatic JSON API endpoint. Its visible preview is explicitly limited to 10 of 267 rows. The preview contains both `idkel` and `idkemendgari`, with parent labels and period `2024`. Examples visible in this preview include Ragunan, Kebagusan, Pasar Minggu, Jati Padang, Pulau Pari, and Pulau Untung Jawa.

The page's current searchable rendering does not expose the actual API URL or a complete 267-row response. The 10-row preview is not the full dataset and must not be used to claim complete code coverage or uniqueness.

Source:
`https://satudata.jakarta.go.id/dataset/data-potensi-desakelurahan`

### New local audit utility

Added:
`scripts/gis/audit-dki-kelurahan-codes.py`

Purpose:
- Read a locally obtained CSV only; no network calls.
- Preserve `idkel` and `idkemendgari` as strings.
- Report row count against expected 267.
- Report missing values for required identifier and hierarchy columns.
- Report duplicate `idkel`, duplicate `idkemendgari`, duplicate identifier pairs, and repeated name hierarchy tuples.
- Report distinct province/period values and district counts grouped by administrative city/regency.
- Emit JSON to stdout and optionally to a report file.

Usage from repository root after the custodian CSV is obtained:
```bash
python scripts/gis/audit-dki-kelurahan-codes.py /path/to/data-potensi-desa-kelurahan.csv --output /path/to/dki-code-audit.json
```

The utility is diagnostic only. It does not normalize code punctuation, convert identifiers to numbers, compare against DPMPTSP, validate legal status, download geometry, or modify any source data. A clean report is not legal or source certification. XLSX must first be exported to CSV by the user/custodian or a separately reviewed offline conversion step.

### Verification status

- Utility file creation committed successfully.
- The utility has not yet been executed against the official 267-row dataset because the full source file/API response has not been retrieved.
- No synthetic 267-row file was generated to simulate a pass.
- No database, service, geometry, migration, or deployment action was performed.
