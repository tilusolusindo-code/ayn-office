import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'

const root = new URL('../../', import.meta.url)
const readSql = (path: string) => readFile(new URL(path, root), 'utf8')

function functionBody(sql: string, name: string) {
  const start = sql.indexOf('CREATE FUNCTION ' + name + '(')
  expect(start, name + ' must be declared').toBeGreaterThanOrEqual(0)
  const end = sql.indexOf('\n$$;', start)
  expect(end, name + ' must have a closed dollar-quoted body').toBeGreaterThan(start)
  return sql.slice(start, end + 4)
}

it('keeps every registry proposal function body dollar-quoted', async () => {
  const files = await Promise.all([
    readSql('database/postgres/proposals/gis_migration_a_registry_v2.sql'),
    readSql('database/postgres/proposals/gis_migration_a_registry_commands_v1.sql'),
    readSql('database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql'),
  ])
  for (const sql of files) {
    const openers = (sql.match(/\bAS \$\$/g) ?? []).length
    const closers = (sql.match(/\n\$\$;/g) ?? []).length
    expect(openers).toBeGreaterThan(0)
    expect(openers).toBe(closers)
    expect(sql).not.toMatch(/\nAS \$\n/)
    expect(sql).not.toMatch(/\n\$;\n/)
  }
})

it('serializes dataset creation before checking the natural key', async () => {
  const sql = await readSql('database/postgres/proposals/gis_migration_a_registry_commands_v1.sql')
  const body = functionBody(sql, 'gis_create_dataset')
  const lock = body.indexOf("'gis:dataset:'||p_workspace_id||':'||p_dataset_id::text")
  const lookup = body.indexOf('SELECT * INTO existing')
  expect(lock).toBeGreaterThanOrEqual(0)
  expect(lookup).toBeGreaterThan(lock)
  expect(body).toContain('pg_advisory_xact_lock')
})

it.each([
  ['gis_submit_dataset_version', 'gis_dataset_decisions'],
  ['gis_decide_dataset_version', 'gis_dataset_decisions'],
  ['gis_archive_dataset', 'gis_dataset_decisions'],
  ['gis_grant_dataset_scope', 'gis_mandate_dataset_scope_events'],
  ['gis_revoke_dataset_scope', 'gis_mandate_dataset_scope_events'],
])('takes the request lock before replay lookup in %s', async (name, table) => {
  const path = name.startsWith('gis_grant') || name.startsWith('gis_revoke')
    ? 'database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql'
    : 'database/postgres/proposals/gis_migration_a_registry_commands_v1.sql'
  const sql = await readSql(path)
  const body = functionBody(sql, name)
  const lock = body.indexOf('gis_lock_command_request(p_workspace_id,p_request_id)')
  const replay = body.indexOf('SELECT * INTO prior FROM ayn_office.' + table)
  expect(lock).toBeGreaterThanOrEqual(0)
  expect(replay).toBeGreaterThan(lock)
  expect(body.indexOf('gis_lock_command_request(p_workspace_id,p_request_id)', lock + 1)).toBe(-1)
})

it('keeps the request lock helper private to the proposal owner', async () => {
  const sql = await readSql('database/postgres/proposals/gis_migration_a_registry_commands_v1.sql')
  const helper = functionBody(sql, 'gis_lock_command_request')
  expect(helper).toContain('pg_advisory_xact_lock')
  expect(helper).toContain('hashtextextended')
  expect(sql).toMatch(/REVOKE ALL ON FUNCTION gis_lock_command_request\(text,uuid\)[\s\S]*?FROM PUBLIC;/)
  expect(sql).not.toMatch(/GRANT EXECUTE ON FUNCTION gis_lock_command_request/)
})


