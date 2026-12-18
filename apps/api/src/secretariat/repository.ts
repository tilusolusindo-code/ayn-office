import type { LetterAssign, LetterCreate, LettersPage } from '@ayn/contracts'
import type { D1Database } from '@cloudflare/workers-types'
import type { AccessIdentity } from '../access/identity'

export const secretariatActorScope = `
  WITH actor AS (
    SELECT m.* FROM sessions s JOIN identities i ON i.subject=s.subject
    JOIN active_mandates m ON m.subject=i.subject
    WHERE s.id_hash=?1 AND i.subject=?2 AND i.email=?3 AND m.id=?4
      AND s.revoked_at IS NULL AND s.expires_at>unixepoch()
      AND m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL
  )
`
const assignment = "l.direction='incoming' AND l.status <> 'archived' AND a.role='owner'"
const archival = `l.status <> 'archived' AND (a.role='owner' OR l.direction='outgoing' OR
  (l.status='assigned' AND a.id=l.assigned_to))`
type Row = Omit<LettersPage['entries'][number],'canAssign'|'canArchive'> & {canAssign:number;canArchive:number}

export function secretariatRepository(db:D1Database,identity:AccessIdentity,sessionHash:string,mandate:string) {
  const actor = [sessionHash,identity.subject,identity.email,mandate] as const
  const query = (sql:string) => db.prepare(secretariatActorScope + sql)
  const visible = (id:string) => query('SELECT 1 FROM actor a JOIN secretariat_letters l ON l.workspace_id=a.workspace_id WHERE l.id=?5')
    .bind(...actor,id).first()
  return {
    async letters(after?:string):Promise<LettersPage|null> {
      const [permission,result] = await db.batch([
        query('SELECT 1 FROM actor').bind(...actor),
        query(`SELECT l.id,l.direction,l.reference,l.letter_date AS letterDate,l.counterparty,l.subject,l.summary,l.status,l.version,
          l.instruction,i.email AS assigneeEmail,(${assignment}) AS canAssign,(${archival}) AS canArchive
          FROM actor a JOIN secretariat_letters l ON l.workspace_id=a.workspace_id
          LEFT JOIN mandates m ON m.id=l.assigned_to LEFT JOIN identities i ON i.subject=m.subject
          WHERE (?5 IS NULL OR l.id>?5) ORDER BY l.id LIMIT 21`).bind(...actor,after ?? null),
      ])
      if (!permission?.results.length || !result) return null
      const rows = result.results as unknown as Row[]
      return {entries:rows.slice(0,20).map((row)=>({...row,canAssign:Boolean(row.canAssign),canArchive:Boolean(row.canArchive)})),
        next:rows.length>20?rows[19]!.id:null}
    },
    async assignees(after?:string) {
      const [permission,result] = await db.batch([
        query("SELECT 1 FROM actor WHERE role='owner'").bind(...actor),
        query(`SELECT m.id,i.email FROM actor a JOIN active_mandates m ON m.workspace_id=a.workspace_id
          JOIN identities i ON i.subject=m.subject
          WHERE a.role='owner' AND m.role='assistant' AND m.event_id IS NULL AND m.subject<>a.subject
            AND (?5 IS NULL OR m.id>?5) ORDER BY m.id LIMIT 21`).bind(...actor,after ?? null),
      ])
      if (!permission?.results.length || !result) return null
      const rows = result.results as {id:string;email:string}[]
      return {entries:rows.slice(0,20),next:rows.length>20?rows[19]!.id:null}
    },
    async create(input:LetterCreate) {
      const args = [...actor,input.id,input.direction,input.reference,input.letterDate,input.counterparty,input.subject,input.summary] as const
      const inserted = await query(`INSERT INTO secretariat_letters(workspace_id,id,direction,reference,letter_date,counterparty,subject,summary,created_by,updated_by,updated_at)
        SELECT a.workspace_id,?5,?6,?7,?8,?9,?10,?11,a.id,a.id,unixepoch() FROM actor a WHERE 1
        ON CONFLICT DO NOTHING RETURNING id`).bind(...args).first()
      if (inserted) return 'created'
      const replay = await query(`SELECT 1 FROM actor a JOIN secretariat_letters l ON l.workspace_id=a.workspace_id
        WHERE l.id=?5 AND l.direction=?6 AND l.reference=?7 AND l.letter_date=?8 AND l.counterparty=?9
          AND l.subject=?10 AND l.summary=?11 AND l.created_by=a.id`).bind(...args).first()
      return replay?'replayed':await query('SELECT 1 FROM actor').bind(...actor).first()?'conflict':'not_found'
    },
    async assign(id:string,input:LetterAssign) {
      const changed = await query(`UPDATE secretariat_letters AS l
        SET status='assigned',assigned_to=?7,instruction=?8,version=version+1,updated_by=?4,updated_at=unixepoch()
        WHERE l.id=?5 AND l.version=?6 AND EXISTS (
          SELECT 1 FROM actor a JOIN active_mandates target ON target.workspace_id=a.workspace_id
          WHERE a.workspace_id=l.workspace_id AND ${assignment} AND target.id=?7
            AND target.role='assistant' AND target.event_id IS NULL AND target.subject<>a.subject
        ) RETURNING id`).bind(...actor,id,input.version,input.assigneeId,input.instruction).first()
      return changed?'updated':await visible(id)?'conflict':'not_found'
    },
    async archive(id:string,version:number) {
      const changed = await query(`UPDATE secretariat_letters AS l
        SET status='archived',version=version+1,updated_by=?4,updated_at=unixepoch()
        WHERE l.id=?5 AND l.version=?6 AND EXISTS (
          SELECT 1 FROM actor a WHERE a.workspace_id=l.workspace_id AND ${archival}
        ) RETURNING id`).bind(...actor,id,version).first()
      return changed?'updated':await visible(id)?'conflict':'not_found'
    },
  }
}
