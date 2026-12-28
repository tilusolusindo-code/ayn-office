import { readFile } from 'node:fs/promises'

const root = new URL('../../database/postgres/', import.meta.url)

export type GisV3Part = 'schema' | 'commands' | 'scope_commands' | 'read_authorization' | 'geometry_storage' | 'security_owners'

const files: Record<GisV3Part, string> = {
  schema: '0060_gis_registry_v3_registry.sql',
  commands: '0060_gis_registry_v3_registry.sql',
  scope_commands: '0060_gis_registry_v3_registry.sql',
  read_authorization: '0061_gis_registry_v3_read_authorization.sql',
  geometry_storage: '0062_gis_registry_v3_geometry_storage.sql',
  security_owners: '0063_gis_registry_v3_security_owners.sql',
}

/** Numbered migration file that owns a V3 part (0060 carries three sections). */
export const gisV3MigrationFile = (part: GisV3Part) => files[part]

export const readGisV3Migration = (file: string) => readFile(new URL(file, root), 'utf8')

/** SQL of one V3 part. 0060 is split on its `>>> SECTION` markers so per-part assertions stay precise. */
export async function readGisV3Part(part: GisV3Part): Promise<string> {
  const sql = await readGisV3Migration(files[part])
  if (files[part] !== '0060_gis_registry_v3_registry.sql') return sql
  const start = sql.indexOf(`-- >>> SECTION ${part} `)
  const end = sql.indexOf(`-- <<< END SECTION ${part}`)
  if (start < 0 || end < start) throw new Error(`0060 section ${part} not found`)
  return sql.slice(start, end)
}
