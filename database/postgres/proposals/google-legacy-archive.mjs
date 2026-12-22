// Local, synthetic-only snapshot. This is deliberately not a Google import or an
// API response. Keep the output apart from application tables and providers.
const limits = 10_000

const projections = Object.freeze({
  agenda_google_sync: `
    SELECT agenda_id,subject,request_meet,applied_version,meet_status,review_hold
    FROM agenda_google_sync WHERE workspace_id=? ORDER BY agenda_id`,
  google_calendar_imports: `
    SELECT agenda_id,imported_by,imported_at
    FROM google_calendar_imports WHERE workspace_id=? ORDER BY agenda_id,imported_by,imported_at`,
  google_calendar_candidates: `
    SELECT c.subject,c.starts_at,c.ends_at
    FROM google_calendar_candidates c
    JOIN google_calendar_pull p ON p.subject=c.subject
    JOIN google_calendar_connections g ON g.subject=p.subject
    WHERE g.workspace_id=? ORDER BY c.subject,c.starts_at,c.ends_at`,
  google_agenda_reviews: `
    SELECT r.agenda_id,r.subject,r.change,r.starts_at,r.ends_at
    FROM google_agenda_reviews r
    WHERE r.workspace_id=? ORDER BY r.agenda_id,r.subject`,
  google_agenda_decisions: `
    SELECT agenda_id,actor_subject,local_version,choice,decided_at
    FROM google_agenda_decisions WHERE workspace_id=?
    ORDER BY agenda_id,actor_subject,local_version,choice,decided_at`,
  google_calendar_audit: `
    SELECT id,subject,action,occurred_at FROM google_calendar_audit
    WHERE workspace_id=? ORDER BY id`,
})

export function snapshotSyntheticGoogleLegacy(source, workspaceId) {
  if (typeof workspaceId!=='string' || !/^synthetic-google-[a-z0-9-]{1,64}$/.test(workspaceId)) {
    throw new Error('A reserved synthetic Google fixture workspace is required')
  }
  // One own snapshot: callers may not pass an already-open transaction. No
  // attachment, statement directed at a remote service, or persistent write.
  source.exec('BEGIN')
  try {
    if (!source.prepare('SELECT 1 FROM workspaces WHERE id=?').get(workspaceId)) throw new Error('Unknown fixture workspace')
    const crossedReview=source.prepare(`
      SELECT 1 FROM google_agenda_reviews r JOIN google_calendar_connections g ON g.subject=r.subject
      WHERE (r.workspace_id=? OR g.workspace_id=?) AND r.workspace_id<>g.workspace_id LIMIT 1`).get(workspaceId,workspaceId)
    if (crossedReview) throw new Error('Review workspace and source grant disagree')
    const records={}
    const counts={}
    for (const [name,statement] of Object.entries(projections)) {
      // Bind overrides; no user-supplied table names, fields, or raw SQL.
      const rows=source.prepare(statement+' LIMIT ?').all(workspaceId,limits+1)
      if (rows.length>limits) throw new Error('Synthetic Google archive exceeds its row limit')
      records[name]=rows.map(row=>({...row}))
      counts[name]=rows.length
    }
    source.exec('COMMIT')
    return {format:'ayn-google-legacy-archive-v1',mode:'archive-only',workspaceId,counts,records}
  } catch(error) {
    source.exec('ROLLBACK')
    throw error
  }
}
