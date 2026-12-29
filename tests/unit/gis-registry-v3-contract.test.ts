import { readFile, readdir } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { readGisV3Migration, readGisV3Part } from '../support/gis-v3-sql'

const root = new URL('../../', import.meta.url)
const read = (path: string) => readFile(new URL(path, root), 'utf8')

function body(sql: string, name: string) {
  const start = sql.indexOf('CREATE FUNCTION ' + name + '(')
  expect(start, name + ' declaration').toBeGreaterThanOrEqual(0)
  const end = sql.indexOf('\n$$;', start)
  expect(end, name + ' body terminator').toBeGreaterThan(start)
  return sql.slice(start, end + 4)
}

it('ships V3 as four numbered single-transaction migrations with no leftover proposal copies', async () => {
  const numbered = ['0060_gis_registry_v3_registry.sql','0061_gis_registry_v3_read_authorization.sql',
    '0062_gis_registry_v3_geometry_storage.sql','0063_gis_registry_v3_security_owners.sql']
  for (const file of numbered) {
    const sql = await readGisV3Migration(file)
    expect((sql.match(/^BEGIN;/gm) ?? []).length, file).toBe(1)
    expect((sql.match(/^COMMIT;/gm) ?? []).length, file).toBe(1)
    expect((sql.match(/\bROLLBACK;/g) ?? []).length, file).toBe(0)
    expect(sql, file).not.toContain('PROPOSAL ONLY')
    expect(sql, file).not.toMatch(/\bNOSUPERUSER\b[\s\S]{0,80}\bBYPASSRLS\b(?<!NOBYPASSRLS)/)
    expect(sql, file).not.toMatch(/(?<!NO)SUPERUSER|(?<!NO)BYPASSRLS/)
  }
  const [schema, commands, scope] = await Promise.all([readGisV3Part('schema'), readGisV3Part('commands'), readGisV3Part('scope_commands')])
  expect(schema).toContain('CREATE TABLE gis_dataset_version_evidence')
  expect(commands).toContain('CREATE FUNCTION gis_record_dataset_version_evidence')
  expect(scope).toContain('CREATE FUNCTION gis_grant_dataset_scope')
  const migration0060 = await readGisV3Migration(numbered[0]!)
  expect(migration0060.indexOf('SECTION schema ')).toBeLessThan(migration0060.indexOf('SECTION commands '))
  expect(migration0060.indexOf('SECTION commands ')).toBeLessThan(migration0060.indexOf('SECTION scope_commands '))
  // 0060 creates every registry function invoker-owned; ownership moves to NOLOGIN definers only in 0061-0063.
  expect(migration0060).not.toContain('OWNER TO')
  for (const file of numbered.slice(1)) expect(await readGisV3Migration(file), file).toContain('OWNER TO')
  const proposals = await readdir(new URL('database/postgres/proposals/', root))
  for (const moved of ['gis_registry_v3_schema.sql','gis_registry_v3_commands.sql','gis_registry_v3_read_authorization.sql',
    'gis_registry_v3_geometry_storage.sql','gis_registry_v3_security_owners.sql','gis_registry_v3_rollback_pre_data.sql']) {
    expect(proposals, moved + ' must not exist both as proposal and numbered migration').not.toContain(moved)
  }
})

it('keeps the 0060 scope section identical to the legacy Migration A scope fixture it is shared with', async () => {
  const legacy = await read('database/postgres/proposals/gis_migration_a_registry_scope_commands_v1.sql')
  const strip = (sql: string) => sql.split('\n').filter(line => !line.startsWith('--') && !/^(BEGIN|COMMIT);$/.test(line)).join('\n').trim()
  const section = (await readGisV3Part('scope_commands')).split('\n').filter(line => !line.startsWith('-- >>>')).join('\n')
  expect(strip(section)).toBe(strip(legacy))
})

it('binds approval to exactly eight version-scoped evidence categories', async () => {
  const schema = await readGisV3Part('schema')
  const commands = await readGisV3Part('commands')
  const table = schema.slice(schema.indexOf('CREATE TABLE gis_dataset_decisions'), schema.indexOf('CREATE UNIQUE INDEX gis_dataset_decision_sequence_uq'))
  expect(table).toContain("'license','permission','attribution','checksum','crs','topology','feature_codes','source_metadata'")
  expect(table).toContain("evidence_refs - ARRAY")
  const approve = body(commands, 'gis_decide_dataset_version')
  expect(approve).toContain("ver.reuse_status NOT IN ('permission_granted','open_license_verified')")
  expect(approve).toContain("e.kind='permission'")
  expect(approve).toContain('ev.evidence_sha256 IS NOT NULL')
  expect(approve).toContain('ver.intended_operations <@ ver.permitted_operations')
  expect(approve).toContain("e.kind='source_metadata'")
  expect(approve).toContain('ver.source_metadata_url')
})

it('serializes each request and rejects replay with changed canonical payload', async () => {
  const commands = await readGisV3Part('commands')
  for (const name of ['gis_submit_dataset_version','gis_record_dataset_version_evidence','gis_decide_dataset_version','gis_archive_dataset']) {
    const fn = body(commands, name)
    const lock = fn.indexOf('gis_lock_command_request(p_workspace_id,p_request_id)')
    const replay = fn.indexOf('SELECT * INTO prior')
    expect(lock, name + ' request lock').toBeGreaterThanOrEqual(0)
    expect(replay, name + ' replay lookup').toBeGreaterThan(lock)
    expect(fn).toContain('Request ID already used with different payload')
  }
})

