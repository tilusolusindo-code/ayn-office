// Synthetic dry run only. Never points to a remote database and never writes
// runtime Google tables. Caller owns the disposable local read-only query.
const text = v => typeof v==='string' && v.length>0 && v.length<=255
const number = v => Number.isSafeInteger(v) && v>=0
const positive = v => number(v) && v>=1
const bool = v => v===0 || v===1
const enumOf = values => v => values.includes(v)
const scopes={
  agenda_google_sync:{agenda_id:text,subject:text,request_meet:bool,applied_version:number,
    meet_status:enumOf(['none','pending','ready','failed']),review_hold:bool},
  google_calendar_imports:{agenda_id:text,imported_by:text,imported_at:number},
  google_calendar_candidates:{subject:text,starts_at:number,ends_at:positive},
  google_agenda_reviews:{agenda_id:text,subject:text,change:enumOf(['update','cancel']),
    starts_at:v=>v===null||number(v),ends_at:v=>v===null||positive(v)},
  google_agenda_decisions:{agenda_id:text,actor_subject:text,local_version:positive,
    choice:enumOf(['google','local']),decided_at:number},
  google_calendar_audit:{id:positive,subject:text,
    action:enumOf(['connected','calendar_selected','disconnect_started','disconnected']),occurred_at:number},
}
const tables=Object.keys(scopes)
const exactKeys=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)
  && Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k))

function validate(archive) {
  if (!exactKeys(archive,['format','mode','workspaceId','counts','records']) ||
      archive.format!=='ayn-google-legacy-archive-v1'||archive.mode!=='archive-only'||
      typeof archive.workspaceId!=='string'||!/^synthetic-google-[a-z0-9-]{1,64}$/.test(archive.workspaceId)||
      !exactKeys(archive.counts,tables)||!exactKeys(archive.records,tables)) throw new Error('Invalid synthetic Google archive')
  for(const [name,fields] of Object.entries(scopes)) {
    const rows=archive.records[name]
    if(!Array.isArray(rows)||rows.length>10_000||archive.counts[name]!==rows.length) throw new Error('Archive count mismatch: '+name)
    for(const row of rows) {
      if(!exactKeys(row,Object.keys(fields))||Object.entries(fields).some(([key,valid])=>!valid(row[key]))) {
        throw new Error('Non-allowlisted Google archive fields: '+name)
      }
      if(name==='google_calendar_candidates'&&row.ends_at<=row.starts_at ||
          name==='google_agenda_reviews'&&(row.change==='cancel'
            ?row.starts_at!==null||row.ends_at!==null
            :row.starts_at===null||row.ends_at===null||row.ends_at<=row.starts_at)) {
        throw new Error('Invalid archived time range: '+name)
      }
    }
  }
}

export async function reconcileSyntheticGoogleArchive(archive,target) {
  // Keep one immutable-to-the-caller snapshot across asynchronous queries.
  const snapshot=globalThis.structuredClone(archive)
  validate(snapshot)
  const {workspaceId,counts,records}=snapshot
  const subjects=[...new Set(Object.values(records).flat().map(
    row=>row.subject??row.actor_subject??row.imported_by))].sort()
  const agendas=[...new Set(Object.values(records).flat().flatMap(
    row=>row.agenda_id===undefined?[]:[row.agenda_id]))].sort()
  const workspace=(await target.query('SELECT id FROM ayn_office.workspaces WHERE id=$1',[workspaceId])).rows
  if(workspace.length!==1||workspace[0].id!==workspaceId) throw new Error('Target workspace mismatch')
  const mapped=(await target.query('SELECT subject FROM ayn_office.identities WHERE subject=ANY($1::text[])',[subjects])).rows
  if(mapped.length!==subjects.length||subjects.some(subject=>!mapped.some(row=>row.subject===subject))) {
    throw new Error('Unmapped local Google history actor')
  }
  const agendaRows=(await target.query(
    'SELECT id, version::text FROM ayn_office.agenda_entries WHERE workspace_id=$1 AND id=ANY($2::text[])',
    [workspaceId,agendas])).rows
  const versions=new Map(agendaRows.map(row=>[row.id,Number(row.version)]))
  if(versions.size!==agendas.length||agendas.some(agenda=>!positive(versions.get(agenda)))) {
    throw new Error('Unmapped workspace-scoped Google history agenda')
  }
  for(const row of records.agenda_google_sync) {
    if(row.applied_version>versions.get(row.agenda_id)) throw new Error('History link version is ahead of target agenda')
  }
  for(const row of records.google_agenda_decisions) {
    if(row.local_version>versions.get(row.agenda_id) ||
       (row.choice==='google'&&row.local_version===versions.get(row.agenda_id))) {
      throw new Error('Recovered agenda omits a historical decision version')
    }
  }

  // A SQLite audit ID establishes that ledger's observation order even under
  // clock skew. Decision epochs are only second-precise; their cross-ledger
  // relative order is never inferred from another table or a provider key.
  const audit=records.google_calendar_audit
  for(let i=1;i<audit.length;i++) if(audit[i-1].id>=audit[i].id) throw new Error('Invalid source audit sequence')
  const decisionSeconds=new Map()
  for(const row of records.google_agenda_decisions) {
    const group=decisionSeconds.get(row.decided_at)??[]
    group.push(row)
    decisionSeconds.set(row.decided_at,group)
  }
  const decisions=[...decisionSeconds.entries()].sort(([a],[b])=>a-b)
    .map(([second,rows])=>({second,order:rows.length===1?'single':'ambiguous',records:rows}))
  return {
    format:'ayn-google-legacy-dry-run-v1',
    mode:'dry-run',workspaceId,
    counts:{
      source:counts,
      businessEvidence:records.google_agenda_decisions.length+audit.length,
      inertAssociations:records.agenda_google_sync.length+records.google_calendar_imports.length,
      discardedPending:records.google_calendar_candidates.length+records.google_agenda_reviews.length,
      runtimeRowsToWrite:0,
    },
    ledgers:{
      decisions:{ordering:'source-second; no order within a tie',buckets:decisions},
      audit:{ordering:'source-local-id',records:audit},
    },
    inertAssociations:{
      syncLinks:records.agenda_google_sync,
      importLineage:records.google_calendar_imports,
    },
    discardedPending:{
      candidates:records.google_calendar_candidates.length,
      reviews:records.google_agenda_reviews.length,
    },
  }
}
