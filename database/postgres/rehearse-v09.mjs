import console from 'node:console'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { URL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { PGlite } from '@electric-sql/pglite'
import { checkPrivateAssetParity } from './check-private-asset-parity.mjs'
import { verifyIndependentSyntheticRestore } from './synthetic-restore-evidence.mjs'
import { inspectSyntheticInventory } from './history-inventory.mjs'
import { chronologicalHistory } from './history-timeline.mjs'
import { planTeamReplay } from './history-team.mjs'
import { planApprovalReplay } from './history-approvals.mjs'
import { planBudgetReplay } from './history-budget.mjs'

const d1Migrations=new URL('../migrations/',import.meta.url)
const pgMigrations=new URL('./',import.meta.url)
const rollback=new Error('synthetic rollback checkpoint')
const time=Math.floor(Date.now()/1000)
const fixtureToken='b'.repeat(64)
const fixtureHash=createHash('sha256').update(fixtureToken).digest('hex')
const objects={
  '9d000000-0000-4000-8000-000000000001':'Synthetic task file',
  'finance/9d000000-0000-4000-8000-000000000002':'%PDF-1.4 synthetic proof',
  'archive/9d000000-0000-4000-8000-000000000003':'Synthetic draft attachment',
  'archive/9d000000-0000-4000-8000-000000000004':'Synthetic LPJ draft attachment',
  'finance/9d000000-0000-4000-8000-000000000005':'%PDF-1.4 synthetic late proof',
}
const [teamKey,financeKey,archiveKey,reportKey,lateProofKey]=Object.keys(objects)
const sha=(key)=>createHash('sha256').update(objects[key]).digest('hex')
const size=(key)=>objects[key].length

// Explicit allowlist: no existing workspace, login state, provider credentials or queues ever opened.
const orderedTables=['workspaces','identities','mandates','agenda_entries','agenda_audit','team_tasks','team_task_audit','team_task_notifications',
  'team_task_comments','team_task_comment_audit','team_task_comment_notifications','team_task_transfers','team_task_attachments','team_task_attachment_audit',
  'approval_requests','approval_audit','approval_notifications',
  'pora_programs','pora_events','pora_program_audit','pora_event_audit','access_events',
  'pora_division_audit','access_divisions','pora_event_access_closures','invitations','access_audit','access_notifications',
  'finance_budget_lines','finance_budget_audit','finance_budget_exports',
  'finance_entries','finance_proofs','finance_entry_audit',
  'pora_event_reports','pora_event_report_audit','pora_report_finance_snapshots','finance_proof_reads','finance_export_audit','pora_report_exports',
  'secretariat_document_versions','secretariat_document_exports','archive_attachments','archive_attachment_reads','cms_draft_revisions','cms_snapshot_exports',
  'commerce_demo_gifts','commerce_demo_orders']
const projections={
  team:`SELECT m.workspace_id AS "workspaceId",a.task_id AS "parentId",a.id AS "recordId",a.object_key AS key,a.size,a.digest AS sha256
    FROM team_task_attachments a JOIN team_tasks t ON t.id=a.task_id JOIN mandates m ON m.id=t.assignee_mandate_id`,
  finance:`SELECT workspace_id AS "workspaceId",entry_id AS "parentId",entry_id AS "recordId",storage_key AS key,byte_count AS size,digest AS sha256
    FROM finance_proofs`,
  archive:`SELECT workspace_id AS "workspaceId",target_id AS "parentId",id AS "recordId",storage_key AS key,byte_count AS size,
    digest AS sha256,kind,CAST(version AS INTEGER) AS version FROM archive_attachments`,
}
const seed=(db)=>{
  db.exec(`INSERT INTO workspaces(id,name) VALUES ('synthetic-v09','Synthetic V0.9');
    INSERT INTO identities VALUES ('synthetic-owner','owner@example.invalid',${time}),('synthetic-pa','pa@example.invalid',${time}),
      ('synthetic-relief','relief@example.invalid',${time});
    INSERT INTO mandates(id,subject,workspace_id,role,parent_id,starts_at,expires_at) VALUES
      ('fixture-owner','synthetic-owner','synthetic-v09','owner',NULL,${time-120},${time+3600}),
      ('fixture-pa','synthetic-pa','synthetic-v09','assistant','fixture-owner',${time-120},${time+1200}),
      ('fixture-relief','synthetic-relief','synthetic-v09','assistant','fixture-owner',${time-120},${time+1200});
    INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','synthetic-owner',${time-60},${time+1000});
    INSERT INTO push_demo_devices VALUES ('old-fixture-device','synthetic-owner','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',${time-60});
    INSERT INTO agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,
      status,version,created_at,updated_at,updated_by) VALUES ('synthetic-v09','agenda-fixture','synthetic-owner','office','Synthetic agenda','','',
      ${(time+300)*1000},${(time+500)*1000},'scheduled',1,${time},${time},'synthetic-owner');
    INSERT INTO team_tasks(id,assignee_mandate_id,created_by_mandate_id,updated_by_mandate_id,title,description,due_at,created_at)
      VALUES ('task-fixture','fixture-pa','fixture-owner','fixture-owner','Synthetic task','',${time+600},${time});`)
  db.prepare(`INSERT INTO team_task_attachments(id,task_id,author_mandate_id,assignment_generation,name,content_type,size,digest,object_key,created_at)
    VALUES('attachment-fixture','task-fixture','fixture-pa',1,'team.txt','text/plain',?,?,?,?)`).run(size(teamKey),sha(teamKey),teamKey,time+1)
  db.exec(`INSERT INTO team_task_attachment_audit(attachment_id,task_id,actor_mandate_id,assignment_generation,action,occurred_at)
      VALUES ('attachment-fixture','task-fixture','fixture-owner',1,'downloaded',${time+2});
    INSERT INTO team_task_comments(id,task_id,author_mandate_id,body,created_at,assignment_generation)
      VALUES ('task-comment-fixture','task-fixture','fixture-pa','Synthetic comment',${time+10},1);
    UPDATE team_task_notifications SET read_at=${time+20}
      WHERE task_id='task-fixture' AND kind='task_assigned';
    UPDATE team_task_comment_notifications SET read_at=${time+30}
      WHERE comment_id='task-comment-fixture';
    INSERT INTO team_task_transfers(task_id,version,assignment_generation,actor_mandate_id,previous_assignee_id,
      new_assignee_id,previous_status,previous_due_at,new_due_at,reason,occurred_at)
      VALUES ('task-fixture',2,2,'fixture-owner','fixture-pa','fixture-relief','assigned',
        ${time+600},${time+900},'Synthetic handoff',${time+40});
    INSERT INTO team_task_comments(id,task_id,author_mandate_id,body,created_at,assignment_generation)
      VALUES ('task-comment-relief','task-fixture','fixture-owner','Synthetic note for relief',${time+50},2);
    UPDATE team_task_notifications SET read_at=${time+55}
      WHERE task_id='task-fixture' AND assignment_generation=2 AND kind='task_reassigned';
    INSERT INTO team_task_transfers(task_id,version,assignment_generation,actor_mandate_id,previous_assignee_id,
      new_assignee_id,previous_status,previous_due_at,new_due_at,reason,occurred_at)
      VALUES ('task-fixture',3,3,'fixture-owner','fixture-relief','fixture-pa','assigned',
        ${time+900},${time+1100},'Synthetic return',${time+60});
    INSERT INTO team_task_comments(id,task_id,author_mandate_id,body,created_at,assignment_generation)
      VALUES ('task-comment-return','task-fixture','fixture-pa','Synthetic return note',${time+70},3);
    INSERT INTO approval_requests(id,requester_mandate_id,reviewer_mandate_id,title,description,updated_by_mandate_id,
      created_at,updated_at) VALUES
      ('approval-confirm','fixture-pa','fixture-owner','Synthetic internal request','Approve a fictitious office request',
        'fixture-pa',${time-15},${time-15}),
      ('approval-refuse','fixture-relief','fixture-owner','Synthetic decision','Decline a fictitious office request',
        'fixture-relief',${time-14},${time-14}),
      ('approval-withdraw','fixture-pa','fixture-owner','Synthetic withdrawal','Withdraw a fictitious office request',
        'fixture-pa',${time-13},${time-13});
    UPDATE approval_requests SET status='approved',updated_by_mandate_id='fixture-owner',version=2,updated_at=${time-12}
      WHERE id='approval-confirm';
    UPDATE approval_requests SET status='rejected',updated_by_mandate_id='fixture-owner',version=2,updated_at=${time-11},
      decision_note='Synthetic decision note' WHERE id='approval-refuse';
    UPDATE approval_requests SET status='withdrawn',updated_by_mandate_id='fixture-pa',version=2,updated_at=${time-10}
      WHERE id='approval-withdraw';
    UPDATE approval_notifications SET read_at=${time-9}
      WHERE (request_id='approval-confirm' AND version=2) OR (request_id='approval-withdraw' AND version=1);
    INSERT INTO pora_programs(workspace_id,id,name,description,created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('synthetic-v09','program-fixture','Synthetic program','','fixture-owner','fixture-owner',${time-50},${time-50});
    INSERT INTO pora_events(workspace_id,id,program_id,name,description,venue,starts_at_ms,ends_at_ms,status,
      created_by_mandate_id,updated_by_mandate_id,created_at,updated_at)
      VALUES ('synthetic-v09','event-fixture','program-fixture','Synthetic event','','',${(time-120)*1000},${(time-90)*1000},
         'completed','fixture-owner','fixture-owner',${time-50},${time-50}),
      ('synthetic-v09','event-second','program-fixture','Synthetic second event','','',${(time-100)*1000},${(time-80)*1000},
        'completed','fixture-owner','fixture-owner',${time-50},${time-50}),
      ('synthetic-v09','event-closure','program-fixture','Synthetic closure event','','',${(time-100)*1000},${(time+500)*1000},
        'planned','fixture-owner','fixture-owner',${time-50},${time-50}),
      ('synthetic-v09','event-open','program-fixture','Synthetic unaffected event','','',${(time-100)*1000},${(time+500)*1000},
        'planned','fixture-owner','fixture-owner',${time-50},${time-50});
    INSERT INTO pora_division_audit(workspace_id,event_id,division_id,version,actor_mandate_id,previous_name,name,occurred_at)
      VALUES ('synthetic-v09','event-closure','division-closure',1,'fixture-pa',NULL,'Initial synthetic division',${time-44}),
        ('synthetic-v09','event-closure','division-closure',2,'fixture-pa','Initial synthetic division','Renamed synthetic division',${time-43});
    INSERT INTO mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at)
      VALUES ('fixture-closure-lead','synthetic-relief','synthetic-v09','event-closure',NULL,'event_lead','fixture-pa',${time-42},${time+600}),
        ('fixture-closure-division','synthetic-owner','synthetic-v09','event-closure','division-closure','division_lead','fixture-closure-lead',
          ${time-41},${time+500}),
        ('fixture-open-lead','synthetic-relief','synthetic-v09','event-open',NULL,'event_lead','fixture-pa',${time-42},${time+600});
    INSERT INTO invitations(id,token_hash,email,workspace_id,event_id,division_id,role,parent_id,issued_at,expires_at,membership_expires_at)
      VALUES ('invitation-closure','${'c'.repeat(64)}','fixture-closure@example.invalid','synthetic-v09','event-closure','division-closure',
        'division_lead','fixture-closure-lead',${time-40},${time+90},${time+400});
    UPDATE pora_events SET status='completed',version=2,updated_by_mandate_id='fixture-owner',updated_at=${time-39}
      WHERE workspace_id='synthetic-v09' AND id='event-closure';
    UPDATE access_notifications SET read_at=${time-38} WHERE mandate_id='fixture-closure-lead' AND kind='revoked';
    INSERT INTO finance_budget_lines(workspace_id,id,event_id,program_id,label,quantity,unit_price_idr,submitted_by,updated_by,updated_at)
      VALUES ('synthetic-v09','budget-first','event-fixture',NULL,'Synthetic event budget',2,5000,'fixture-pa','fixture-pa',${time-41}),
             ('synthetic-v09','budget-late','event-fixture',NULL,'Synthetic late budget',1,7000,'fixture-pa','fixture-pa',${time-41}),
             ('synthetic-v09','budget-refused','event-second',NULL,'Synthetic rejected budget',1,9000,'fixture-pa','fixture-pa',${time-41}),
             ('synthetic-v09','budget-program',NULL,'program-fixture','Synthetic program budget',1,33000,'fixture-pa','fixture-pa',${time-41});
    INSERT INTO finance_entries(workspace_id,id,event_id,direction,amount_idr,occurred_on,memo,submitted_by,updated_by,updated_at,kind)
      VALUES ('synthetic-v09','expense-fixture','event-fixture','expense',19300,'2026-01-02','Synthetic expense', 'fixture-pa','fixture-pa',${time-40},'reimbursement'),
      ('synthetic-v09','expense-late','event-fixture','expense',6100,'2026-01-02','Synthetic late expense','fixture-pa','fixture-pa',${time-40},'reimbursement'),
      ('synthetic-v09','expense-second','event-second','expense',4900,'2026-01-02','Synthetic second expense','fixture-pa','fixture-pa',${time-40},'reimbursement');
    INSERT INTO pora_event_reports(workspace_id,event_id,results,evaluation,follow_up,author_mandate_id,updated_by,updated_at)
      VALUES ('synthetic-v09','event-fixture','Synthetic report outcomes','Synthetic review','Synthetic follow-up',
        'fixture-pa','fixture-pa',${time-40}),
      ('synthetic-v09','event-second','Synthetic second report','Synthetic review','Synthetic follow-up','fixture-pa','fixture-pa',${time-40});
    INSERT INTO secretariat_document_versions(workspace_id,id,version,kind,category,confidentiality,title,content,status,actor_mandate_id,created_at)
      VALUES ('synthetic-v09','document-fixture',1,'document','minutes','office','Synthetic notes','Synthetic text','draft','fixture-pa',${time-35}),
      ('synthetic-v09','document-fixture',2,'document','minutes','office','Synthetic notes','Synthetic text','final','fixture-owner',${time-1});
    INSERT INTO cms_draft_revisions VALUES
      ('synthetic-v09','cms-fixture',1,'synthetic','Synthetic editorial','Synthetic text','draft',NULL,'fixture-pa',${time-20}),
      ('synthetic-v09','cms-fixture',2,'synthetic','Synthetic editorial','Synthetic text','in_review',NULL,'fixture-pa',${time-19}),
      ('synthetic-v09','cms-fixture',3,'synthetic','Synthetic editorial','Synthetic text','changes_requested','Synthetic edit request','fixture-owner',${time-18}),
      ('synthetic-v09','cms-fixture',4,'synthetic','Synthetic editorial revised','Synthetic text revised','draft',NULL,'fixture-pa',${time-17}),
      ('synthetic-v09','cms-fixture',5,'synthetic','Synthetic editorial revised','Synthetic text revised','in_review',NULL,'fixture-pa',${time-16}),
      ('synthetic-v09','cms-fixture',6,'synthetic','Synthetic editorial revised','Synthetic text revised','approved',NULL,'fixture-owner',${time-15});
    INSERT INTO cms_snapshot_exports VALUES ('synthetic-v09','cms-export','cms-fixture',6,'fixture-owner',${time-14});
    INSERT INTO commerce_demo_gifts VALUES ('synthetic-v09','credit-fixture',50,'fixture-owner',${time});
    INSERT INTO commerce_demo_orders VALUES ('synthetic-v09','order-fixture','credit-fixture',
      '[{"sku":"workshop","quantity":1,"unitCredits":40}]',40,'fixture-pa',${time});`)
  db.prepare(`INSERT INTO finance_proofs(workspace_id,entry_id,uploader_mandate_id,name,content_type,byte_count,digest,storage_key,uploaded_at)
    VALUES('synthetic-v09','expense-fixture','fixture-pa','finance.pdf','application/pdf',?,?,?,?)`).run(size(financeKey),sha(financeKey),financeKey,time-35)
  db.prepare(`INSERT INTO finance_proofs(workspace_id,entry_id,uploader_mandate_id,name,content_type,byte_count,digest,storage_key,uploaded_at)
    VALUES('synthetic-v09','expense-late','fixture-pa','late.pdf','application/pdf',?,?,?,?)`).run(size(lateProofKey),sha(lateProofKey),lateProofKey,time-8)
  db.prepare(`INSERT INTO archive_attachments(workspace_id,target_id,kind,id,document_id,version,uploader_mandate_id,
    name,content_type,byte_count,digest,storage_key,uploaded_at)
    VALUES('synthetic-v09','document-fixture','document','archive-fixture','document-fixture',1,'fixture-pa','archive.txt','text/plain',?,?,?,?)`)
    .run(size(archiveKey),sha(archiveKey),archiveKey,time)
  db.prepare(`INSERT INTO archive_attachments(workspace_id,target_id,kind,id,event_id,version,uploader_mandate_id,
    name,content_type,byte_count,digest,storage_key,uploaded_at)
    VALUES('synthetic-v09','event-fixture','report','report-archive-fixture','event-fixture',1,'fixture-pa','report.txt','text/plain',?,?,?,?)`)
    .run(size(reportKey),sha(reportKey),reportKey,time-35)
  db.exec(`UPDATE finance_entries SET status='approved',version=2,updated_by='fixture-owner',updated_at=${time-30}
    WHERE workspace_id='synthetic-v09' AND id='expense-fixture';
    UPDATE finance_entries SET status='reconciled',paid_on='2026-01-03',note='Synthetic match',version=3,
      updated_by='fixture-owner',updated_at=${time-20} WHERE workspace_id='synthetic-v09' AND id='expense-fixture';
    UPDATE finance_budget_lines SET status='approved',version=2,updated_by='fixture-owner',updated_at=${time-19},
      note='Synthetic budget approval' WHERE workspace_id='synthetic-v09' AND id='budget-first';
    UPDATE finance_budget_lines SET status='approved',version=2,updated_by='fixture-owner',updated_at=${time-18}
      WHERE workspace_id='synthetic-v09' AND id='budget-program';
    UPDATE finance_budget_lines SET status='rejected',version=2,updated_by='fixture-owner',updated_at=${time-17},
      note='Synthetic budget refusal' WHERE workspace_id='synthetic-v09' AND id='budget-refused';
    UPDATE pora_event_reports SET status='final',version=2,updated_by='fixture-owner',updated_at=${time-10}
      WHERE workspace_id='synthetic-v09' AND event_id='event-fixture';
    UPDATE finance_budget_lines SET status='approved',version=2,updated_by='fixture-owner',updated_at=${time-9}
      WHERE workspace_id='synthetic-v09' AND id='budget-late';
    UPDATE finance_entries SET status='approved',version=2,updated_by='fixture-owner',updated_at=${time-9}
      WHERE workspace_id='synthetic-v09' AND id='expense-late';
    UPDATE finance_entries SET status='approved',version=2,updated_by='fixture-owner',updated_at=${time-7}
      WHERE workspace_id='synthetic-v09' AND id='expense-second';
    UPDATE finance_entries SET status='reconciled',paid_on='2026-01-03',note='Synthetic late match',version=3,
      updated_by='fixture-owner',updated_at=${time-6} WHERE workspace_id='synthetic-v09' AND id='expense-late';
    UPDATE finance_entries SET status='reconciled',paid_on='2026-01-03',note='Synthetic second match',version=3,
      updated_by='fixture-owner',updated_at=${time-5} WHERE workspace_id='synthetic-v09' AND id='expense-second';
    UPDATE pora_event_reports SET status='final',version=2,updated_by='fixture-owner',updated_at=${time-2}
      WHERE workspace_id='synthetic-v09' AND event_id='event-second';
    INSERT INTO finance_budget_exports(id,workspace_id,event_id,program_id,division_id,actor_mandate_id,row_count,occurred_at)
      VALUES ('budget-export-event','synthetic-v09','event-fixture',NULL,NULL,'fixture-owner',2,${time}),
             ('budget-export-program','synthetic-v09',NULL,'program-fixture',NULL,'fixture-owner',1,${time});
    INSERT INTO finance_export_audit(id,workspace_id,event_id,actor_mandate_id,start_date,end_date,row_count,occurred_at,book_kind)
      VALUES ('cash-export-fixture','synthetic-v09','event-fixture','fixture-owner','2026-01-01','2026-01-04',2,${time},'organization');
    INSERT INTO pora_report_exports VALUES ('report-export-fixture','synthetic-v09','event-fixture',2,'fixture-owner',1,${time});
    INSERT INTO secretariat_document_exports VALUES ('document-export-fixture','synthetic-v09','document-fixture',2,'fixture-owner',${time});
    INSERT INTO finance_proof_reads VALUES ('finance-read-fixture','synthetic-v09','expense-fixture','fixture-owner',${time});
    INSERT INTO archive_attachment_reads VALUES
      ('report-read-fixture','synthetic-v09','report','event-fixture','report-archive-fixture','fixture-owner',${time});`)
  // Agenda audit has no old event payload: capture the known synthetic creation
  // snapshot before changing anything, not by reversing the final database row.
  const originalAgenda=db.prepare("SELECT status,version,title,location,notes,starts_at,ends_at FROM agenda_entries WHERE id='agenda-fixture'").get()
  db.exec(`UPDATE agenda_entries SET starts_at=${(time+600)*1000},ends_at=${(time+800)*1000},
    version=2,updated_at=${time+1},updated_by='synthetic-pa' WHERE id='agenda-fixture'`)
  const rescheduledAgenda=db.prepare("SELECT status,version,title,location,notes,starts_at,ends_at FROM agenda_entries WHERE id='agenda-fixture'").get()
  db.exec(`UPDATE agenda_entries SET status='cancelled',version=3,updated_at=${time+2},updated_by='synthetic-owner' WHERE id='agenda-fixture'`)
  return new Map([['agenda-fixture',[originalAgenda,rescheduledAgenda]]])
}
const quote=(value)=>'"'+value.replaceAll('"','""')+'"'
const canonical=(rows)=>rows.map(row=>JSON.stringify(Object.values(row))).sort()
const cells=(names,table)=>names.map(name=>name==='includes_finance'
  ?`CASE WHEN ${quote(name)} THEN 'true' ELSE 'false' END AS ${quote(name)}`:name==='items_json'
  ?`CAST(${quote(name)} AS TEXT) AS ${quote(name)}`:`CAST(${table}.${quote(name)} AS TEXT) AS ${quote(name)}`).join(',')
const canonicalJson=(rows,names)=>canonical(rows.map(row=>{
  if (names.includes('items_json')) {
    const items=JSON.parse(row.items_json).map(({sku,quantity,unitCredits})=>({sku,quantity,unitCredits}))
    return {...row,items_json:JSON.stringify(items)}
  }
  return row
}))
const root=await mkdtemp(join(tmpdir(),'ayn-v09-rehearsal-'))
const source=new DatabaseSync(':memory:')
const target=new PGlite()

try {
  source.exec('PRAGMA foreign_keys=ON')
  for (const name of (await readdir(d1Migrations)).filter(n=>n.endsWith('.sql')).sort()) {
    source.exec(await readFile(new URL(name,d1Migrations),'utf8'))
  }
  const agendaEvidence=seed(source)
  assert.equal(source.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  assert.deepEqual(source.prepare('PRAGMA foreign_key_check').all(),[])
  for (const name of (await readdir(pgMigrations)).filter(n=>/^\d{4}_.+\.sql$/.test(n)&&!n.startsWith('0002_')).sort()) {
    await target.exec(await readFile(new URL(name,pgMigrations),'utf8'))
  }
  // Audit physical row IDs are backend-local sequence values, not domain IDs.
  const projectedColumns=new Map([['access_audit',['id']],['team_task_attachment_audit',['id']],['access_notifications',['audit_id']]])
  const snapshot=Object.fromEntries(orderedTables.map(name=>{
    const columns=source.prepare('PRAGMA table_info('+quote(name)+')').all().map(c=>c.name)
      .filter(column=>!projectedColumns.get(name)?.includes(column))
    return [name,{columns,rows:source.prepare('SELECT '+cells(columns,name)+' FROM '+quote(name)).all()}]
  }))
  // Reconstruct the tested finance/report histories from their audited versions without
  // disabling triggers or granting runtime permissions. Other histories need their own import plan.
  const derived=new Set(['pora_program_audit','pora_event_audit','access_events','finance_entry_audit',
    'pora_event_report_audit','pora_report_finance_snapshots','team_task_audit','team_task_comment_audit','approval_audit','finance_budget_audit',
    'access_divisions','pora_event_access_closures','access_audit','invitations','access_notifications','agenda_audit','cms_draft_revisions','cms_snapshot_exports',
    'team_task_attachments','team_task_attachment_audit'])
  const chronologically=(table,parent,id,workspace)=>snapshot[table].rows
    .filter(row=>row.workspace_id===workspace&&row[parent]===id).sort((a,b)=>Number(a.version)-Number(b.version))
  const mandateById=new Map(snapshot.mandates.rows.map(row=>[row.id,row]))
  const budgetKey=row=>JSON.stringify([row.workspace_id,row.id])
  const budgetPlans=new Map(snapshot.finance_budget_lines.rows.map(row=>[budgetKey(row),planBudgetReplay(row,
    chronologically('finance_budget_audit','line_id',row.id,row.workspace_id),mandateById)]))
  assert.equal(snapshot.finance_budget_audit.rows.length,[...budgetPlans.values()].reduce((n,p)=>n+1+Number(!!p.decision),0))
  const history=chronologicalHistory([
    ...snapshot.finance_budget_lines.rows.flatMap(final=>{
      const item=budgetPlans.get(budgetKey(final)).decision
      return item?[{kind:'budget-transition',at:item.occurred_at,workspace:final.workspace_id,eventId:final.event_id,item,final}]:[]
    }),
    ...snapshot.finance_entries.rows.flatMap(final=>
      chronologically('finance_entry_audit','entry_id',final.id,final.workspace_id).slice(1).map(item=>({
        kind:'finance-transition',at:item.occurred_at,workspace:final.workspace_id,eventId:final.event_id,entryId:final.id,item,final,
      }))),
    ...snapshot.finance_proofs.rows.map(item=>{
      const final=snapshot.finance_entries.rows.find(row=>row.workspace_id===item.workspace_id&&row.id===item.entry_id)
      assert.ok(final,'Proof has a historical ledger record')
      return {kind:'finance-proof',at:item.uploaded_at,workspace:final.workspace_id,eventId:final.event_id,entryId:final.id,item}
    }),
    ...snapshot.pora_event_reports.rows.flatMap(final=>
      chronologically('pora_event_report_audit','event_id',final.event_id,final.workspace_id).slice(1).map(item=>({
        kind:item.status==='final'?'report-final':'report-edit',at:item.occurred_at,workspace:final.workspace_id,
        eventId:final.event_id,item,
      }))),
  ])
  async function replayHistory(tx) {
    const { columns, rows }=snapshot.finance_proofs
    const placeholders=columns.map((_,i)=>'$'+(i+1))
    const proofInsert=`INSERT INTO finance_proofs (${columns.map(quote).join(',')}) VALUES (${placeholders.join(',')})`
    // Temporary synthetic target-only login for the original fixture uploader.
    await tx.query("INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES($1,'synthetic-pa',epoch_seconds()-1,epoch_seconds()+120)",[fixtureHash])
    await tx.query("SELECT set_config('ayn.subject','synthetic-pa',true),set_config('ayn.session_token',$1,true),set_config('ayn.mandate','fixture-pa',true)",[fixtureToken])
    for(const step of history) {
      const {item,final}=step
      if(step.kind==='finance-proof') {
        assert.equal((await tx.query(proofInsert,columns.map(key=>item[key]))).affectedRows,1)
      } else if(step.kind==='budget-transition') {
        const result=await tx.query("UPDATE finance_budget_lines SET status=$1,note=$2,version=$3,updated_by=$4,updated_at=$5 WHERE workspace_id=$6 AND id=$7 AND status='pending'",
          [item.status,item.note,item.version,item.actor_mandate_id,item.occurred_at,final.workspace_id,final.id])
        assert.equal(result.affectedRows,1,'Budget must transition once from pending')
      } else if(step.kind==='finance-transition') {
        await tx.query(`UPDATE finance_entries SET status=$1,note=$2,version=$3,updated_by=$4,updated_at=$5,paid_on=$6
          WHERE workspace_id=$7 AND id=$8`,
        [item.status,item.note,item.version,item.actor_mandate_id,item.occurred_at,
          item.status==='reconciled'?final.paid_on:null,final.workspace_id,final.id])
      } else {
        await tx.query(`UPDATE pora_event_reports SET results=$1,evaluation=$2,follow_up=$3,status=$4,version=$5,updated_by=$6,updated_at=$7
          WHERE workspace_id=$8 AND event_id=$9`,
          [item.results,item.evaluation,item.follow_up,item.status,item.version,item.actor_mandate_id,item.occurred_at,step.workspace,step.eventId])
      }
    }
    // Runtime upload guard must still reject another proof after reconciliation.
    for (const row of rows) assert.equal((await tx.query(proofInsert,columns.map(key=>row[key]))).affectedRows,0)
    await tx.query("SELECT set_config('ayn.subject','',true),set_config('ayn.session_token','',true),set_config('ayn.mandate','',true)")
    await tx.query('DELETE FROM sessions WHERE id_hash=$1',[fixtureHash])
  }
  // Only this assigned-to-assigned synthetic path is modeled. The transfer logs
  // give the original assignee/due date and the generation in which comments
  // must trigger; inserting only final snapshots would lose older notifications.
  const approvalPlans=new Map(snapshot.approval_requests.rows.map(row=>[row.id,planApprovalReplay(row,
    snapshot.approval_audit.rows.filter(audit=>audit.request_id===row.id),mandateById)]))
  assert.equal(snapshot.approval_audit.rows.length,[...approvalPlans.values()].reduce((n,p)=>n+1+Number(!!p.decision),0))
  async function replayApprovalDecisions(tx) {
    for (const [id,{decision}] of approvalPlans) {
      if (!decision) continue
      const result=await tx.query("UPDATE approval_requests SET status=$1,decision_note=$2,updated_by_mandate_id=$3,version=$4,updated_at=$5 WHERE id=$6 AND status='pending'",
        [decision.status,decision.note,decision.actor_mandate_id,decision.version,decision.occurred_at,id])
      assert.equal(result.affectedRows,1,'approval must transition once from pending')
    }
  }
  const teamPlans=new Map(snapshot.team_tasks.rows.map(task=>[task.id,planTeamReplay(task,
    snapshot.team_task_transfers.rows.filter(row=>row.task_id===task.id),
    snapshot.team_task_comments.rows.filter(row=>row.task_id===task.id),mandateById)]))
  async function replayTeam(tx) {
    const counts=new Map()
    for (const [taskId,{steps,initialAssignee}] of teamPlans) {
      const task=snapshot.team_tasks.rows.find(row=>row.id===taskId)
      let assignee=initialAssignee
      let lower=BigInt(task.created_at)
      const transferSteps=steps.filter(([name])=>name==='team_task_transfers').map(([,row])=>row)
      for (let generation=1;generation<=transferSteps.length+1;generation++) {
        const transfer=transferSteps[generation-1]
        const upper=transfer?BigInt(transfer.occurred_at):null
        const actorAllowed=id=>id===assignee||id===mandateById.get(assignee)?.parent_id
        const bounded=at=>BigInt(at)>lower&&(upper===null||BigInt(at)<upper)
        for (const attachment of snapshot.team_task_attachments.rows.filter(row=>
          row.task_id===taskId&&Number(row.assignment_generation)===generation)) {
          assert.ok(actorAllowed(attachment.author_mandate_id)&&bounded(attachment.created_at),'Invalid historical upload scope')
          for (const audit of snapshot.team_task_attachment_audit.rows.filter(row=>row.attachment_id===attachment.id)) {
            assert.equal(audit.task_id,taskId)
            assert.equal(Number(audit.assignment_generation),generation)
            assert.ok(actorAllowed(audit.actor_mandate_id)&&bounded(audit.occurred_at),'Invalid historical attachment audit scope')
            if (audit.action==='uploaded') {
              assert.equal(audit.actor_mandate_id,attachment.author_mandate_id)
              assert.equal(audit.occurred_at,attachment.created_at)
            } else {
              assert.equal(audit.action,'downloaded')
              assert.ok(BigInt(audit.occurred_at)>=BigInt(attachment.created_at),'Download predates upload')
            }
          }
        }
        if (transfer) {
          assignee=transfer.new_assignee_id
          lower=BigInt(transfer.occurred_at)
        }
      }
      const timeline=[
        ...steps.map(([name,row])=>[name,row,row.occurred_at??row.created_at]),
        ...snapshot.team_task_attachments.rows.filter(row=>row.task_id===taskId)
          .map(row=>['team_task_attachments',row,row.created_at]),
        ...snapshot.team_task_attachment_audit.rows.filter(row=>row.task_id===taskId&&row.action==='downloaded')
          .map(row=>['team_task_attachment_audit',row,row.occurred_at]),
      ].sort((a,b)=>BigInt(a[2])<BigInt(b[2])?-1:BigInt(a[2])>BigInt(b[2])?1:0)
      for (const [name,row] of timeline) {
        const {columns}=snapshot[name]
        const result=await tx.query('INSERT INTO '+quote(name)+' ('+columns.map(quote).join(',')+') VALUES ('+
          columns.map((_,i)=>'$'+(i+1)).join(',')+')',columns.map(key=>row[key]))
        assert.equal(result.affectedRows,1)
        counts.set(name,(counts.get(name)??0)+1)
      }
    }
    for (const name of ['team_task_comments','team_task_transfers','team_task_attachments']) {
      assert.equal(counts.get(name)??0,snapshot[name].rows.length)
    }
  }
  // Preserve source notification IDs and read markers only after the target trigger
  // independently produced the same recipient, generation, event and timestamp.
  async function restoreNotificationIdentity(tx,name,columns,rows) {
    const metadata=columns.filter(column=>!['id','read_at'].includes(column))
    const where=metadata.map((column,i)=>quote(column)+'=$'+(i+3)).join(' AND ')
    assert.ok(metadata.length&&rows.length)
    for(const row of rows) {
      const result=await tx.query(`UPDATE ${quote(name)} SET id=$1,read_at=$2 WHERE ${where}`,
        [row.id,row.read_at,...metadata.map(column=>row[column])])
      assert.equal(result.affectedRows,1,'Historical notification cannot be matched uniquely: '+name)
    }
  }
  async function writeScopeRow(tx,name,row) {
    const {columns}=snapshot[name]
    const placeholders=columns.map((_,i)=>'$'+(i+1))
    const result=await tx.query('INSERT INTO '+quote(name)+' ('+columns.map(quote).join(',')+') VALUES ('+
      placeholders.join(',')+')',columns.map(key=>row[key]))
    assert.equal(result.affectedRows,1)
  }
  async function replayAgenda(tx) {
    const {rows}=snapshot.agenda_entries
    let used=0
    for (const row of rows) {
      const audits=chronologically('agenda_audit','agenda_id',row.id,row.workspace_id)
      const payloads=[...(agendaEvidence.get(row.id)??[]),row]
      assert.equal(audits.length,payloads.length,'Agenda history needs authoritative payloads for earlier versions')
      for (const [i,audit] of audits.entries()) {
        const payload=Object.fromEntries(Object.entries(payloads[i]).map(([key,value])=>[key,String(value)]))
        assert.equal(audit.version,payload.version)
        assert.equal(Number(audit.version),i+1)
        if (i===0) {
          assert.equal(audit.action,'created')
          assert.equal(audit.occurred_at,row.created_at)
          await writeScopeRow(tx,'agenda_entries',{...row,...payload,updated_at:audit.occurred_at,updated_by:audit.actor_subject})
        } else {
          const result=await tx.query(`UPDATE agenda_entries SET title=$1, location=$2,notes=$3,starts_at=$4,ends_at=$5,
            status=$6,version=$7,updated_by=$8,updated_at=$9 WHERE workspace_id=$10 AND id=$11 AND version=$12`,
          [payload.title,payload.location,payload.notes,payload.starts_at,payload.ends_at,payload.status,payload.version,
            audit.actor_subject,audit.occurred_at,row.workspace_id,row.id,i])
          assert.equal(result.affectedRows,1)
        }
        used++
      }
    }
    assert.equal(used,snapshot.agenda_audit.rows.length)
  }
  async function replayCms(tx) {
    // Explicit fixture sessions permit the real CMS trigger to verify each actor.
    // Import ownership here is local-only and is not runtime RLS evidence.
    const users=[['fixture-pa','synthetic-pa',fixtureToken],['fixture-owner','synthetic-owner','d'.repeat(64)]]
    for (const [,subject,token] of users) {
      await tx.query("INSERT INTO sessions(id_hash,subject,started_at,expires_at) VALUES($1,$2,epoch_seconds()-1,epoch_seconds()+120)",
        [createHash('sha256').update(token).digest('hex'),subject])
    }
    const revisions=[...snapshot.cms_draft_revisions.rows].sort((a,b)=>Number(a.version)-Number(b.version))
    for (const revision of revisions) {
      const actor=users.find(([mandate])=>mandate===revision.actor_mandate_id)
      assert.ok(actor,'Unrecognized CMS actor')
      const [mandate,subject,token]=actor
      await tx.query("SELECT set_config('ayn.subject',$1,true),set_config('ayn.session_token',$2,true),set_config('ayn.mandate',$3,true)",
        [subject,token,mandate])
      await writeScopeRow(tx,'cms_draft_revisions',revision)
    }
    for (const exported of snapshot.cms_snapshot_exports.rows) {
      const approved=revisions.find(row=>row.workspace_id===exported.workspace_id&&row.id===exported.draft_id&&row.version===exported.version)
      assert.ok(approved&&approved.status==='approved'&&BigInt(exported.occurred_at)>=BigInt(approved.created_at))
      assert.equal(exported.actor_mandate_id,'fixture-owner')
      await writeScopeRow(tx,'cms_snapshot_exports',exported)
    }
    await tx.query("SELECT set_config('ayn.subject','',true),set_config('ayn.session_token','',true),set_config('ayn.mandate','',true)")
    for (const [,,token] of users) await tx.query('DELETE FROM sessions WHERE id_hash=$1',[createHash('sha256').update(token).digest('hex')])
  }
  async function replayPoraScope(tx) {
    // A new scope is produced by the same database trigger as the live app.
    const key=row=>JSON.stringify([row.workspace_id,row.event_id,row.division_id])
    const divisions=new Map()
    const ordered=[...snapshot.pora_division_audit.rows].sort((a,b)=>Number(a.version)-Number(b.version))
    for (const row of ordered) {
      const prev=divisions.get(key(row))
      assert.equal(Number(row.version),Number(prev?.version??0)+1,'Division history has a version gap')
      assert.equal(row.previous_name,prev?.name??null,'Division rename previous name mismatch')
      if (prev) assert.ok(BigInt(row.occurred_at)>=BigInt(prev.occurred_at))
      await writeScopeRow(tx,'pora_division_audit',row)
      divisions.set(key(row),row)
    }
    // Parents first, with event revocations withheld until closure can recreate them.
    const pending=snapshot.mandates.rows.filter(row=>row.event_id)
    const ids=new Set(snapshot.mandates.rows.filter(row=>!row.event_id).map(row=>row.id))
    let count=0
    while (count<pending.length) {
      const ready=pending.filter(row=>!ids.has(row.id)&&ids.has(row.parent_id))
      assert.ok(ready.length,'Scoped mandate parent chain cannot be resolved')
      for (const row of ready) {
        await writeScopeRow(tx,'mandates',{...row,revoked_at:null})
        ids.add(row.id)
        count++
      }
    }
    for (const row of snapshot.invitations.rows) {
      assert.ok(row.event_id&&row.revoked_at&&!row.accepted_at,'Rehearsal does not copy usable invitation tokens')
      await writeScopeRow(tx,'invitations',{...row,revoked_at:null})
    }
    for (const row of snapshot.pora_event_access_closures.rows) {
      const audited=chronologically('pora_event_audit','event_id',row.event_id,row.workspace_id)
      assert.equal(audited.length,2,'Rehearsal models exactly one finalization per closure')
      const [from,to]=audited
      assert.ok(['planned','active'].includes(from.status)&&['completed','cancelled'].includes(to.status))
      assert.equal(to.version,'2')
      assert.equal(to.previous_status,from.status)
      assert.equal(to.actor_mandate_id,row.actor_mandate_id)
      assert.equal(to.occurred_at,row.closed_at)
      const result=await tx.query("UPDATE pora_events SET status=$1,version=$2,updated_by_mandate_id=$3,updated_at=$4 WHERE workspace_id=$5 AND id=$6 AND status=$7",
        [to.status,to.version,to.actor_mandate_id,to.occurred_at,row.workspace_id,row.event_id,from.status])
      assert.equal(result.affectedRows,1)
    }
    const active=(await tx.query("SELECT id FROM active_mandates WHERE event_id IS NOT NULL ORDER BY id")).rows.map(row=>row.id)
    assert.deepEqual(active,['fixture-open-lead'])
    const stageAudit="SELECT action,actor_subject,target_id FROM access_audit WHERE action IN ('mandate.revoked','invitation.revoked') ORDER BY target_id"
    assert.deepEqual((await tx.query(stageAudit)).rows,[
      {action:'mandate.revoked',actor_subject:'synthetic-owner',target_id:'fixture-closure-division'},
      {action:'mandate.revoked',actor_subject:'synthetic-owner',target_id:'fixture-closure-lead'},
      {action:'invitation.revoked',actor_subject:'synthetic-owner',target_id:'invitation-closure'},
    ])
  }
  const iamAuditLinks=source.prepare(`SELECT n.id,CAST(n.read_at AS TEXT) AS read_at,
    n.kind,n.recipient_subject,n.mandate_id,CAST(n.created_at AS TEXT) AS created_at,
    a.action,a.actor_subject,a.target_id,CAST(a.occurred_at AS TEXT) AS occurred_at,
    CAST(a.previous_expires_at AS TEXT) AS previous_expires_at,CAST(a.new_expires_at AS TEXT) AS new_expires_at,
    a.previous_mandate_id
    FROM access_notifications n JOIN access_audit a ON a.id=n.audit_id ORDER BY n.id`).all()
  async function restoreAccessNotificationLinks(tx) {
    for (const row of iamAuditLinks) {
      // Do not reuse a SQLite audit sequence number as a PostgreSQL foreign key.
      // Restore the public notice ID/read marker only if the trigger-generated
      // row points to exactly the same semantic audit parent.
      const result=await tx.query(`UPDATE access_notifications n SET id=$1,read_at=$2 FROM access_audit a
        WHERE n.audit_id=a.id AND n.kind=$3 AND n.recipient_subject=$4 AND n.mandate_id=$5 AND n.created_at=$6
          AND a.action=$7 AND a.actor_subject IS NOT DISTINCT FROM $8 AND a.target_id IS NOT DISTINCT FROM $9
          AND a.occurred_at=$10 AND a.previous_expires_at IS NOT DISTINCT FROM $11
          AND a.new_expires_at IS NOT DISTINCT FROM $12 AND a.previous_mandate_id IS NOT DISTINCT FROM $13`,Object.values(row))
      assert.equal(result.affectedRows,1,'IAM notification has no unique regenerated audit parent')
    }
    assert.equal(iamAuditLinks.length,2)
    assert.equal(iamAuditLinks.filter(row=>row.read_at!==null).length,1)
    // A failed rehearsal advances PostgreSQL sequences; in the second trial this
    // forces non-equal raw IDs and protects against accidental positional remapping.
    return (await tx.query('SELECT COUNT(*)::int AS linked FROM access_notifications n JOIN access_audit a ON a.id=n.audit_id')).rows[0].linked
  }
  const sourceDir=join(root,'source')
  const sourceJson=join(root,'source.json')
  await mkdir(sourceDir)
  for (const [key,bytes] of Object.entries(objects)) {
    const path=join(sourceDir,key)
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path,bytes)
  }
  await writeFile(sourceJson,JSON.stringify(Object.fromEntries(Object.entries(projections).map(([kind,sql])=>[kind,source.prepare(sql).all()]))))

  async function attempt(dest,fail) {
    await mkdir(dest)
    try {
      return await target.transaction(async tx=>{
        await tx.exec('SET LOCAL search_path=ayn_office,pg_catalog')
        for (const [name,{columns,rows}] of Object.entries(snapshot)) {
          if (name==='agenda_entries') {
            await replayAgenda(tx)
            continue
          }
          if (name==='cms_draft_revisions') await replayCms(tx)
          if (derived.has(name)||['finance_proofs','team_task_comments','team_task_transfers','pora_division_audit'].includes(name)) continue
          if (name==='finance_budget_lines') {
            await replayPoraScope(tx)
            assert.equal(await restoreAccessNotificationLinks(tx),iamAuditLinks.length)
          }
          if (name==='team_task_notifications') await replayTeam(tx)
          if (name==='finance_proof_reads') await replayHistory(tx)
          if (name==='approval_notifications') await replayApprovalDecisions(tx)
          if (['team_task_notifications','team_task_comment_notifications','approval_notifications'].includes(name)) {
            await restoreNotificationIdentity(tx,name,columns,rows)
            continue
          }
          const names=name==='commerce_demo_gifts'?[...columns,'remaining']:columns
          const placeholders=names.map((column,i)=>'$'+(i+1)+(column==='items_json'?'::text::jsonb':''))
          const command=`INSERT INTO ${quote(name)} (${names.map(quote).join(',')}) VALUES (${placeholders.join(',')})`
          for (const row of rows) {
            let values=row
            if (name==='mandates'&&row.event_id) continue
            if (name==='pora_events'&&snapshot.pora_event_access_closures.rows.some(item=>
              item.workspace_id===row.workspace_id&&item.event_id===row.id)) {
              const [initial]=chronologically('pora_event_audit','event_id',row.id,row.workspace_id)
              assert.equal(initial.version,'1')
              values={...row,status:initial.status,version:initial.version,
                updated_by_mandate_id:initial.actor_mandate_id,updated_at:initial.occurred_at}
            }
            if (name==='approval_requests') values=approvalPlans.get(row.id).initial
            if (name==='team_tasks') {
              const {initialAssignee,initialDue}=teamPlans.get(row.id)
              values={...row,assignee_mandate_id:initialAssignee,due_at:initialDue,
                version:'1',assignment_generation:'1',updated_by_mandate_id:row.created_by_mandate_id}
            }
            if (name==='finance_budget_lines') values=budgetPlans.get(budgetKey(row)).initial
            if (name==='finance_entries') {
              const [initial]=chronologically('finance_entry_audit','entry_id',row.id,row.workspace_id)
              assert.equal(initial?.version,'1')
              values={...row,status:initial.status,note:initial.note,version:initial.version,
                updated_by:initial.actor_mandate_id,updated_at:initial.occurred_at,paid_on:null}
            }
            if (name==='pora_event_reports') {
              const [initial]=chronologically('pora_event_report_audit','event_id',row.event_id,row.workspace_id)
              assert.equal(initial?.version,'1')
              assert.equal(initial?.actor_mandate_id,row.author_mandate_id,'Fixture has one original LPJ author')
              values={...row,status:initial.status,version:initial.version,results:initial.results,
                evaluation:initial.evaluation,follow_up:initial.follow_up,updated_by:initial.actor_mandate_id,updated_at:initial.occurred_at}
            }
            const args=columns.map(column=>values[column])
            await tx.query(command,name==='commerce_demo_gifts'?[...args,row.credits]:args)
          }
        }
        for (const [name,{columns,rows}] of Object.entries(snapshot)) {
          assert.deepEqual(canonicalJson((await tx.query(`SELECT ${cells(columns,name)} FROM ${quote(name)}`)).rows,columns),
            canonicalJson(rows,columns),name)
        }
        // Raw rows from all generations are retained, but an inbox must not
        // expose older assignment periods even after the assignee returns.
        for (const view of ['visible_team_task_notifications','visible_team_comment_notifications']) {
          const visible=(await tx.query('SELECT id FROM '+quote(view)+' ORDER BY id')).rows.map(row=>row.id)
          const sourceVisible=source.prepare('SELECT id FROM '+quote(view)+' ORDER BY id').all().map(row=>row.id)
          assert.equal(visible.length,1)
          assert.deepEqual(visible,sourceVisible)
        }
        const approvalInbox='SELECT id,recipient_subject,kind,read_at IS NOT NULL AS was_read FROM visible_approval_notifications ORDER BY id'
        const sourceApprovalInbox=source.prepare(approvalInbox).all().map(row=>({
          id:row.id,recipient_subject:row.recipient_subject,kind:row.kind,was_read:Boolean(row.was_read),
        }))
        assert.equal(sourceApprovalInbox.length,6)
        assert.equal(sourceApprovalInbox.filter(row=>row.was_read).length,2)
        assert.deepEqual((await tx.query(approvalInbox)).rows,sourceApprovalInbox)
        const finalized=(await tx.query(`SELECT event_id,report_version::int,approved_budget::int,accepted_expense::int,reconciled_expense::int
          FROM pora_report_finance_snapshots ORDER BY event_id`)).rows
        assert.deepEqual(finalized,[{event_id:'event-fixture',report_version:2,approved_budget:10000,accepted_expense:19300,reconciled_expense:19300},
          {event_id:'event-second',report_version:2,approved_budget:0,accepted_expense:4900,reconciled_expense:4900}])
        const finalEventBudget=(await tx.query("SELECT SUM(quantity*unit_price_idr)::int AS total FROM finance_budget_lines WHERE workspace_id='synthetic-v09' AND event_id='event-fixture' AND status='approved'")).rows[0].total
        assert.equal(finalEventBudget,17000,'Late approval is retained without rewriting the LPJ')
        assert.equal((await tx.query('SELECT remaining FROM commerce_demo_gifts')).rows[0].remaining,10)
        const manifests={}
        for (const [kind,sql] of Object.entries(projections)) manifests[kind]=(await tx.query(sql)).rows
        const targetJson=join(root,'target.json')
        await writeFile(targetJson,JSON.stringify(manifests))
        for (const key of Object.keys(objects)) {
          const path=join(dest,key)
          await mkdir(dirname(path),{recursive:true})
          await copyFile(join(sourceDir,key),path)
        }
        const parity=await checkPrivateAssetParity(sourceJson,sourceDir,targetJson,dest)
        assert.equal(parity.status,'match')
        if (fail) throw rollback
        return parity
      })
    } catch(error) {
      try { await rm(dest,{recursive:true,force:true}) } finally { await rm(join(root,'target.json'),{force:true}) }
      throw error
    }
  }

  const failedDir=join(root,'rollback-target')
  await assert.rejects(attempt(failedDir,true),error=>error===rollback)
  await assert.rejects(readdir(failedDir),{code:'ENOENT'})
  for (const name of orderedTables) {
    const after=(await target.query('SELECT COUNT(*)::int AS count FROM ayn_office.'+quote(name))).rows[0]
    assert.equal(after.count,0,name)
  }
  const parity=await attempt(join(root,'commit-target'),false)
  const sourceNoticeKeys=source.prepare("SELECT CAST(audit_id AS TEXT) AS key FROM access_notifications ORDER BY id").all()
    .map(row=>row.key)
  const targetNoticeKeys=(await target.query("SELECT CAST(audit_id AS TEXT) AS key FROM ayn_office.access_notifications ORDER BY id")).rows
    .map(row=>row.key)
  assert.equal(targetNoticeKeys.length,sourceNoticeKeys.length)
  assert.ok(targetNoticeKeys.every((key,index)=>key!==sourceNoticeKeys[index]),'Test must exercise remapped IAM audit keys')
  const tables=Object.fromEntries(Object.entries(snapshot).map(([k,v])=>[k,v.rows.length]))
  const inventory=await inspectSyntheticInventory(source,target,tables)
  for (const [name,{columns,rows}] of Object.entries(snapshot)) {
    assert.deepEqual(canonical(source.prepare('SELECT '+cells(columns,name)+' FROM '+quote(name)).all()),canonical(rows))
  }
  assert.equal(source.prepare('SELECT COUNT(*) AS count FROM push_demo_devices').get().count,1)
  const independentRestore=await verifyIndependentSyntheticRestore({root,source,target,committedDir:join(root,'commit-target'),sourceJson,sourceDir,projections})
  console.log(JSON.stringify({status:'verified',tables,inventory,independentRestore,
    objects:parity.target.objects,creditsRemaining:10,sourceUnchanged:true,rollbackDatabaseAndFiles:true,requiresNewSessionAndOptIn:true,financeProofRuntimeGuardPreserved:true,lpjSnapshotParity:true,teamTransferGenerationParity:true,approvalDecisionParity:true,financeBudgetTimelineParity:true,poraAccessClosureParity:true,agendaEvidenceReplay:true,cmsRevisionExportParity:true,iamNotificationAuditLinkParity:true,teamAttachmentAuditParity:true},null,2))
} finally {
  try {source.close();await target.close()} finally {await rm(root,{recursive:true,force:true})}
}
