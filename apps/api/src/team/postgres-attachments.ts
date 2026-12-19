import {teamAttachmentMaxFiles} from '@ayn/contracts'
import type {TeamAttachmentCreate,TeamAttachmentsPage} from '@ayn/contracts'
import type {QueryClient,TransactionClient} from '../access/postgres-delegation'
import type {AttachmentBucket} from '../env'
import {attachmentDigest} from '../private-file'
import type {attachmentRepository} from './attachment-repository'

const scope = `
  WITH actor AS (
    SELECT a.* FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
    JOIN ayn_office.active_mandates a ON a.subject=i.subject
    WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND a.id=$4
      AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
  ), permitted AS (
    SELECT id FROM actor
    UNION ALL
    SELECT child.id FROM actor a JOIN ayn_office.mandates child ON child.parent_id=a.id
    JOIN ayn_office.access_delegation_rules rule ON rule.parent_role=a.role AND rule.child_role=child.role
    WHERE child.workspace_id=a.workspace_id AND (a.event_id IS NULL OR a.event_id=child.event_id)
      AND (a.division_id IS NULL OR a.division_id=child.division_id)
  ), visible_task AS (
    SELECT t.id,t.assignment_generation,(active.id IS NOT NULL AND t.status<>'completed') AS can_upload
    FROM permitted p JOIN ayn_office.team_tasks t ON t.assignee_mandate_id=p.id
    LEFT JOIN ayn_office.active_mandates active ON active.id=p.id
    WHERE t.id=$5
  )`
type Row = Omit<TeamAttachmentsPage['entries'][number],'createdAt'> & {created_at:number}
type Permission = {can_upload:boolean;assignment_generation:number;has_room:boolean}
type DownloadRow = {object_key:string;name:string;size:number;digest:string}
type Param = string|number|null

