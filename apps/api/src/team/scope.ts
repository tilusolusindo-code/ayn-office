export const teamPermissions = `
  WITH actor AS (
    SELECT a.* FROM sessions AS s JOIN identities AS i ON i.subject = s.subject
    JOIN active_mandates AS a ON a.subject = i.subject
    WHERE s.id_hash = ?1 AND i.subject = ?2 AND i.email = ?3 AND a.id = ?4
      AND s.revoked_at IS NULL AND s.expires_at > unixepoch()
  ), permitted AS (
    SELECT id, 0 AS can_review FROM actor
    UNION ALL
    SELECT child.id, 1 FROM actor AS a JOIN mandates AS child ON child.parent_id = a.id
    JOIN access_delegation_rules AS rule ON rule.parent_role = a.role AND rule.child_role = child.role
    WHERE child.workspace_id = a.workspace_id AND (a.event_id IS NULL OR a.event_id = child.event_id)
      AND (a.division_id IS NULL OR a.division_id = child.division_id)
  )
`

export const postgresTeamPermissions = `
  WITH actor AS (
    SELECT a.* FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
    JOIN ayn_office.active_mandates a ON a.subject=i.subject
    WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND a.id=$4
      AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
  ), permitted AS (
    SELECT id,0 AS can_review FROM actor
    UNION ALL
    SELECT child.id,1 FROM actor a JOIN ayn_office.mandates child ON child.parent_id=a.id
    JOIN ayn_office.access_delegation_rules rule ON rule.parent_role=a.role AND rule.child_role=child.role
    WHERE child.workspace_id=a.workspace_id AND (a.event_id IS NULL OR a.event_id=child.event_id)
      AND (a.division_id IS NULL OR a.division_id=child.division_id)
  )`
