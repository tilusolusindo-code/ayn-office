import type {PoraReportDraft,PoraReportView} from '@ayn/contracts'
import type {QueryClient} from '../access/postgres-delegation'

type Snapshot=Omit<NonNullable<PoraReportView['finance']>,'capturedAt'>&{capturedAt:number}
type Report=PoraReportView&{eventName:string}
type Row={event_name:string;role:string;is_author:boolean|null;author_active:boolean;has_ended:boolean;report:Report['report'];snapshot:Snapshot|null}
type Param=string|number|null

const event=`WITH event AS (
  SELECT a.id AS actor_id,a.subject,a.role,e.workspace_id,e.id,e.name,
    e.ends_at_ms<=floor(extract(epoch FROM statement_timestamp())*1000)::bigint AS has_ended
  FROM ayn_office.staging_actor() a JOIN ayn_office.pora_events e ON e.workspace_id=a.workspace_id
  WHERE a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL
    AND e.id=$1 AND e.status='completed'
)`

export function postgresPoraReport(db:QueryClient) {
  const first=async <T>(query:string,params:Param[]) => (await db.query<T>(event+query,params)).rows[0]??null
  const failed=async (id:string)=>await first('SELECT 1 FROM event',[id])?'conflict' as const:'not_found' as const

  return {
    async get(id:string):Promise<Report|null> {
      const row=await first<Row>(`
        SELECT e.name AS event_name,e.role,e.has_ended,e.subject=author.subject AS is_author,
          EXISTS(SELECT 1 FROM ayn_office.active_mandates m WHERE m.id=r.author_mandate_id) AS author_active,
          CASE WHEN r.event_id IS NOT NULL THEN jsonb_build_object('status',r.status,'version',r.version,
            'results',r.results,'evaluation',r.evaluation,'followUp',r.follow_up) END AS report,
          CASE WHEN s.event_id IS NOT NULL THEN jsonb_build_object('capturedAt',COALESCE(r.finalized_at_ms,s.captured_at*1000),'approvedBudget',s.approved_budget::text,
            'acceptedIncome',s.accepted_income::text,'acceptedExpense',s.accepted_expense::text,'reconciledExpense',s.reconciled_expense::text) END AS snapshot
        FROM event e LEFT JOIN ayn_office.pora_event_reports r ON r.workspace_id=e.workspace_id AND r.event_id=e.id
        LEFT JOIN ayn_office.mandates author ON author.id=r.author_mandate_id
        LEFT JOIN ayn_office.pora_report_finance_snapshots s ON e.role='owner' AND r.status='final'
          AND s.workspace_id=r.workspace_id AND s.event_id=r.event_id AND s.report_version=r.version AND s.captured_at=r.updated_at
      `,[id])
      if (!row) return null
      return {eventName:row.event_name,report:row.report,
        finance:row.snapshot?{...row.snapshot,capturedAt:new Date(row.snapshot.capturedAt).toISOString()}:null,
        canEdit:row.role==='assistant'&&(!row.report||(row.report.status==='draft'&&(row.is_author===true||!row.author_active))),
        canApprove:row.has_ended&&row.role==='owner'&&row.report?.status==='draft'&&row.is_author===false}
    },

    async save(id:string,input:PoraReportDraft) {
      const changed=input.version===0?await first(`
        INSERT INTO ayn_office.pora_event_reports(workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
        SELECT e.workspace_id,e.id,$2,$3,$4,e.actor_id,e.actor_id,ayn_office.epoch_seconds() FROM event e WHERE e.role='assistant'
        ON CONFLICT(workspace_id,event_id) DO NOTHING RETURNING event_id`,[id,input.results,input.evaluation,input.followUp])
        :await first(`
        UPDATE ayn_office.pora_event_reports r SET results=$2,evaluation=$3,follow_up=$4,
          author_mandate_id=e.actor_id,updated_by=e.actor_id,updated_at=ayn_office.epoch_seconds(),version=r.version+1
        FROM event e JOIN ayn_office.mandates author ON true
        WHERE r.workspace_id=e.workspace_id AND r.event_id=e.id AND e.role='assistant' AND r.version=$5 AND r.status='draft'
          AND author.id=r.author_mandate_id AND (author.subject=e.subject OR NOT EXISTS(
            SELECT 1 FROM ayn_office.active_mandates m WHERE m.id=author.id))
        RETURNING r.event_id`,[id,input.results,input.evaluation,input.followUp,input.version])
      return changed?'saved' as const:await failed(id)
    },

    async approve(id:string,version:number) {
      const changed=await first(`
        UPDATE ayn_office.pora_event_reports r SET status='final',updated_by=e.actor_id,updated_at=ayn_office.epoch_seconds(),version=r.version+1
        FROM event e JOIN ayn_office.mandates author ON e.subject<>author.subject
        WHERE r.workspace_id=e.workspace_id AND r.event_id=e.id AND e.role='owner' AND r.version=$2 AND r.status='draft'
          AND author.id=r.author_mandate_id AND e.has_ended RETURNING r.event_id`,[id,version])
      return changed?'saved' as const:await failed(id)
    },

    async auditExport(id:string,version:number,includesFinance:boolean) {
      return first(`
        , approved AS MATERIALIZED (
          SELECT e.workspace_id,e.id,r.version,e.actor_id
          FROM event e JOIN ayn_office.pora_event_reports r ON r.workspace_id=e.workspace_id AND r.event_id=e.id
          WHERE r.status='final' AND r.version=$2 AND (NOT $3::boolean OR (e.role='owner' AND EXISTS(
            SELECT 1 FROM ayn_office.pora_report_finance_snapshots s
            WHERE s.workspace_id=e.workspace_id AND s.event_id=e.id AND s.report_version=r.version)))
        ), audit AS (
          INSERT INTO ayn_office.pora_report_exports(id,workspace_id,event_id,report_version,actor_mandate_id,includes_finance,created_at)
          SELECT $4,workspace_id,id,version,actor_id,$3::boolean,ayn_office.epoch_seconds() FROM approved
        )
        SELECT 1 FROM approved`,[id,version,String(includesFinance),crypto.randomUUID()])
    },
  }
}
