# GIS Feature Store — Acceptance Matrix and Implementation Gate

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: planning artifact only. No schema, SQL function, storage bucket, API route, migration, or deployment is implemented by this document.

Companion designs:
- `docs/GIS_GEOMETRY_FEATURE_STORAGE_DESIGN.md`
- `docs/GIS_REGISTERED_DATASET_READ_DESIGN.md`
- `docs/GIS_API_READ_ROUTE_AUDIT.md`

## 1. Recommended first implementation boundary

For the first Jakarta UAT, prefer a **static, immutable artifact workflow** over installing PostGIS immediately:
1. retain the original publisher package unchanged in private quarantine storage;
2. create a normalized, immutable GeoJSON artifact only after offline validation;
3. store metadata, checksums, counts, CRS, provenance, and validation report references in the registry;
4. publish a complete artifact atomically;
5. authorize exact mandate + dataset + version + active grant before issuing a short-lived read path;
6. enforce hard response byte/feature/extent limits.

This is only a conditional recommendation. It depends on confirming an existing private object store, its access model, backup/restore, retention, and cost. No R2 bucket or binding is assumed. If these controls cannot be met, do not serve geometry; continue with metadata-only UAT.

PostGIS remains a later option only if a concrete requirement needs server-side spatial filtering, point-in-polygon, spatial joins, or aggregation. No extension installation is authorized by this plan.

## 2. State machine and atomic publication

A feature set must not be visible merely because a file exists.

| State | Meaning | Readable by map API? |
|---|---|---:|
| registered | Dataset metadata exists | No |
| source_quarantined | Original bytes retained; checksum captured | No |
| normalized | Deterministic normalized artifact exists | No |
| validated | Machine checks and human review evidence attached | No |
| approved_for_uat | Registry decision approves exact immutable version | No, until feature set is atomically published and exact grant exists |
| published | Complete feature-set pointer committed for exact version | Only with exact active grant |
| archived | Dataset archived by append-only decision | No |

Publication transaction must verify:
- exact dataset/version is approved;
- normalized artifact checksum and report checksum match registry;
- expected feature count equals stored manifest;
- every feature row/artifact belongs to the exact workspace/dataset/version;
- feature set is complete;
- no other active publication pointer conflicts;
- publication is idempotent for the same checksum/configuration.

Never stream a partially uploaded or partially imported artifact. Failed imports remain quarantined and are not discoverable through the map API.

## 3. Data integrity requirements

| Area | Required invariant | Failure behavior |
|---|---|---|
| Identity | Publisher code stored as text, exact source value | Reject missing/duplicate identity |
| Version | Every feature belongs to one immutable version | Reject cross-version rows |
| Workspace | Every row/artifact tied to one workspace | Deny cross-workspace access |
| CRS | Declared source and normalized CRS recorded | Quarantine unknown CRS |
| Geometry | Expected type, dimensions, finite coordinates | Quarantine invalid geometry |
| Checksums | SHA-256 for original, normalized artifact, manifest, report | Reject mismatch |
| Completeness | Imported count equals approved manifest count | Do not publish |
| Provenance | Publisher, edition, retrieval time, legal basis, license, attribution | Do not approve |
| Reproducibility | Toolchain and configuration digest recorded | Do not approve if unrepeatable |
| History | New edition creates new immutable version | Never update published version in place |

## 4. Read authorization test matrix

Every positive and negative case must execute through the same Worker database role and transaction context used by the API. A mocked helper or source-text assertion is insufficient.

| ID | Scenario | Expected |
|---|---|---|
| AUTH-01 | Exact selected active mandate has active grant for exact workspace/dataset/version | Allow |
| AUTH-02 | Same subject, different selected mandate; only other mandate has grant | Deny |
| AUTH-03 | No grant | Deny |
| AUTH-04 | Grant belongs to another workspace | Deny without enumeration |
| AUTH-05 | Grant belongs to another dataset | Deny |
| AUTH-06 | Grant belongs to prior version | Deny |
| AUTH-07 | Grant revoked before read | Deny |
| AUTH-08 | Dataset archived | Deny |
| AUTH-09 | Version submitted but not approved_for_uat | Deny |
| AUTH-10 | Mandate inactive/expired/revoked | Deny |
| AUTH-11 | Client forges subject, workspace, or mandate in body/query | Ignore client identity; resolve server-side; deny mismatch |
| AUTH-12 | Owner/assistant role without explicit dataset grant | Deny feature read |
| AUTH-13 | Database helper throws or actor resolution is ambiguous | Fail closed |
| AUTH-14 | Grant revoked concurrently with read | Serializable/defined behavior; no post-revoke unauthorized new transaction |
| AUTH-15 | New version submitted after old version grant | New version denied until separately granted |

