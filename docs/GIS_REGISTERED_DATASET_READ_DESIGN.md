# Registered GIS Dataset Read Boundary — Design

Date: 2026-12-26
Branch: `feat/gis-01-jakarta-foundation`
Status: design only; no API endpoint, SQL function, migration, or database object was created.

## Decision

Do not implement a registered GIS layer read endpoint yet. The repository has a registry proposal and grant/revoke command proposals, but it has no registered geometry/feature storage table and no dataset-serving route. The existing fixture routes are synthetic and are not a substitute.

A future endpoint must authorize the exact active selected mandate against an exact approved dataset version before it can query feature content. Authorization must be enforced at the database query boundary, not only in Hono route code or the map UI.

## Verified source facts

- `gis_mandate_dataset_scope_events` is an append-only event stream. A grant row has `action='granted'`; a revoke row points to the original grant through `grant_event_id`. A partial unique index permits at most one revoke per grant.
- Grant creation requires an active target mandate and an `approved_for_uat` decision for the exact version (decision number 2). Grants are currently limited to `all_features`; allowlists are not enabled.
- The registry proposal grants SELECT on registry tables to the Worker role, but RLS exposes those metadata rows only to unscoped owner/assistant mandates in the workspace. A delegated event/division mandate cannot simply SELECT its own grant row through that policy.
- `scopePostgres` sets `ayn.subject`, `ayn.session_token`, and `ayn.mandate` transaction-locally before each query. The server supplies these values after session verification; callers must not be allowed to choose their own subject or session token.
- `staging_actor(true)` is the trusted database-side actor resolver used by the registry command functions. The selected mandate ID is part of that resolved context.
- There is no geometry/feature table in the Migration A proposal. No registered dataset can be served until a later storage proposal and provenance validation exist.

## Required authorization predicate

For request context resolved by the server, define:

- `workspace_id`: workspace from the validated route/resource context;
- `selected_mandate_id`: mandate resolved from the authenticated request, not trusted from a body field;
- `dataset_id` and `version_id`: requested immutable registry identifiers.

The database must return allow only when all conditions hold:

1. `staging_actor(true)` resolves exactly one active actor for the same workspace and selected mandate; the actor's subject matches the verified session and the mandate is currently active.
2. The target mandate is that exact selected mandate, not merely another mandate belonging to the same subject or workspace.
3. The dataset exists in the same workspace and has no archive decision.
4. The exact version exists under that dataset and has an `approved_for_uat` decision with `decision_no=2`.
5. At least one grant event exists for the exact workspace + target mandate + dataset + version, with `action='granted'`, `scope_kind='all_features'`, and no matching revoke event for its `event_id`.
6. Any failure, missing row, ambiguous actor, malformed context, or database error denies access.

Conceptual SQL predicate (not executable migration SQL):

```sql
EXISTS (
  SELECT 1
  FROM ayn_office.staging_actor(true) actor
  JOIN ayn_office.gis_mandate_dataset_scope_events grant_event
    ON grant_event.workspace_id = actor.workspace_id
   AND grant_event.target_mandate_id = actor.id
   AND grant_event.dataset_id = :dataset_id
   AND grant_event.version_id = :version_id
   AND grant_event.action = 'granted'
   AND grant_event.scope_kind = 'all_features'
  JOIN ayn_office.gis_datasets dataset
    ON dataset.workspace_id = grant_event.workspace_id
   AND dataset.dataset_id = grant_event.dataset_id
  JOIN ayn_office.gis_dataset_versions version
    ON version.workspace_id = grant_event.workspace_id
   AND version.dataset_id = grant_event.dataset_id
   AND version.version_id = grant_event.version_id
  WHERE actor.workspace_id = :workspace_id
    AND actor.id = :selected_mandate_id
    AND actor.role IN ('owner','assistant','event_lead','division_lead','member')
    AND NOT EXISTS (
      SELECT 1
      FROM ayn_office.gis_mandate_dataset_scope_events revoke_event
      WHERE revoke_event.workspace_id = grant_event.workspace_id
        AND revoke_event.action = 'revoked'
        AND revoke_event.grant_event_id = grant_event.event_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM ayn_office.gis_dataset_decisions archived
      WHERE archived.workspace_id = dataset.workspace_id
        AND archived.dataset_id = dataset.dataset_id
        AND archived.action = 'archived'
    )
    AND EXISTS (
      SELECT 1 FROM ayn_office.gis_dataset_decisions approved
      WHERE approved.workspace_id = version.workspace_id
        AND approved.dataset_id = version.dataset_id
        AND approved.version_id = version.version_id
        AND approved.action = 'approved_for_uat'
        AND approved.decision_no = 2
    )
)
```

The role list above is illustrative only. The actual role eligibility must be decided from the AYN access blueprint and the active-mandate model. A role must never grant dataset access without the explicit exact-version grant. The production implementation should not use a broad role allow-list as a substitute for the grant predicate.

## Implementation shape to evaluate after storage exists

Preferred initial shape: a narrowly scoped database helper that returns only an authorization boolean (or a minimal authorization descriptor), followed by a query that reads only the exact authorized dataset/version in the same transaction.

If a `SECURITY DEFINER` helper is necessary to inspect registry rows under their owner/assistant-only RLS policy, its implementation must:
- have a dedicated, non-login, least-privilege owner where supported;
- use a fixed safe `search_path` and schema-qualified object references;
- revoke EXECUTE from PUBLIC and grant it only to the exact Worker role;
- validate `staging_actor(true)` and the transaction-local verified session context internally;
- return no registry metadata, geometry, feature rows, or arbitrary SQL capability;
- avoid dynamic SQL and caller-supplied actor/role/subject claims;
- be tested with the exact Hyperdrive role, including effective RLS, function ownership, role membership, and EXECUTE ACL.

The helper and feature query must execute in one transaction with the `scopePostgres` context. Do not authorize in one transaction and fetch features in a later unbound connection.

## Negative tests required before any route is enabled

- missing grant;
- grant for a different mandate belonging to the same subject;
- grant for a different workspace;
- grant for a different dataset;
- grant for an older or different version;
- grant revoked before the read;
- version not approved;
- dataset archived;
- inactive, expired, revoked, or mismatched selected mandate;
- forged subject, mandate, or workspace request fields;
- restricted mandate with no explicit grant;
- role elevation without a grant;
- registry metadata visibility does not leak to the delegated mandate;
- database error or unresolved actor fails closed.

Positive tests must cover an active grant for the exact mandate/dataset/version and prove that a newly submitted version does not inherit the prior version's grant.

## Explicit non-goals

- No geometry or feature storage design is approved by this note.
- No official BIG or KPU geometry is present or approved.
- No feature-code allowlist, district-specific grant, Quick Count, voter-level data, or real-person location data.
- No route, API contract, SQL helper, migration, feature flag, staging change, or deployment is implemented here.

## Next gate

First design and review the later feature-storage/provenance layer. Then implement the minimal database authorization helper and route against disposable PostgreSQL 17.12, including RLS/ACL and two-session grant/revoke race tests. Only after those pass should the Product Owner consider staging approval.
