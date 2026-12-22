/** SQL fragments shared by final-archive readers. The caller must supply an
 * already-authorized alias `a` with workspace_id and apply exact artifact IDs.
 * Checking the immutable review chain prevents incomplete restored rows from
 * becoming valid comparison/export inputs. No current Agenda is read. */
export const annualAgendaSealJoins=`
  JOIN ayn_office.annual_agenda_finals f ON f.workspace_id=a.workspace_id
  JOIN ayn_office.annual_agenda_drafts d ON d.workspace_id=f.workspace_id AND d.artifact_id=f.artifact_id AND d.year=f.year
  JOIN ayn_office.annual_agenda_reviews r ON r.workspace_id=f.workspace_id AND r.artifact_id=f.artifact_id
  JOIN ayn_office.annual_agenda_review_requests q ON q.workspace_id=f.workspace_id AND q.artifact_id=f.artifact_id
`
export const annualAgendaSealPredicate=`r.decision='approve' AND r.reviewer_subject<>d.creator_subject
  AND d.captured_at>=make_timestamptz(d.year+1,1,1,0,0,0,'Asia/Jakarta')
  AND f.finalized_at>=r.reviewed_at AND r.reviewed_at>=q.requested_at AND q.requested_at>=d.captured_at
`