## 5. Publication and artifact tests

| ID | Scenario | Expected |
|---|---|---|
| PUB-01 | Original source checksum mismatch | Quarantine |
| PUB-02 | Normalized artifact checksum mismatch | Quarantine |
| PUB-03 | Invalid/unknown CRS | Quarantine |
| PUB-04 | Wrong geometry type or non-finite coordinates | Quarantine |
| PUB-05 | Duplicate or null publisher feature code | Quarantine |
| PUB-06 | Feature count differs from manifest | No publication |
| PUB-07 | Import interrupted halfway | No readable feature set |
| PUB-08 | Same source checksum + same normalization config replayed | Idempotent, no duplicate publication |
| PUB-09 | Same source with different normalization config | New run identity and explicit review |
| PUB-10 | New edition arrives | New immutable version; prior version remains unchanged |
| PUB-11 | Archive occurs before read | Deny |
| PUB-12 | Backup/restore | Checksums, counts, and version references preserved |

## 6. API and MapLibre contract guardrails

The browser must never supply:
- arbitrary FeatureServer URLs;
- arbitrary SQL `where` expressions;
- arbitrary layer IDs, table names, or geometry columns;
- caller-selected workspace/subject/mandate identity;
- unrestricted bounding boxes or feature counts.

The API should accept only a registered dataset/version reference plus bounded display parameters. Server resolves workspace and selected mandate from verified session context. Database authorization and feature retrieval happen in one transaction. The response should include only a minimal manifest (dataset/version IDs, CRS, feature count, digest, attribution, and bounded features or an authorized short-lived artifact path).

Do not return private bucket keys, source archive locations, internal SQL errors, grant-event internals, or unrestricted service URLs.

MapLibre/PoraMap remains the frontend choice. Do not replace the map library as part of the feature-store work.

## 7. Staging go/no-go gates

Staging work may be proposed only after all are true:
- [ ] Product Owner explicitly approves a staging change window.
- [ ] Disposable PostgreSQL 17.12 tests pass for DDL, RLS, ACL, SECURITY DEFINER ownership, and transaction context.
- [ ] Two-session grant/revoke/mandate-revocation race tests pass.
- [ ] Artifact storage is confirmed private, backed up, restorable, and cost-free/approved.
- [ ] Official source edition, license, attribution, and data custodian are verified.
- [ ] Full feature-code inventory and geometry validation reports are available.
- [ ] API size/feature/extent/time limits are tested.
- [ ] Rollback and data-retention plan is approved.
- [ ] No sensitive voter/resident/household-level data enters the dataset.

Until every gate is checked, keep the system metadata-only and fixture-only. Production remains NO-GO.

## 8. Migration A command-test evidence — 2026-12-26

Latest verified CI checkpoint:
- Commit: `5ec0a90fae42012a2e7b4137f13197e3445a2352`
- Workflow: `GIS Migration A tests`, run #37 (`51871283176`)
- Result: success; the `postgres-proposal-tests` job and all workflow steps passed.

The PGlite suite now exercises registry lifecycle/replay behavior, grant/revoke replay, duplicate revoke rejection (`55000`), cross-workspace grant denial (`42501`), grant denial for an inactive/revoked target, archive denial, actor revocation, and direct registry write denial for the application role.

This is **proposal-level test evidence only**. It does not establish behavior under the deployed PostgreSQL 17.12 Worker role, real RLS/ACL/function ownership, transaction-local session context, or concurrent independent sessions. Those remain separate staging gates and must not be represented as passed.

## 9. Explicit non-actions in this checkpoint

This acceptance matrix does not:
- create or execute SQL;
- install PostGIS;
- create or bind R2/object storage;
- import or download geometry;
- create an API endpoint;
- enable feature flags;
- alter staging or production;
- approve the source data or grant access.

