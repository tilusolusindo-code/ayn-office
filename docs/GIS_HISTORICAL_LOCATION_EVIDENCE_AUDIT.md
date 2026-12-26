# GIS Historical Location and Campaign Evidence Audit

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: static source audit; no database, migrations, feature flags, deployment, or production changes.

## Scope

Trace the current campaign register, source-link, reconciliation, and area-coverage paths to determine whether location attribution is historically stable.

## Findings

### 1. Campaign register lifecycle records plan events, not geographic snapshots

`postgres-campaign-register.ts` reads plan rows and the latest `campaign_register_audit` version. Completion stores an occurrence timestamp and an evidence-code label. The read model does not itself establish an independently verified visit or preserve an administrative-boundary version.

### 2. Source links preserve association time, but not source-location history

`postgres-campaign-source-links.ts` returns `linked_at` from the source-link record and labels it `explicit_operational_association`. The association timestamp records when a source was linked. It does not snapshot the Agenda row's location, its administrative code, its geometry, or the boundary dataset version.

### 3. Area coverage deliberately reads the current Agenda location

`postgres-campaign-area-coverage.ts` joins the current `agenda_entries` row through `campaign_register_source_links`, filters `synthetic_location_id` to `arena-utara`, `balai-utara`, and `taman-selatan`, and aggregates the current linked catalog. The source comment and response contract explicitly describe this as current mutable Agenda catalog attribution, not historical proof.

Consequently, if an Agenda location is edited after a campaign entry is completed or linked, a later area-coverage query may attribute that old campaign entry using the newer Agenda location. The implementation currently discloses this limitation; it does not provide immutable historical location attribution.

### 4. Reconciliation is temporal for register status, not geography

`postgres-campaign-reconciliation.ts` evaluates register audit timestamps against an observation time and classifies entries as open, completed, cancelled, or inconsistent. It does not join a versioned location snapshot or administrative boundary version. Temporal correctness of the register lifecycle must not be confused with temporal correctness of geographic attribution.

### 5. Campaign catalog binding is also a current catalog decision

`postgres-campaign-catalog-binding.ts` records/reads a binding to a PORA event catalog version and synthetic catalog ID. Its contract explicitly calls this `confirmed_catalog_binding_not_visit_evidence`. This is useful provenance for the catalog decision, but it is not a snapshot of an official polygon or proof of a physical visit.

## Risk statement

Current campaign coverage is a report of completed register entries associated with current linked Agenda catalog locations. It is not a historical map of where activity occurred at the time of completion, not proof of a visit, not official kelurahan/kecamatan attribution, and not an electoral metric.

The current contract already discloses the mutable-location limitation. This audit records the exact underlying reason and defines the future acceptance requirements.

## Future design requirements (not implemented)

1. Add an append-only location-attribution snapshot or immutable source-version reference at the point of explicit campaign association/completion. Do not silently overwrite prior snapshots when Agenda changes.
2. Snapshot the source location identifier, source row/version, attribution method, actor/mandate, and recorded timestamp.
3. When an official administrative code is available, store its code system and exact approved boundary dataset/version separately from the internal location ID.
4. For spatially derived attribution, record geometry/source checksum, CRS, spatial predicate, and boundary version. Do not backfill an official code from a synthetic catalog label.
5. Define correction semantics: a corrected location creates a new auditable assertion; it must not erase the prior assertion.
6. Keep completion evidence, source association, location attribution, and verified-visit evidence as separate concepts.
7. Ensure historical reports query the immutable snapshot valid for the report's chosen observation/occurrence rule, not today's mutable Agenda row.
8. Apply exact dataset grants at the database read boundary before serving any official feature or derived spatial result.

## Required tests before implementation acceptance

- Change an Agenda location after linking: old attribution remains unchanged in historical mode.
- Add a corrected attribution: both old and new assertions remain auditable with actor and timestamps.
- Revoke a dataset grant: subsequent feature reads are denied; already returned reports retain their recorded dataset version.
- Change an official boundary version: historical reports continue to identify the original version.
- A campaign completion or source link alone never increments verified visits.
- Synthetic location IDs never resolve to official administrative codes without a validated, versioned crosswalk.

## Change boundary

This is a source audit and future acceptance specification only. No SQL, table, trigger, API behavior, schema, feature flag, storage object, staging data, or deployment was changed. Existing MapLibre/PoraMap architecture remains unchanged.
