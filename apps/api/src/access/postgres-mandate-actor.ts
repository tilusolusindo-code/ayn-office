export const postgresMandateActor = `
  WITH actor AS (
    SELECT a.* FROM ayn_office.sessions s JOIN ayn_office.identities i ON i.subject=s.subject
    JOIN ayn_office.active_mandates a ON a.subject=i.subject
    WHERE s.id_hash=$1 AND i.subject=$2 AND i.email=$3 AND a.id=$4
      AND s.revoked_at IS NULL AND s.expires_at>ayn_office.epoch_seconds()
  )`