/** PostgreSQL metadata and audit share a transaction. Object bytes remain in the private bucket. */
export function postgresAttachments(
  db:QueryClient & TransactionClient,
  actor:readonly [string,string,string,string],
  bucket?:AttachmentBucket,
):ReturnType<typeof attachmentRepository> {
  const first=async <Row>(sql:string,args:Param[],client:QueryClient=db)=>
    (await client.query<Row>(scope+sql,[...actor,...args])).rows[0]??null
  const access=(id:string)=>first<Permission>(`
    SELECT t.can_upload,t.assignment_generation,
      (SELECT count(*) FROM ayn_office.team_task_attachments WHERE task_id=t.id)<${teamAttachmentMaxFiles} AS has_room
    FROM visible_task t`,[id])
  const lockTask=(id:string,client:QueryClient)=>first(`
    SELECT t.id FROM visible_task v JOIN ayn_office.team_tasks t ON t.id=v.id FOR UPDATE OF t`,[id],client)

  return {
    async attachments(taskId) {
      const row=await first<Permission & {entries:Row[]}>(`
        , page AS (
          SELECT a.id,a.name,a.content_type AS "contentType",a.size,a.assignment_generation AS "assignmentGeneration",
            i.email AS "authorEmail",a.created_at
          FROM visible_task t JOIN ayn_office.team_task_attachments a ON a.task_id=t.id
          JOIN ayn_office.mandates m ON m.id=a.author_mandate_id JOIN ayn_office.identities i ON i.subject=m.subject
          ORDER BY a.created_at,a.id COLLATE "C" LIMIT ${teamAttachmentMaxFiles}
        )
        SELECT t.can_upload,t.assignment_generation,
          (SELECT count(*) FROM page)<${teamAttachmentMaxFiles} AS has_room,
          (SELECT COALESCE(jsonb_agg(to_jsonb(page) ORDER BY created_at,id COLLATE "C"),'[]') FROM page) AS entries
        FROM visible_task t`,[taskId])
      if (!row) return null
      return {
        canUpload:Boolean(bucket&&row.can_upload&&row.has_room),assignmentGeneration:row.assignment_generation,
        entries:row.entries.map(({created_at,...entry})=>({...entry,createdAt:new Date(created_at*1000).toISOString()})),
      }
    },

    async addAttachment(taskId,input:TeamAttachmentCreate,bytes) {
      const allowed=await access(taskId)
      if (!allowed) return 'not_found'
      if (allowed.assignment_generation!==input.assignmentGeneration) return 'conflict'
      if (!bucket) return 'unavailable'
      const hash=await attachmentDigest(bytes)
      const args=[taskId,input.id,input.assignmentGeneration,input.name,input.contentType,bytes.byteLength,hash]
      const replay=()=>first(`
        SELECT 1 FROM visible_task t JOIN ayn_office.team_task_attachments a ON a.task_id=t.id
        WHERE a.id=$6 AND a.author_mandate_id=$4 AND t.assignment_generation=$7 AND a.assignment_generation=$7
          AND a.name=$8 AND a.content_type=$9 AND a.size=$10 AND a.digest=$11`,args)
      if (await replay()) return 'replayed'
      if (!allowed.can_upload||!allowed.has_room) return 'conflict'

      const key=crypto.randomUUID()
      let uncertain=false
      try {
        await bucket.put(key,bytes)
        uncertain=true
        const inserted=await db.transaction(async tx=>{
          // Reevaluate access and quota after competing inserts or assignment changes have committed.
          if (!await lockTask(taskId,tx)) return null
          return first(`
            INSERT INTO ayn_office.team_task_attachments(id,task_id,author_mandate_id,assignment_generation,
              name,content_type,size,digest,object_key,created_at)
            SELECT $6,t.id,$4,$7,$8,$9,$10,$11,$12,ayn_office.epoch_seconds() FROM visible_task t
            WHERE t.can_upload AND t.assignment_generation=$7 AND
              (SELECT count(*) FROM ayn_office.team_task_attachments WHERE task_id=t.id)<${teamAttachmentMaxFiles}
            ON CONFLICT(id) DO NOTHING RETURNING id`,[...args,key],tx)
        })
        uncertain=false
        if (inserted) return 'created'
        await bucket.delete(key)
        if (await replay()) return 'replayed'
        return await access(taskId)?'conflict':'not_found'
      } catch {
        try {
          const committed=uncertain&&(await db.query(
            'SELECT 1 FROM ayn_office.team_task_attachments WHERE object_key=$1',[key])).rows.length
          if (!committed) await bucket.delete(key)
        } catch { /* Preserve bytes when the commit outcome cannot be verified. */ }
        return 'unavailable'
      }
    },

    async downloadAttachment(taskId,attachmentId,generation) {
      const allowed=await access(taskId)
      if (!allowed) return {status:'not_found'}
      if (allowed.assignment_generation!==generation) return {status:'conflict'}
      if (!bucket) return {status:'unavailable'}
      const args=[taskId,attachmentId,generation]
      const row=await first<DownloadRow>(`
        SELECT a.object_key,a.name,a.size,a.digest
        FROM visible_task t JOIN ayn_office.team_task_attachments a ON a.task_id=t.id
        WHERE a.id=$6 AND t.assignment_generation=$7`,args)
      if (!row) return {status:'not_found'}

      try {
        const object=await bucket.get(row.object_key)
        if (!object||object.size!==row.size) return {status:'unavailable'}
        const bytes=await object.arrayBuffer()
        if (bytes.byteLength!==row.size||await attachmentDigest(bytes)!==row.digest) return {status:'unavailable'}
        const audit=await db.transaction(async tx=>{
          if (!await lockTask(taskId,tx)) return null
          return first(`
            INSERT INTO ayn_office.team_task_attachment_audit(attachment_id,task_id,actor_mandate_id,
              assignment_generation,action,occurred_at)
            SELECT a.id,t.id,$4,$7,'downloaded',ayn_office.epoch_seconds()
            FROM visible_task t JOIN ayn_office.team_task_attachments a ON a.task_id=t.id
            WHERE a.id=$6 AND t.assignment_generation=$7 AND a.object_key=$8 RETURNING id`,[...args,row.object_key],tx)
        })
        if (!audit) return {status:await access(taskId)?'conflict':'not_found'}
        return {status:'ok',name:row.name,bytes}
      } catch { return {status:'unavailable'} }
    },
  }
}
