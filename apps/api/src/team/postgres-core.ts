import {teamChecklistMaxItems} from '@ayn/contracts'
import type {TeamChecklistChange,TeamChecklistCreate,TeamMembersPage,TeamTaskCreate,TeamTasksPage,TeamTasksQuery,TeamTaskTransition} from '@ayn/contracts'
import type {AccessIdentity} from '../access/identity'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import {postgresTeamPermissions} from './scope'

const pageSize=20
const utc=(seconds:number)=>new Date(seconds*1000).toISOString()
const now='ayn_office.epoch_seconds()'
type Param=string|number|null
type Member=Omit<TeamMembersPage['entries'][number],'expiresAt'>&{expires_at:number}
type Task=Omit<TeamTasksPage['entries'][number],'dueAt'>&{due_at:number;created_at:number}

const assignedByReviewer=`
  SELECT p.id FROM permitted p JOIN ayn_office.active_mandates a ON a.id=p.id
  WHERE p.can_review=1 AND p.id=$6
`
const visibleTask=`
  SELECT t.id FROM permitted p JOIN ayn_office.team_tasks t ON t.assignee_mandate_id=p.id WHERE t.id=$5
`

export function postgresTeamCore(db:QueryClient & TransactionClient,identity:AccessIdentity,hash:string,mandate:string) {
  const actor=[hash,identity.subject,identity.email,mandate]
  const first=async <Row>(statement:string,args:Param[],client:QueryClient=db)=>
    (await client.query<Row>(postgresTeamPermissions+statement,[...actor,...args])).rows[0]??null
  const lock=(task:string,tx:QueryClient)=>first(visibleTask+' FOR UPDATE OF t',[task],tx)
  const unavailable=(visible:unknown)=>visible?'conflict' as const:'not_found' as const

  async function tasks(cursor:TeamTasksQuery,exactId?:string):Promise<TeamTasksPage|null> {
    const result=await first<{page:Task[]}>(`
      , page AS (
        SELECT t.id,t.title,t.description,t.due_at,t.status,t.version,t.created_at,
          t.assignee_mandate_id AS "assigneeMandateId",i.email AS "assigneeEmail",t.assignment_generation AS "assignmentGeneration",
          (SELECT COALESCE(jsonb_agg(r.next_status ORDER BY r.position),'[]')
            FROM ayn_office.team_task_transitions r
            WHERE r.can_review=p.can_review AND r.previous_status=t.status AND active.id IS NOT NULL
              AND (r.next_status<>'submitted' OR NOT EXISTS (
                SELECT 1 FROM ayn_office.team_task_checklist WHERE task_id=t.id AND state='open'))) AS "allowedStatuses",
          (SELECT COALESCE(jsonb_agg(jsonb_build_object('id',c.id,'label',c.label,'completed',c.state='done')
              ORDER BY c.created_version,c.id COLLATE "C"),'[]')
            FROM ayn_office.team_task_checklist c WHERE c.task_id=t.id AND c.state<>'removed') AS checklist,
          (p.can_review=1 AND active.id IS NOT NULL AND t.status IN ('assigned','in_progress')) AS "canManageChecklist",
          (p.can_review=0 AND active.id IS NOT NULL AND t.status='in_progress') AS "canCheckItems",
          (p.can_review=1 AND t.status<>'completed') AS "canTransfer"
        FROM permitted p JOIN ayn_office.team_tasks t ON t.assignee_mandate_id=p.id
        JOIN ayn_office.mandates m ON m.id=p.id JOIN ayn_office.identities i ON i.subject=m.subject
        LEFT JOIN ayn_office.active_mandates active ON active.id=p.id
        WHERE ($5::numeric IS NULL OR (t.created_at,t.id COLLATE "C")<($5::numeric,$6::text))
          AND ($8::text IS NULL OR t.id=$8)
        ORDER BY t.created_at DESC,t.id COLLATE "C" DESC LIMIT $7
      )
      SELECT (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY created_at DESC,id COLLATE "C" DESC),'[]') FROM page) AS page FROM actor
    `,[cursor.beforeAt?Date.parse(cursor.beforeAt)/1000:null,cursor.beforeId??null,exactId?1:pageSize+1,exactId??null])
    if (!result) return null
    const entries=result.page.slice(0,pageSize).map(task=>({
      id:task.id,title:task.title,description:task.description,dueAt:utc(task.due_at),
      assigneeMandateId:task.assigneeMandateId,assigneeEmail:task.assigneeEmail,status:task.status,version:task.version,
      allowedStatuses:task.allowedStatuses,checklist:task.checklist,canManageChecklist:task.canManageChecklist,
      canCheckItems:task.canCheckItems,assignmentGeneration:task.assignmentGeneration,canTransfer:task.canTransfer,
    }))
    const last=result.page.length>pageSize?result.page[pageSize-1]:undefined
    return {entries,next:last?{at:utc(last.created_at),id:last.id}:null}
  }

  return {
    async members(after?:string):Promise<TeamMembersPage|null> {
      const result=await first<{page:Member[]}>(`
        , page AS (
          SELECT m.id AS "mandateId",i.email,m.role,e.name AS "eventName",d.name AS "divisionName",m.expires_at
          FROM permitted p JOIN ayn_office.active_mandates m ON m.id=p.id
          JOIN ayn_office.identities i ON i.subject=m.subject
          LEFT JOIN ayn_office.access_events e ON e.workspace_id=m.workspace_id AND e.id=m.event_id
          LEFT JOIN ayn_office.access_divisions d ON d.workspace_id=m.workspace_id AND d.event_id=m.event_id AND d.id=m.division_id
          WHERE p.can_review=1 AND ($5::text IS NULL OR m.id COLLATE "C">$5)
          ORDER BY m.id COLLATE "C" LIMIT $6
        )
        SELECT (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY "mandateId" COLLATE "C"),'[]') FROM page) AS page FROM actor
      `,[after??null,pageSize+1])
      if (!result) return null
      const entries=result.page.slice(0,pageSize).map(({expires_at,...entry})=>({...entry,expiresAt:utc(expires_at)}))
      return {entries,next:result.page.length>pageSize?entries.at(-1)!.mandateId:null}
    },

    tasks,
    async task(id:string) {
      return (await tasks({},id))?.entries[0]??null
    },

    async create(input:TeamTaskCreate) {
      const due=Math.floor(Date.parse(input.dueAt)/1000)
      const params=[input.id,input.assigneeMandateId,input.title,input.description,due]
      const inserted=await first(`
        INSERT INTO ayn_office.team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,
          title,description,due_at,created_at)
        SELECT $5,m.id,$4,$4,$7,$8,$9,${now} FROM ayn_office.active_mandates m
        WHERE m.id=(${assignedByReviewer}) AND $9>${now} AND $9<=m.expires_at
        ON CONFLICT(id) DO NOTHING RETURNING id`,params)
      if (inserted) return 'created' as const
      const replay=await first(`
        SELECT 1 FROM ayn_office.team_tasks t WHERE t.id=$5 AND t.assignee_mandate_id=(${assignedByReviewer})
          AND t.created_by_mandate_id=$4 AND t.title=$7 AND t.description=$8 AND t.due_at=$9`,params)
      if (replay) return 'replayed' as const
      return unavailable(await first(assignedByReviewer.replace('$6','$5'),[input.assigneeMandateId]))
    },

    async transition(taskId:string,input:TeamTaskTransition) {
      return db.transaction(async tx=>{
        if (!await lock(taskId,tx)) return 'not_found' as const
        const updated=await first(`
          UPDATE ayn_office.team_tasks t SET status=$7,version=t.version+1,updated_by_mandate_id=$4
          WHERE t.id=$5 AND t.version=$6 AND ($7<>'submitted' OR NOT EXISTS (
            SELECT 1 FROM ayn_office.team_task_checklist WHERE task_id=t.id AND state='open'))
          AND EXISTS (SELECT 1 FROM permitted p JOIN ayn_office.active_mandates m ON m.id=p.id
            JOIN ayn_office.team_task_transitions r ON r.can_review=p.can_review
            WHERE p.id=t.assignee_mandate_id AND r.previous_status=t.status AND r.next_status=$7)
          RETURNING id`,[taskId,input.version,input.status],tx)
        return updated?'updated' as const:unavailable(await first(visibleTask,[taskId],tx))
      })
    },

    async addChecklistItem(taskId:string,input:TeamChecklistCreate) {
      return db.transaction(async tx=>{
        if (!await lock(taskId,tx)) return 'not_found' as const
        const inserted=await first(`
          INSERT INTO ayn_office.team_task_checklist(task_id,id,label,created_version,actor_mandate_id)
          SELECT t.id,$6,$7,t.version+1,$4 FROM permitted p JOIN ayn_office.active_mandates m ON m.id=p.id
          JOIN ayn_office.team_tasks t ON t.assignee_mandate_id=p.id
          WHERE t.id=$5 AND p.can_review=1 AND t.version=$8 AND t.status IN ('assigned','in_progress')
            AND (SELECT count(*) FROM ayn_office.team_task_checklist WHERE task_id=t.id AND state<>'removed')<$9
          ON CONFLICT(task_id,id) DO NOTHING RETURNING id`,[taskId,input.id,input.label,input.version,teamChecklistMaxItems],tx)
        return inserted?'created' as const:unavailable(await first(visibleTask,[taskId],tx))
      })
    },

    async changeChecklistItem(taskId:string,itemId:string,input:TeamChecklistChange) {
      const state=input.action==='complete'?'done':input.action==='reopen'?'open':'removed'
      return db.transaction(async tx=>{
        if (!await lock(taskId,tx)) return 'not_found' as const
        const updated=await first(`
          UPDATE ayn_office.team_task_checklist SET state=$8,actor_mandate_id=$4
          WHERE task_id=$5 AND id=$6 AND state<>'removed' AND state<>$8 AND EXISTS (
            SELECT 1 FROM permitted p JOIN ayn_office.active_mandates m ON m.id=p.id
            JOIN ayn_office.team_tasks t ON t.assignee_mandate_id=p.id
            WHERE t.id=$5 AND t.version=$7 AND (
              ($8='removed' AND p.can_review=1 AND t.status IN ('assigned','in_progress'))
              OR ($8 IN ('open','done') AND p.can_review=0 AND t.status='in_progress')
            )
          ) RETURNING id`,[taskId,itemId,input.version,state],tx)
        return updated?'updated' as const:unavailable(await first(visibleTask,[taskId],tx))
      })
    },
  }
}
