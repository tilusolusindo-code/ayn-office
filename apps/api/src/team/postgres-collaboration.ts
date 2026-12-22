import type {TeamCommentCreate,TeamCommentsPage,TeamCommentsQuery,TeamTransferInput,TeamTransferOptions} from '@ayn/contracts'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {postgresTeamPermissions} from './scope'

const pageSize=20
const utc=(seconds:number)=>new Date(seconds*1000).toISOString()
const now='ayn_office.epoch_seconds()'
type Param=string|number|null
type Comment=Omit<TeamCommentsPage['entries'][number],'createdAt'>&{created_at:number}
type Candidate=Omit<TeamTransferOptions['entries'][number],'expiresAt'>&{expires_at:number}
const taskScope=`
  , visible_task AS (
    SELECT t.id,t.version,t.assignment_generation,t.status,t.assignee_mandate_id,t.due_at,p.can_review,
      (a.id IS NOT NULL AND t.status<>'completed') AS can_comment
    FROM permitted p JOIN ayn_office.team_tasks t ON t.assignee_mandate_id=p.id
    LEFT JOIN ayn_office.active_mandates a ON a.id=p.id WHERE t.id=$5
  )`
const transferScope=`
  , transfer_task AS (
    SELECT t.*,old.subject AS old_subject,old.workspace_id,old.event_id,old.division_id,old.role
    FROM visible_task t JOIN ayn_office.mandates old ON old.id=t.assignee_mandate_id WHERE t.can_review=1
  ), candidates AS (
    SELECT m.* FROM transfer_task t JOIN permitted p ON p.can_review=1 JOIN ayn_office.active_mandates m ON m.id=p.id
    WHERE t.status<>'completed' AND m.id<>t.assignee_mandate_id AND m.subject<>t.old_subject AND m.workspace_id=t.workspace_id
      AND m.event_id IS NOT DISTINCT FROM t.event_id AND m.division_id IS NOT DISTINCT FROM t.division_id AND m.role=t.role
  )`

export function postgresTeamCollaboration(db:QueryClient & TransactionClient,identity:AccessIdentity,hash:string,mandate:string) {
  const actor=[hash,identity.subject,identity.email,mandate]
  const first=async <Row>(statement:string,args:Param[],client:QueryClient=db)=>
    (await client.query<Row>(postgresTeamPermissions+taskScope+statement,[...actor,...args])).rows[0]??null
  const lock=(task:string,tx:QueryClient)=>first(`
    SELECT t.id FROM visible_task v JOIN ayn_office.team_tasks t ON t.id=v.id FOR UPDATE OF t`,[task],tx)
  return {
    async comments(task:string,cursor:TeamCommentsQuery):Promise<TeamCommentsPage|null> {
      const result=await first<{assignment_generation:number;can_comment:boolean;page:Comment[]}>(`
        , page AS (
          SELECT c.id,c.body,c.author_mandate_id AS "authorMandateId",m.role AS "authorRole",i.email AS "authorEmail",
            c.created_at,c.assignment_generation AS "assignmentGeneration"
          FROM visible_task t JOIN ayn_office.team_task_comments c ON c.task_id=t.id
          JOIN ayn_office.mandates m ON m.id=c.author_mandate_id JOIN ayn_office.identities i ON i.subject=m.subject
          WHERE $6::numeric IS NULL OR (c.created_at,c.id COLLATE "C")<($6::numeric,$7::text)
          ORDER BY c.created_at DESC,c.id COLLATE "C" DESC LIMIT $8
        )
        SELECT t.assignment_generation,t.can_comment,
          (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY created_at DESC,id COLLATE "C" DESC),'[]') FROM page) AS page
        FROM visible_task t`,[task,cursor.beforeAt?Date.parse(cursor.beforeAt)/1000:null,cursor.beforeId??null,pageSize+1])
      if (!result) return null
      const entries=result.page.slice(0,pageSize).map(({created_at,...comment})=>({...comment,createdAt:utc(created_at)}))
      const last=result.page.length>pageSize?entries.at(-1):undefined
      return {assignmentGeneration:result.assignment_generation,canComment:result.can_comment,entries,
        next:last?{at:last.createdAt,id:last.id}:null}
    },

    async addComment(task:string,input:TeamCommentCreate) {
      return db.transaction(async tx=>{
        if (!await lock(task,tx)) return 'not_found' as const
        const args=[task,input.id,input.body,input.assignmentGeneration]
        if (await first(`
          INSERT INTO ayn_office.team_task_comments(id,task_id,author_mandate_id,body,created_at,assignment_generation)
          SELECT $6,t.id,$4,$7,${now},t.assignment_generation FROM visible_task t
          WHERE t.can_comment AND t.assignment_generation=$8 ON CONFLICT(id) DO NOTHING RETURNING id`,args,tx)) return 'created' as const
        if (await first(`
          SELECT 1 FROM visible_task t JOIN ayn_office.team_task_comments c ON c.task_id=t.id
          WHERE c.id=$6 AND c.author_mandate_id=$4 AND c.body=$7 AND c.assignment_generation=$8 AND t.assignment_generation=$8`,args,tx))
          return 'replayed' as const
        return await first('SELECT 1 FROM visible_task',[task],tx)?'conflict' as const:'not_found' as const
      })
    },

    async transferOptions(task:string,after?:string):Promise<TeamTransferOptions|null> {
      const result=await first<{version:number;page:Candidate[]}>(transferScope+`
        , page AS (
          SELECT m.id AS "mandateId",i.email,m.role,m.expires_at,e.name AS "eventName",d.name AS "divisionName"
          FROM candidates m JOIN ayn_office.identities i ON i.subject=m.subject
          LEFT JOIN ayn_office.access_events e ON e.workspace_id=m.workspace_id AND e.id=m.event_id
          LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=m.workspace_id AND d.event_id=m.event_id AND d.id=m.division_id
          WHERE $6::text IS NULL OR m.id COLLATE "C">$6 ORDER BY m.id COLLATE "C" LIMIT $7
        )
        SELECT t.version,(SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY "mandateId" COLLATE "C"),'[]') FROM page) AS page
        FROM transfer_task t WHERE t.status<>'completed'`,[task,after??null,pageSize+1])
      if (!result) return null
      const entries=result.page.slice(0,pageSize).map(({expires_at,...entry})=>({...entry,expiresAt:utc(expires_at)}))
      return {version:result.version,entries,next:result.page.length>pageSize?entries.at(-1)!.mandateId:null}
    },

    async transfer(task:string,input:TeamTransferInput) {
      return db.transaction(async tx=>{
        if (!await lock(task,tx)) return 'not_found' as const
        const due=Math.floor(Date.parse(input.dueAt)/1000)
        const inserted=await first(transferScope+`
          INSERT INTO ayn_office.team_task_transfers(task_id,version,assignment_generation,actor_mandate_id,
            previous_assignee_id,new_assignee_id,previous_status,previous_due_at,new_due_at,reason,occurred_at)
          SELECT t.id,t.version+1,t.assignment_generation+1,$4,t.assignee_mandate_id,m.id,t.status,t.due_at,$8,$9,${now}
          FROM transfer_task t JOIN candidates m ON m.id=$6 WHERE t.version=$7 AND $8>${now} AND $8<=m.expires_at
          ON CONFLICT(task_id,version) DO NOTHING RETURNING version`,
        [task,input.newAssigneeMandateId,input.version,due,input.reason],tx)
        if (inserted) return 'updated' as const
        return await first(transferScope+' SELECT 1 FROM transfer_task',[task],tx)?'conflict' as const:'not_found' as const
      })
    },
  }
}
