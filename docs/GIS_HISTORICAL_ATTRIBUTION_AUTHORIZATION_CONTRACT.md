# GIS Historical Attribution — Cross-Design Authorization Contract

Date: 2026-12-26
Branch: feat/gis-01-jakarta-foundation
Status: design review only. No SQL, API, policy, migration, feature flag, or deployment change.

## 1. Decision

Historical campaign-location attribution must not reuse GIS registry-management authorization as its write authorization. Three capabilities are separate:

1. Campaign operation: create or correct an attribution assertion for a campaign entry under the existing campaign mandate rules.
2. Registry governance: create datasets, submit/approve versions, archive datasets, and grant/revoke dataset scopes under the GIS registry owner/assistant rules.
3. Official GIS feature access: read features or derived spatial results only when the exact selected active mandate has an active grant for the exact approved dataset version.

A user/mandate may have one capability without having the others.

## 2. Authorization matrix

| Operation | Required authority | Must not imply |
|---|---|---|
| Record source-location snapshot from an authorized campaign entry | Existing campaign command actor + same workspace/campaign/entry checks | GIS registry administration |
| Correct an attribution assertion | Campaign actor authorized for that entry + correction reason/evidence | Permission to alter prior assertion |
| Read a campaign attribution history | Existing campaign read visibility for that campaign/entry | Access to official boundary features |
| Create/submit/approve/archive a GIS dataset | Unscoped workspace owner/assistant under Migration A registry command rules | Campaign write authority |
| Grant/revoke a dataset scope | Unscoped workspace owner/assistant and active target mandate | Automatic campaign authority |
| Read official boundary features | Exact selected active mandate + active grant for exact workspace/dataset/version | Access to another version or all datasets |

## 3. Important separation: snapshot versus official feature access

A campaign attribution can record a minimal snapshot of an internal source location without reading or serving official boundary geometry. This operation must still pass campaign authorization and workspace consistency checks.

If the assertion is later bound to an official administrative feature, the feature lookup must independently satisfy the exact dataset-version grant predicate in the registered GIS read design. A campaign mandate cannot gain boundary access merely because it created the campaign entry or attribution.

Likewise, a GIS dataset grant is not evidence that the grantee visited a place, created a campaign entry, or is authorized to correct that entry.

## 4. Append-only write requirements

- The campaign write path must derive actor subject and mandate from the trusted request/session context; never accept actor identity as authoritative body input.
- The source entry, campaign, and workspace must be checked together within one transaction.
- A correction appends a new assertion referencing the previous assertion; it does not UPDATE/DELETE the old assertion.
- Revalidate the campaign mandate under the established lock order and ensure revocation cannot race into an unauthorized write.
- Use a caller request UUID and canonical payload hash for idempotency. Same ID/same payload replays; same ID/different payload conflicts.
- Do not introduce a new SECURITY DEFINER function until owner, fixed search_path, PUBLIC revocation, exact EXECUTE ACL, RLS interaction, and real Worker role are reviewed.

## 5. Read consistency

A campaign attribution-history endpoint should return assertion metadata only under campaign read visibility. If it also returns official feature properties or geometry, the query must enforce the dataset-version grant in the same transaction and same verified `scopePostgres` context.

Do not authorize in one transaction and fetch geometry in another. Fail closed on missing actor, inactive mandate, missing grant, revoked grant, unapproved version, archived dataset, or database error.

## 6. Existing design compatibility

This contract aligns the historical attribution proposal with:
- Migration A registry lifecycle: owner/assistant governance, immutable versions and decisions, append-only scope events.
- Registered GIS read design: exact selected mandate and exact approved dataset/version grant; metadata visibility is not feature access.
- Campaign source-link and reconciliation implementation: operational association and status history do not independently prove visit or historical geography.

Potential design conflict resolved: the historical attribution table must not use the registry owner/assistant actor guard for campaign assertions. That would either block legitimate campaign operators or incorrectly grant registry-level authority. Conversely, registry read grants must not be treated as campaign mutation mandates.

## 7. Acceptance tests

1. A valid campaign actor can append an internal source-location snapshot without a GIS dataset grant, provided no official feature data is read.
2. A GIS grantee with no campaign authority cannot create or correct campaign attribution.
3. A campaign actor without an exact dataset-version grant cannot read official feature properties or geometry.
4. A grant for another mandate belonging to the same subject does not authorize the selected mandate.
5. A grant for another dataset or version does not authorize the requested feature.
6. Campaign mandate revocation racing with attribution write is serialized and fails closed when revocation wins.
7. Dataset grant revocation racing with feature read is serialized/checked at the database boundary.
8. Corrections preserve the original assertion and are idempotent under concurrent request replay.
9. A source-location snapshot alone never increments verified-visit metrics.
10. No SECURITY DEFINER path is executable by PUBLIC.

## 8. Implementation gate

The live PostgreSQL preflight is still outstanding. Exact campaign FK keys, constraints, RLS, grants, helper definitions, and transaction lock order must be confirmed before executable DDL or API work. Two-session PostgreSQL 17.12 tests are required before staging approval.

No migration, SQL execution, schema change, data backfill, PostGIS installation, geometry import, feature flag, staging deployment, or production deployment is authorized by this document.