it('serializes target-chain inspection and scope mutations on the workspace lock', async () => {
  const commands = await readGisV3Part('commands')
  const scope = await readGisV3Part('scope_commands')
  const actor = body(commands, 'gis_require_registry_actor')
  const helper = body(commands, 'gis_require_registry_actor_pair')
  const lookup = body(commands, 'gis_lookup_exact_target_chain')
  expect(actor.indexOf('FROM ayn_office.workspaces w WHERE w.id=p_workspace_id FOR UPDATE'))
    .toBeGreaterThan(actor.indexOf('staging_actor(true)'))
  expect(actor.indexOf('Revalidate after the workspace lock')).toBeGreaterThanOrEqual(0)
  expect(helper).toContain('gis_lookup_exact_target_chain')
  expect(helper).toContain('a.id=candidate.id AND a.subject=candidate.subject')
  expect(lookup).toContain('FOR UPDATE')
  expect(lookup).toContain('current_mandate.parent_id')
  expect(lookup).toContain('GIS target delegation chain inactive')
  expect(lookup).toContain('depth>=16')
  expect(lookup).toContain('has_child')
  expect(lookup).toContain('Revalidate the selected actor after the entire target chain is locked')
  for (const name of ['gis_grant_dataset_scope','gis_revoke_dataset_scope']) {
    const fn = body(scope, name)
    expect(fn.indexOf('gis_require_registry_actor')).toBeGreaterThanOrEqual(0)
    expect(fn.indexOf('gis_require_registry_actor_pair')).toBeGreaterThan(fn.indexOf('gis_require_registry_actor'))
  }
})


it('revalidates scope-event targets through the dedicated exact-target boundary', async () => {
  const schema = await readGisV3Part('schema')
  const guard = body(schema, 'gis_registry_insert_guard')
  expect(guard).toContain('gis_lookup_exact_target_chain')
  expect(guard).not.toContain('gis_assert_mandate_workspace(NEW.workspace_id,NEW.target_mandate_id)')
})

it('prevents archiving a dataset while any submitted version is awaiting a decision', async () => {
  const commands = await readGisV3Part('commands')
  const archive = body(commands, 'gis_archive_dataset')
  expect(archive).toContain('Cannot archive dataset with a pending version decision')
  expect(archive).toContain("submitted.action='submitted'")
  expect(archive).toContain('terminal.decision_no=2')
  expect(archive.indexOf('Cannot archive dataset with a pending version decision'))
    .toBeLessThan(archive.indexOf('INSERT INTO ayn_office.gis_dataset_decisions'))
})

it('prevents overlapping pending submissions and direct application writes', async () => {
  const commands = await readGisV3Part('commands')
  const schema = await readGisV3Part('schema')
  const submit = body(commands, 'gis_submit_dataset_version')
  expect(submit).toContain('A dataset version is still awaiting a decision')
  expect(submit).toContain("terminal.decision_no=2")
  expect(schema).toMatch(/REVOKE ALL ON gis_datasets,[\s\S]*?FROM PUBLIC;/)
  expect(schema).not.toMatch(/GRANT\s+(INSERT|UPDATE|DELETE)\s+ON\s+gis_/i)
  expect(commands).toMatch(/REVOKE ALL ON FUNCTION[\s\S]*?FROM PUBLIC;/)
  expect(commands).toMatch(/GRANT EXECUTE ON FUNCTION[\s\S]*?TO ayn_staging_iam_agenda;/)
})


it('keeps a complete SECURITY DEFINER inventory with pinned search_path', async () => {
  const files = await Promise.all([
    readGisV3Part('schema'),
    readGisV3Part('commands'),
    readGisV3Part('scope_commands'),
  ])
  const expected = [
    'gis_assert_mandate_workspace',
    'gis_registry_insert_guard',
    'gis_require_registry_actor',
    'gis_lock_command_request',
    'gis_create_dataset',
    'gis_submit_dataset_version',
    'gis_record_dataset_version_evidence',
    'gis_decide_dataset_version',
    'gis_archive_dataset',
    'gis_lookup_exact_target_chain',
    'gis_require_registry_actor_pair',
    'gis_grant_dataset_scope',
    'gis_revoke_dataset_scope',
  ].sort()
  const discovered: string[] = []
  for (const sql of files) {
    const declarations = [...sql.matchAll(/CREATE FUNCTION\s+([a-zA-Z0-9_]+)\s*\([\s\S]*?\n\$\$;/g)]
    for (const match of declarations) {
      const fn = match[0]
      const name = match[1]!
      if (!/SECURITY DEFINER/i.test(fn)) continue
      discovered.push(name)
      expect(fn, name + ' must pin search_path').toMatch(/SET search_path\s*=\s*pg_catalog(?=\s|,|$)/i)
      expect(fn, name + ' must not resolve writable public schema').not.toMatch(/SET search_path\s*=.*\bpublic\b/i)
    }
  }
  expect(discovered.sort()).toEqual(expected)
  const schema = files[0]
  expect(body(schema, 'gis_reject_history_mutation')).not.toMatch(/SECURITY DEFINER/i)
})
