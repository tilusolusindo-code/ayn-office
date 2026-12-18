export const poraActorScope = `
  WITH actor AS (
    SELECT m.*, (m.role IN ('owner','assistant') AND m.event_id IS NULL AND m.division_id IS NULL) AS can_manage
    FROM sessions AS s JOIN identities AS i ON i.subject = s.subject
    JOIN active_mandates AS m ON m.subject = i.subject
    WHERE s.id_hash = ?1 AND i.subject = ?2 AND i.email = ?3 AND m.id = ?4
      AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
      AND (m.role IN ('owner','assistant') OR (m.role IN ('event_lead','division_lead','member') AND m.event_id IS NOT NULL))
  )
`

export const poraEventScope = 'e.workspace_id = a.workspace_id AND (a.can_manage = 1 OR e.id = a.event_id)'
