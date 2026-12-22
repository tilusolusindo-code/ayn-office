export const postgresPoraActor = `WITH scoped_actor AS (
  SELECT m.id,m.workspace_id,m.event_id,m.division_id,m.role,
    (m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL) AS can_manage
  FROM ayn_office.sessions s
  JOIN ayn_office.identities i ON i.subject=s.subject
  JOIN ayn_office.active_mandates m ON m.subject=i.subject
  WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND m.id=$4
    AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
    AND (m.role IN ('owner','assistant') OR (m.role IN ('event_lead','division_lead','member') AND m.event_id IS NOT NULL))
)`
