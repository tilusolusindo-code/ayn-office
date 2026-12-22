BEGIN;
SET LOCAL search_path = ayn_office, pg_catalog;

GRANT SELECT, INSERT ON password_credentials, password_setup_tokens TO ayn_staging_iam_agenda;
GRANT UPDATE (password_hash, updated_at) ON password_credentials TO ayn_staging_iam_agenda;
GRANT UPDATE (used_at) ON password_setup_tokens TO ayn_staging_iam_agenda;
GRANT SELECT, INSERT, UPDATE, DELETE ON login_throttle TO ayn_staging_iam_agenda;

-- A password hash is only reachable by the person it belongs to, as verified by Access.
CREATE POLICY staging_password_own ON password_credentials TO ayn_staging_iam_agenda
  USING (subject = current_setting('ayn.subject', true))
  WITH CHECK (subject = current_setting('ayn.subject', true));

-- Setup links: the person themself, or an owner of a workspace that person belongs to.
CREATE POLICY staging_password_link ON password_setup_tokens TO ayn_staging_iam_agenda
  USING (subject = current_setting('ayn.subject', true) OR EXISTS (
    SELECT 1 FROM active_mandates o JOIN active_mandates m ON m.workspace_id = o.workspace_id
    WHERE o.subject = current_setting('ayn.subject', true) AND o.role = 'owner'
      AND m.subject = password_setup_tokens.subject))
  WITH CHECK (subject = current_setting('ayn.subject', true) OR EXISTS (
    SELECT 1 FROM active_mandates o JOIN active_mandates m ON m.workspace_id = o.workspace_id
    WHERE o.subject = current_setting('ayn.subject', true) AND o.role = 'owner'
      AND m.subject = password_setup_tokens.subject));

CREATE POLICY staging_login_throttle ON login_throttle TO ayn_staging_iam_agenda
  USING (true) WITH CHECK (true);
COMMIT;
