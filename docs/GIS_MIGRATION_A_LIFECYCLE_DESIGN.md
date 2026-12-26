# GIS Migration A — Lifecycle Design (Review Draft)

Status: design artifact only. NOT a numbered migration. NOT executable SQL.
Branch: feat/gis-01-jakarta-foundation
Date: 2026-12-25

## 1. Scope

Migration A establishes metadata and governance for reviewed Jakarta boundary datasets and versions. It does not install PostGIS, store geometry, import features, create election results, or introduce Quick Count. It does not change the existing AYN IAM hierarchy.

The existing `gis_datasets`, `gis_dataset_versions`, `gis_dataset_decisions`, and `gis_mandate_dataset_scopes` proposal remains the starting schema, but its read-only tables alone are not a complete registry.

## 2. Verified IAM constraints

Staging SQL inspection confirms:
- `workspaces(id)` is the workspace PK.
- `identities(subject)` is the identity PK; email is unique.
- `mandates(id)` is the mandate PK. There is no unique key on `(id, workspace_id)`.
- `mandates.workspace_id` references `workspaces(id)`.
- `mandates(workspace_id,event_id)` references `access_events(workspace_id,id)`.
- `mandates(workspace_id,event_id,division_id)` references `access_divisions(workspace_id,event_id,id)`.
- `mandates.subject` references `identities(subject)`.
- `staging_actor(require_selected boolean DEFAULT true)` returns `id,subject,workspace_id,event_id,division_id,role` and is based on the verified session subject plus selected active mandate.

No assumption may be made that `mandates(id,workspace_id)` is a valid composite FK target. The first revision will preserve the current IAM primary/foreign keys and validate the cross-table workspace and subject relationships in database command functions under row locks. A candidate-key approach may be reconsidered only if explicitly tested and approved; it is not required by this design.

## 3. Actor and workspace invariant

Every mutating command must:
1. Require a verified session via `staging_actor(true)`.
2. Require the selected actor row to match the target workspace.
3. Require an unscoped owner/assistant mandate: role in `owner, assistant`, `event_id IS NULL`, `division_id IS NULL`.
4. For commands that act on behalf of a separate target mandate, lock and verify that target mandate belongs to the same workspace. Do not infer target subject from caller-supplied input.
5. Derive `actor_mandate_id` and `actor_subject` from the same `staging_actor()` row, never from independent request values.
6. Use explicit schema-qualified object names and a fixed `search_path = pg_catalog, ayn_office, pg_temp` for SECURITY DEFINER functions.
7. Revoke EXECUTE from PUBLIC and grant only the dedicated `ayn_staging_iam_agenda` role. Confirm effective ACL with `aclexplode`.
8. Return non-enumerating `not_found` outcomes for inaccessible workspace/mandate/dataset IDs.

The dedicated staging role is NOLOGIN, NOBYPASSRLS. SECURITY DEFINER command functions must therefore perform all authorization checks explicitly; RLS is defense in depth, not the only authorization check inside a definer function.

## 4. Dataset lifecycle

Allowed states: `draft`, `review_required`, `approved_for_uat`, `archived`.

Commands (all atomic and idempotent by caller-supplied request UUID):
- `create_dataset`: create metadata only in `draft`. Publisher/kind pairing and jurisdiction code are constrained. A source URL must be HTTPS. The dataset starts without an approved version.
- `submit_version`: add an immutable version record in `review_required`. Require source release, validity interval, CRS, format, source hash, license evidence, attribution evidence, and feature count where known. Do not accept geometry payloads in this migration.
- `return_version`: record a decision with a reason and return the version to `draft` for correction. Do not UPDATE or DELETE the prior decision.
- `approve_version_for_uat`: only an authorized unscoped owner/assistant can approve. Require source and license evidence, attribution, checksum, CRS, topology validation evidence, and feature-code validation evidence. Approval is for staging UAT only, not official production certification.
- `reject_version`: append a rejection decision; rejected versions cannot be edited or approved. A corrected submission creates a new version.
- `archive_dataset`: archive the dataset and prevent new scope grants or approvals. Existing history remains readable to authorized actors.

The dataset's current state is derived from its latest accepted lifecycle decision under a dataset row lock. Avoid a mutable status field becoming an independent source of truth. If a cached status column is retained, only command functions may change it and a consistency test must compare it to the decision log.

## 5. Append-only guarantees

