# GIS Migration A — Review and Test Plan

Status: proposal only; no SQL executed.
Companion: `database/postgres/proposals/gis_migration_a_registry.sql`

## What Migration A introduces

- Workspace-owned dataset registry, separating BIG administrative boundaries from KPU electoral districts.
- Immutable version identity and source provenance fields.
- Append-only decision records.
- Explicit mandate-to-dataset-version scope records.
- RLS-enabled tables with read-only grants to the existing staging IAM role.

It deliberately does not introduce geometry storage, PostGIS dependency, official import, publish/activation, replay, aggregates, or individual voter data.

## Preconditions to verify before approval

1. Confirm the migration runner's expected naming/ledger convention and backup point.
2. Confirm the existing staging role's SELECT and INSERT/function privileges match the proposal's least-privilege assumptions.
3. Confirm all referenced parent keys and identity columns are unique and have compatible types.
4. Confirm staging_actor() returns the columns used by the RLS policies under the Hyperdrive application role.
5. Confirm the application role cannot bypass RLS and is not table owner.
6. Review whether all GIS metadata should be visible to all owner/assistant mandates in a workspace, or only to mandates explicitly granted a dataset scope. The initial SQL uses owner/assistant workspace visibility for registry metadata; this is a deliberate review point, not a final authorization claim.

## Required database tests (isolated transaction / disposable test database)

### Constraints
- Accept BIG + administrative_boundary.
- Accept KPU + electoral_district_boundary.
- Reject BIG + electoral_district_boundary.
- Reject KPU + administrative_boundary.
- Reject invalid Jakarta jurisdiction key.
- Reject invalid SHA-256, invalid period, invalid version status.
- Require election year and electoral level together.
- Reject empty feature allow-list and non-empty all_features list.
- Reject revoked_at earlier than granted_at.

### Authorization
- Owner and assistant can read permitted workspace metadata.
- Event-scoped and division-scoped mandates cannot read registry metadata.
- A mandate from another workspace cannot read rows from this workspace.
- Direct SQL as the application role cannot insert/update/delete any proposed registry row.
- A caller cannot infer or read another mandate's scope grant.
- RLS is tested under the exact database role used by the Worker, not a privileged migration/admin connection.

### Append-only and lifecycle
- A version is not edited in place after review submission; subsequent revisions use a new version id.
- Decision history is append-only for application roles.
- Archive does not delete versions or decisions.
- approved_for_uat is not an official activation state.
- No mutation path is available until the separate API command functions and their role checks are reviewed.

## Known gap before API implementation

The SQL is a first schema proposal, not yet a production-grade immutable store:
- It has no append-only trigger/function yet.
- It has no atomic submit/review/archive command functions.
- It has no mandate scope grant/revoke API.
- It has no geometry/feature table.
- It does not certify source licensing or official authority.
- It does not implement Dapil feature-code validation against an imported KPU artifact.

These are explicit follow-up tasks; do not treat this proposal as ready to apply until they are resolved and reviewed.

## Approval boundary

No migration should be run on staging until the Product Owner approves the final SQL and the backup/rollback plan. Approval of this document alone is not approval to execute SQL.
