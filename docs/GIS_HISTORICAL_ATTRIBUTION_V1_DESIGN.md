# GIS Historical Attribution v1 — Design Proposal

Date: 2026-12-26
Branch: feat/gis-01-jakarta-foundation
Status: conceptual design only. No DDL, migration, API, feature flag, storage, or deployment change.

## 1. Objective

Preserve what was known about a campaign activity's location at the time an explicit association or reviewed correction was recorded. Later edits to a mutable Agenda/PORA catalog row must not silently rewrite historical geographic reporting.

This design does not claim that a recorded location is proof of physical presence, a verified visit, or official administrative attribution.

## 2. Evidence concepts that must remain separate

| Evidence | Meaning | Does not prove |
|---|---|---|
| Campaign register completion | Operational register state and recorded completion time/evidence code | Physical visit or official geography |
| Campaign source link | Explicit association to an Agenda/task source at a recorded time | Historical source content unless snapshotted |
| Location attribution assertion | Reviewed statement linking a campaign entry/source to a location identity at a point in time | Physical presence or official boundary membership by itself |
| Administrative attribution | A code/feature relationship against an exact approved boundary version | Legal validity outside that edition/validity period |
| Verified visit | A separate evidence workflow with independent controls | Must never be inferred from the four rows above |

## 3. Proposed logical record

A future append-only attribution assertion should contain:

- workspace_id, campaign_id, entry_id, and a stable assertion_id;
- source kind and stable source row identifier;
- source row/version identifier where the source system supports it;
- source location identifier and a minimal snapshot of location fields needed to explain the assertion;
- attribution method: explicit_catalog_reference, manual_reviewed, or spatial_intersection;
- recorded timestamp, actor subject, actor mandate, and reason/evidence reference;
- optional administrative dataset ID and exact immutable dataset version ID;
- optional administrative feature code and code system (KEMENDAGRI_PUM, BPS, or another explicitly reviewed system);
- for spatial attribution, source geometry/artifact digest, CRS, predicate, and processing version;
- optional supersedes_assertion_id for a correction, never an UPDATE of the previous assertion.

Avoid storing unnecessary personal data or precise trails of identifiable people. This is a workspace operational provenance record, not a people-tracking system.

## 4. Temporal semantics

Use two explicit time dimensions where required:

- Recorded time: when AYN accepted the assertion.
- Valid/observed time: the time or interval the assertion claims to describe, if supported by evidence.

Do not infer valid time from linked_at, plan start, or completion time unless the evidence contract explicitly supports that interpretation. A late correction records a new assertion and its claimed valid period; it does not erase the earlier record.

Historical reports must state which temporal rule they use. At minimum:
- as_recorded: show the latest assertion known at the report's observation cutoff;
- as_valid_at: show assertions whose supported valid interval includes the requested instant.

If valid time is unknown, keep it unknown. Never manufacture a precise event location from the current mutable source row.

## 5. Corrections and current view

Assertions are append-only. A correction:
1. creates a new assertion;
2. references the assertion it supersedes;
3. records actor, mandate, timestamp, reason, and evidence;
4. preserves the original assertion for audit.

A derived current view may select the latest non-superseded assertion, but the underlying history remains immutable. A correction must not silently rewrite already issued reports; reports should retain their selected assertion IDs and boundary version.

## 6. Administrative boundary binding

Only bind an assertion to an administrative feature when:
- the dataset is registered and the exact version is approved for the intended UAT use;
- source release, license, attribution, checksum, CRS, code inventory, and validation report are recorded;
- feature code and code system are preserved exactly;
- the join method is explicit: publisher-issued code mapping, reviewed manual mapping, or spatial predicate;
- the selected feature belongs to the exact dataset version.

Never join on display name alone. Never convert synthetic IDs, BPS codes, or PUM codes into one another without a versioned, reviewed crosswalk. A spatial intersection is an analytical relationship, not an official legal crosswalk.

## 7. Authorization and privacy

- Write assertions only through a verified scopePostgres transaction and appropriate campaign mandate checks.
- Reading an official feature or derived spatial result additionally requires the exact active dataset/version grant at the database read boundary.
- Metadata visibility is not feature access.
- A grant to one version does not carry to another version.
- Keep user/worker identity, voter/resident data, household information, and identifiable canvassing trails out of the boundary feature store.
- Do not infer verified visits from source links, register completion, catalog binding, or location attribution.

## 8. Migration strategy (future, not approved)

Do not backfill historical assertions from today's mutable Agenda location and label them historical fact. If a backfill is ever required, mark it explicitly as reconstructed_from_current_source, preserve reconstruction timestamp and source version (if any), and exclude it from verified historical metrics unless separately reviewed.

A future migration must first be tested against the exact staging PostgreSQL 17.12 schema, RLS/ACL, session resolver, transaction boundaries, and two-session concurrency cases. It must be separately approved by the Product Owner. This document does not authorize a migration.

## 9. Acceptance scenarios

1. Link a campaign entry to Agenda, then edit Agenda location: prior assertion remains unchanged.
2. Complete the register: it does not automatically create a verified visit.
3. Correct an attribution: new assertion references old; old remains queryable in audit.
4. Query as_recorded before and after correction: results differ only according to observation cutoff.
5. Query as_valid_at: only assertions with evidence-backed valid intervals qualify.
6. Change administrative dataset version: old report still identifies its original version.
7. Revoke a dataset grant: subsequent official feature reads are denied.
8. A synthetic location ID cannot be converted to an official administrative code without a validated crosswalk.
9. A source association without location evidence remains unattributed rather than guessed.
10. Historical reports expose attribution method and confidence/quality state.

## 10. Non-goals and current status

This proposal does not implement geolocation, GPS tracking, verified visits, electoral scoring, Quick Count, PostGIS, a new feature store, or a public map API. Existing MapLibre/PoraMap remains the chosen map architecture.

Current campaign coverage remains a report of current linked synthetic Agenda catalog locations. It is not historical geographic truth.

No schema or application behavior is changed by this design.