- `gis_dataset_decisions` is append-only: no UPDATE or DELETE grants to the runtime role; a trigger rejects UPDATE/DELETE for all roles except an explicitly controlled maintenance path (none in this proposal).
- `gis_dataset_versions` is immutable after insert. Corrections require a new version. No UPDATE/DELETE grants to runtime.
- `gis_datasets` metadata is immutable except controlled archive lifecycle. Prefer a separate append-only archive decision and derived view over updating `archived_at`.
- Scope grants/revocations are represented as append-only events. Do not overwrite the original grant timestamp or erase revoked history.
- A request-id uniqueness constraint is scoped to workspace and command family. Reuse with identical canonical payload returns `replayed`; reuse with a different payload returns `conflict`.

Triggers are defense-in-depth. The only supported mutation path is the command API backed by SECURITY DEFINER functions with explicit actor validation.

## 6. Dataset scope lifecycle

A scope grant references a dataset version and a target mandate. The grant command must lock the dataset/version and target mandate, then verify:
- target mandate is active and belongs to the same workspace;
- target mandate's identity is derived from the actual mandate row;
- the grantor is an unscoped owner/assistant in that workspace;
- dataset/version is approved_for_uat and not archived;
- feature allowlist is non-empty, normalized, unique, and validated against the approved version's feature-code inventory (once that inventory exists).

A revoke command appends a revocation event. Revocation is idempotent and cannot be reversed by editing the original grant. A new grant is a new event. Since this Migration A does not store geometries or feature-code inventory yet, feature allowlist grants must remain disabled until the validated inventory source exists.

## 7. Concurrency and idempotency

- Lock dataset row before version lifecycle transitions.
- Lock target mandate row before grant/revoke.
- Lock order is fixed: dataset -> version -> mandate -> request/event record.
- Request UUID plus canonical payload hash prevents duplicate effects.
- Replays must return the original outcome and must not append duplicate decisions.
- A conflicting request UUID with different payload returns conflict.
- Use a single transaction per command. Any failure rolls back all state and audit writes.

## 8. Read model and RLS

The existing owner/assistant read policies can remain as the first staging read surface. RLS predicates must remain workspace-bound and must not grant event/division mandates access to the global dataset registry.

Do not force RLS on existing tables globally. Test behavior under the exact NOLOGIN application role and Hyperdrive runtime, including SECURITY DEFINER ownership, role membership, and transaction-local `ayn.subject`, `ayn.session_token`, and `ayn.mandate` settings.

## 9. Required tests before a numbered migration exists

### Actor/scope
- no session, revoked session, expired session -> denied;
- missing or invalid selected mandate -> denied;
- event/division-scoped mandate -> denied for global registry;
- wrong workspace -> non-enumerating not_found;
- target mandate from another workspace -> denied;
- forged actor_subject inconsistent with mandate -> impossible because caller cannot supply actor identity; database derives it;
- concurrent mandate revoke during command -> deterministic denial or serialized completion, never cross-workspace write.

### Lifecycle
- create dataset -> draft;
- submit version -> review_required;
- return -> draft with immutable decision;
- approve -> approved_for_uat only with all evidence;
- reject -> immutable rejected version;
- archive -> no new approval/scope grants;
- invalid transition -> conflict;
- update/delete of version or decision -> rejected;
- replay same request/payload -> replayed, one effect;
- replay same request/different payload -> conflict;
- concurrent approvals -> one valid terminal transition.

### Scope
- grant only approved, non-archived version;
- grant target mandate must be same workspace and active;
- revoked grant remains in history;
- repeated revoke is idempotent;
- feature allowlist remains disabled until version feature inventory exists.

### Runtime and deployment
- routes default-off in the dedicated staging profile;
- V3.3 gate required;
- route-specific feature flags required;
- unauthorized request rejected before body parsing for mutation routes;
- DB client closes on all success/error paths;
- no route is enabled in production;
- deployed commit and effective flags must be verified before UAT.

## 10. Release gates and exclusions

This design is not authorization to apply a migration or enable flags. Before implementation is converted to a numbered migration:
- the exact staging function definitions and grants must be reviewed;
- the current schema and migration history must be reconciled;
- SQL tests must run in an isolated disposable PostgreSQL database and against staging only after explicit approval;
- backup/restore and rollback rehearsal must be accepted by the Product Owner.

No PostGIS install, geometry import, external tile-provider commitment, production deployment, or Quick Count is included.