it('uses a deterministic actor/target mandate lock pair for scope changes', async () => {
  const commands = await readSql('database/postgres/proposals/gis_migration_a_registry_commands_v1.sql')
  const scope = await readSql('database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql')
  const helper = functionBody(commands, 'gis_require_registry_actor_pair')
  expect(helper).toContain('FROM ayn_office.workspaces w')
  expect(helper.indexOf('FROM ayn_office.workspaces w')).toBeLessThan(helper.indexOf('FOR locked_mandate_id IN'))
  expect(helper).toMatch(/FROM ayn_office\.workspaces w[\s\S]*?FOR UPDATE;/)
  expect(helper).toContain('ORDER BY m.id')
  expect(helper).toContain('FOR locked_mandate_id IN')
  expect(helper).toContain('WHERE m.id=locked_mandate_id AND m.workspace_id=p_workspace_id')
  expect(helper).toContain('FOR UPDATE')
  expect(helper).toContain('locked_count:=locked_count+1')
  expect(helper).not.toContain('GET DIAGNOSTICS locked_count = ROW_COUNT')
  expect(commands).toMatch(/REVOKE ALL ON FUNCTION[^;]*gis_require_registry_actor_pair\(text,text\)[\s\S]*?FROM PUBLIC;/)

  for (const name of ['gis_grant_dataset_scope', 'gis_revoke_dataset_scope']) {
    const body = functionBody(scope, name)
    const actor = body.indexOf('gis_require_registry_actor(p_workspace_id)')
    const request = body.indexOf('gis_lock_command_request(p_workspace_id,p_request_id)')
    const replay = body.indexOf('SELECT * INTO prior')
    const pairAfterReplay = body.indexOf('gis_require_registry_actor_pair(p_workspace_id,')
    expect(actor).toBeGreaterThanOrEqual(0)
    expect(request).toBeGreaterThan(actor)
    expect(replay).toBeGreaterThan(request)
    expect(pairAfterReplay).toBeGreaterThan(replay)
  }

  const revoke = functionBody(scope, 'gis_revoke_dataset_scope')
  expect(revoke.indexOf('staging_actor(true)')).toBeLessThan(revoke.indexOf('SELECT * INTO grant_row'))
  expect(revoke).toContain('FOR UPDATE')
  expect(revoke.match(/Scope grant not found/g)?.length).toBe(2)
})


it('documents the existing IAM workspace-before-mandate mutation lock order', async () => {
  const iam = await readSql('apps/api/src/access/postgres-delegation.ts')
  const wrapper = iam.indexOf('function mutate<T>')
  const workspaceLock = iam.indexOf('FOR UPDATE OF w', wrapper)
  const callback = iam.indexOf('operation(tx)', workspaceLock)
  expect(wrapper).toBeGreaterThanOrEqual(0)
  expect(workspaceLock).toBeGreaterThan(wrapper)
  expect(callback).toBeGreaterThan(workspaceLock)

  const revoke = iam.slice(iam.indexOf('async revokeMandate('))
  expect(revoke).toContain('mutate(false')
  expect(revoke).toContain('UPDATE ayn_office.mandates SET revoked_at=')

  const roleChange = iam.slice(iam.indexOf('async changeRole('), iam.indexOf('async revokeMandate('))
  expect(roleChange).toContain('mutate<RoleChangeOutcome>')
  expect(roleChange).toContain('change_mandate_role(')

  const commands = await readSql('database/postgres/proposals/gis_migration_a_registry_commands_v1.sql')
  const pair = functionBody(commands, 'gis_require_registry_actor_pair')
  expect(pair.indexOf('FROM ayn_office.workspaces w')).toBeLessThan(pair.indexOf('FOR locked_mandate_id IN'))
  expect(pair.indexOf('ORDER BY m.id')).toBeLessThan(pair.indexOf('WHERE m.id=locked_mandate_id'))
  expect(pair.indexOf('WHERE m.id=locked_mandate_id')).toBeLessThan(pair.indexOf('FOR UPDATE',pair.indexOf('WHERE m.id=locked_mandate_id')))
  expect(pair).toContain('workspaces')
})

it('locks the workspace before the actor mandate and revalidates after waiting', async () => {
  const commands = await readSql('database/postgres/proposals/gis_migration_a_registry_commands_v1.sql')
  const helper = functionBody(commands, 'gis_require_registry_actor')
  const workspaceLock = helper.indexOf('FROM ayn_office.workspaces w')
  const mandateLock = helper.indexOf('FROM ayn_office.mandates m')
  const finalActorCheck = helper.lastIndexOf('FROM ayn_office.staging_actor(true) a')
  expect(workspaceLock).toBeGreaterThanOrEqual(0)
  expect(mandateLock).toBeGreaterThan(workspaceLock)
  expect(finalActorCheck).toBeGreaterThan(mandateLock)
  expect(helper).toMatch(/FROM ayn_office\.workspaces w[\s\S]*?FOR UPDATE;/)
  expect(helper).toMatch(/FROM ayn_office\.mandates m[\s\S]*?FOR UPDATE;/)
})

