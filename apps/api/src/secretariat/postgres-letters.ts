import type { LetterAssign, LetterCreate, LettersPage } from '@ayn/contracts'
import type { AccessIdentity } from '../access/identity'
import type { QueryClient, TransactionClient } from '../access/postgres-delegation'
import { postgresMandateActor } from '../access/postgres-mandate-actor'

const actorSql = postgresMandateActor + `, office_actor AS (
  SELECT * FROM actor WHERE role IN ('owner','assistant') AND event_id IS NULL AND division_id IS NULL
)`
const assignment = "l.direction='incoming' AND l.status<>'archived' AND a.role='owner'"
const archival = `l.status<>'archived' AND (a.role='owner' OR l.direction='outgoing' OR
  (l.status='assigned' AND a.id=l.assigned_to))`
const eligible = "m.role='assistant' AND m.event_id IS NULL AND m.division_id IS NULL AND m.subject<>a.subject"
type Param = string | number | null
type Letter = LettersPage['entries'][number]

export function postgresLetters(db:QueryClient & TransactionClient,identity:AccessIdentity,hash:string,mandate:string) {
  const actor=[hash,identity.subject,identity.email,mandate]
  const first=async <Row>(statement:string,args:Param[]=[],client:QueryClient=db)=>(
    await client.query<Row>(actorSql+statement,[...actor,...args])).rows[0]??null
  const visible=(id:string,tx:QueryClient)=>first(`
    SELECT 1 FROM office_actor a JOIN ayn_office.secretariat_letters l ON l.workspace_id=a.workspace_id
    WHERE l.id=$5`,[id],tx)
  const mutate=<T>(operation:(tx:QueryClient)=>Promise<T>)=>db.transaction(async tx=>{
    const authorized=await first('SELECT w.id FROM office_actor a JOIN ayn_office.workspaces w ON w.id=a.workspace_id FOR UPDATE OF w',[],tx)
    return authorized?operation(tx):'not_found' as const
  })

  return {
    async letters(after?:string):Promise<LettersPage|null> {
      const row=await first<{page:Letter[]}>(`, page AS (
        SELECT l.id,l.direction,l.reference,l.letter_date AS "letterDate",l.counterparty,l.subject,l.summary,l.status,
          l.version::double precision AS version,l.instruction,i.email AS "assigneeEmail",
          (${assignment}) AS "canAssign",(${archival}) AS "canArchive"
        FROM office_actor a JOIN ayn_office.secretariat_letters l ON l.workspace_id=a.workspace_id
        LEFT JOIN ayn_office.mandates m ON m.id=l.assigned_to LEFT JOIN ayn_office.identities i ON i.subject=m.subject
        WHERE $5::text IS NULL OR l.id COLLATE "C">$5 ORDER BY l.id COLLATE "C" LIMIT 21
      ) SELECT (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page
        FROM office_actor`,[after??null])
      return row?{entries:row.page.slice(0,20),next:row.page.length>20?row.page[19]!.id:null}:null
    },
    async assignees(after?:string) {
      const row=await first<{page:{id:string;email:string}[]}>(`, page AS (
        SELECT m.id,i.email FROM office_actor a JOIN ayn_office.active_mandates m ON m.workspace_id=a.workspace_id
        JOIN ayn_office.identities i ON i.subject=m.subject
        WHERE a.role='owner' AND ${eligible} AND ($5::text IS NULL OR m.id COLLATE "C">$5)
        ORDER BY m.id COLLATE "C" LIMIT 21
      ) SELECT (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY id COLLATE "C"),'[]') FROM page) AS page
        FROM office_actor WHERE role='owner'`,[after??null])
      return row?{entries:row.page.slice(0,20),next:row.page.length>20?row.page[19]!.id:null}:null
    },
    create(input:LetterCreate) {
      return mutate(async tx=>{
        const params=[input.id,input.direction,input.reference,input.letterDate,input.counterparty,input.subject,input.summary]
        const inserted=await first(`
          INSERT INTO ayn_office.secretariat_letters(workspace_id,id,direction,reference,letter_date,counterparty,subject,summary,created_by,updated_by)
          SELECT a.workspace_id,$5,$6,$7,$8,$9,$10,$11,a.id,a.id FROM office_actor a
          ON CONFLICT DO NOTHING RETURNING id`,params,tx)
        if (inserted) return 'created' as const
        const replay=await first(`
          SELECT 1 FROM office_actor a JOIN ayn_office.secretariat_letters l ON l.workspace_id=a.workspace_id
          WHERE l.id=$5 AND l.direction=$6 AND l.reference=$7 AND l.letter_date=$8 AND l.counterparty=$9
            AND l.subject=$10 AND l.summary=$11 AND l.created_by=a.id`,params,tx)
        return replay?'replayed' as const:await first('SELECT 1 FROM office_actor',[],tx)?'conflict' as const:'not_found' as const
      })
    },
    assign(id:string,input:LetterAssign) {
      return mutate(async tx=>{
        const updated=await first(`
          UPDATE ayn_office.secretariat_letters l SET status='assigned',assigned_to=$7,instruction=$8,
            version=l.version+1,updated_by=$4
          WHERE l.id=$5 AND l.version=$6 AND EXISTS(
            SELECT 1 FROM office_actor a JOIN ayn_office.active_mandates m ON m.workspace_id=a.workspace_id
            WHERE a.workspace_id=l.workspace_id AND ${assignment} AND m.id=$7 AND ${eligible}
          ) RETURNING id`,[id,input.version,input.assigneeId,input.instruction],tx)
        return updated?'updated' as const:await visible(id,tx)?'conflict' as const:'not_found' as const
      })
    },
    archive(id:string,version:number) {
      return mutate(async tx=>{
        const updated=await first(`
          UPDATE ayn_office.secretariat_letters l SET status='archived',version=l.version+1,updated_by=$4
          WHERE l.id=$5 AND l.version=$6 AND EXISTS(
            SELECT 1 FROM office_actor a WHERE a.workspace_id=l.workspace_id AND ${archival}
          ) RETURNING id`,[id,version],tx)
        return updated?'updated' as const:await visible(id,tx)?'conflict' as const:'not_found' as const
      })
    },
  }
}