it.each([
  'gis_create_dataset',
  'gis_submit_dataset_version',
  'gis_decide_dataset_version',
  'gis_archive_dataset',
])('obtains the workspace/actor lock before the request lock in %s', async (name) => {
  const commands = await readSql('database/postgres/proposals/gis_migration_a_registry_commands_v1.sql')
  const body = functionBody(commands, name)
  const actor = body.indexOf('gis_require_registry_actor(p_workspace_id)')
  expect(actor).toBeGreaterThanOrEqual(0)
  if (name === 'gis_create_dataset') {
    const datasetLock = body.indexOf("'gis:dataset:'||p_workspace_id||':'||p_dataset_id::text")
    expect(datasetLock).toBeGreaterThan(actor)
    const advisoryLock = body.indexOf('pg_catalog.pg_advisory_xact_lock')
    expect(advisoryLock).toBeGreaterThan(actor)
    expect(advisoryLock).toBeLessThan(datasetLock)
  } else {
    const request = body.indexOf('gis_lock_command_request(p_workspace_id,p_request_id)')
    expect(request).toBeGreaterThan(actor)
  }
})

it('checks grant replay before exact-target chain validation and never re-queries active_mandates', async () => {
  const scope = await readSql('database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql')
  const grant = functionBody(scope, 'gis_grant_dataset_scope')
  const replay = grant.indexOf('SELECT * INTO prior')
  // Target validation is delegated to the exact-target lookup definer; the grant body
  // must not re-query active_mandates (its subject-scoped RLS hides a valid cross-subject target).
  const exactTarget = grant.indexOf('gis_require_registry_actor_pair(p_workspace_id,p_target_mandate_id)')
  expect(replay).toBeGreaterThanOrEqual(0)
  expect(exactTarget).toBeGreaterThan(replay)
  expect(grant).not.toContain('FROM ayn_office.active_mandates')
})

it('checks revoke replay before rejecting an already-revoked grant', async () => {
  const scope = await readSql('database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql')
  const revoke = functionBody(scope, 'gis_revoke_dataset_scope')
  const replay = revoke.indexOf('SELECT * INTO prior')
  const duplicateRevoke = revoke.indexOf("action='revoked' AND e.grant_event_id=p_grant_event_id")
  expect(replay).toBeGreaterThanOrEqual(0)
  expect(duplicateRevoke).toBeGreaterThan(replay)
})

it('removes the unused direct registry actor assertion helper', async () => {
  const sql = await readSql('database/postgres/proposals/gis_migration_a_registry_v2.sql')
  expect(sql).not.toContain('CREATE FUNCTION gis_assert_registry_actor(')
  expect(sql).not.toContain('gis_assert_registry_actor(text,text,text)')
})

it('keeps schema assertion and trigger helpers private from the Worker role', async () => {
  const sql = await readSql('database/postgres/proposals/gis_migration_a_registry_v2.sql')
  expect(sql).toMatch(/REVOKE ALL ON FUNCTION gis_assert_mandate_workspace\(text,text,text\),[\s\S]*?gis_registry_insert_guard\(\),gis_reject_history_mutation\(\)\s+FROM PUBLIC, ayn_staging_iam_agenda;/)
  expect(sql).not.toMatch(/GRANT EXECUTE ON FUNCTION gis_assert_mandate_workspace/)
  expect(sql).not.toMatch(/GRANT EXECUTE ON FUNCTION gis_assert_registry_actor/)
  expect(sql).toMatch(/GRANT SELECT ON gis_datasets,[\s\S]*?TO ayn_staging_iam_agenda;/)
})

it('keeps the read-only preflight safe when the staging Worker role is absent', async () => {
  const preflight = await readSql('database/postgres/preflight/gis_migration_a_preflight.sql')
  expect(preflight).toContain('BEGIN TRANSACTION READ ONLY;')
  expect(preflight).toContain("EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='ayn_staging_iam_agenda')")
  expect(preflight).toContain("pg_catalog.acldefault('f',p.proowner)")
  expect(preflight).toContain("acl.grantee=0 AND acl.privilege_type='EXECUTE'")
  expect(preflight.trimEnd().endsWith('ROLLBACK;')).toBe(true)
  expect(preflight).not.toMatch(/\b(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE)\s+(TABLE|FUNCTION|ROLE|EXTENSION|INTO)\b/i)
})
