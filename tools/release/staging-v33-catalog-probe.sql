-- Run this statement inside BEGIN READ ONLY, using a connection authenticated
-- directly as the independently identified staging runtime role (not SET ROLE).
-- Reads metadata only. It cannot establish the environment's identity, row
-- behavior, a migration byte digest, a backup, or authorization for deployment.
WITH expected_relations(name) AS (
  VALUES ('campaign_registers'),('campaign_register_plans'),('campaign_register_audit'),
    ('finance_annual_cash_classifications'),('annual_agenda_drafts'),('annual_agenda_review_requests'),
    ('annual_agenda_reviews'),('annual_agenda_finals'),('campaign_register_source_links'),
    ('annual_agenda_download_audit'),('campaign_register_supersessions'),('gis_catalog_observations'),
    ('campaign_entry_catalog_bindings')
), resolved_relations AS (
  SELECT e.name, c.oid, c.relrowsecurity, r.rolname AS owner_name
  FROM expected_relations e
  LEFT JOIN pg_catalog.pg_namespace n ON n.nspname='ayn_office'
  LEFT JOIN pg_catalog.pg_class c ON c.relnamespace=n.oid AND c.relname=e.name AND c.relkind='r'
  LEFT JOIN pg_catalog.pg_roles r ON r.oid=c.relowner
), required_functions(key, signature) AS (
  VALUES ('campaignCreate','ayn_office.staging_create_campaign(text,uuid,text,text)'),
    ('campaignPlan','ayn_office.staging_change_campaign_plan(text,uuid,uuid,uuid,text,integer,text,text,bigint,bigint,bigint,text)'),
    ('gisCatalogActivityCounts','ayn_office.gis_catalog_activity_counts(text,text,text,bigint,bigint)'),
    ('annualAgendaActor','ayn_office.annual_agenda_actor()'),
    ('campaignSourceAttach','ayn_office.staging_attach_campaign_source(text,uuid,uuid,uuid,text,uuid)'),
    ('annualCashClassificationPreview','ayn_office.staging_cash_pair_preview(text,text,integer,text,integer,text)'),
    ('campaignPlanSupersession','ayn_office.staging_supersede_campaign_plan(text,uuid,uuid,uuid,uuid,integer,text,text,text,bigint,bigint)'),
    ('campaignEntryCatalogSource','ayn_office.staging_campaign_entry_catalog_source(text,uuid,uuid)'),
    ('campaignEntryCatalogConfirm','ayn_office.staging_confirm_campaign_entry_catalog(text,uuid,uuid,uuid,text,bigint,text,boolean)')
), governance AS (
  SELECT COALESCE(bool_and(
    oid IS NOT NULL AND relrowsecurity AND owner_name<>current_user
    AND NOT pg_catalog.has_any_column_privilege(current_user,oid,'UPDATE')
    AND NOT pg_catalog.has_table_privilege(current_user,oid,'DELETE')
    AND NOT pg_catalog.has_table_privilege(current_user,oid,'TRUNCATE')
  ),false) AS immutable_relations,
    jsonb_object_agg(name,oid IS NOT NULL ORDER BY name) AS relations
  FROM resolved_relations
), functions AS (
  SELECT jsonb_object_agg(key,COALESCE(pg_catalog.has_function_privilege(current_user,fn,'EXECUTE'),false) ORDER BY key) AS available,
    COALESCE(bool_and(COALESCE(pg_catalog.has_function_privilege(current_user,fn,'EXECUTE'),false)),false) AS all_executable
  FROM (SELECT key,pg_catalog.to_regprocedure(signature) AS fn FROM required_functions) f
), pora_seal AS (
  SELECT EXISTS (
    SELECT 1 FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
    JOIN pg_catalog.pg_trigger t ON t.tgrelid=c.oid
    JOIN pg_catalog.pg_proc f ON f.oid=t.tgfoid
    JOIN pg_catalog.pg_constraint k ON k.conrelid=c.oid AND a.attnum=ANY(k.conkey)
    WHERE n.nspname='ayn_office' AND c.relname='pora_event_reports' AND c.relrowsecurity
      AND a.attname='finalized_at_ms' AND a.atttypid='pg_catalog.int8'::regtype
      AND NOT a.attisdropped AND NOT a.attnotnull
      AND k.conname='pora_event_reports_check' AND k.contype='c' AND k.convalidated
      AND t.tgname='stamp_pora_report_finalization' AND t.tgenabled IN ('O','A')
      AND t.tgtype=19 AND NOT t.tgisinternal
      AND f.oid=pg_catalog.to_regprocedure('ayn_office.stamp_pora_report_finalization()')
      AND NOT f.prosecdef AND NOT pg_catalog.has_function_privilege(current_user,f.oid,'EXECUTE')
      AND pg_catalog.has_column_privilege(current_user,c.oid,a.attnum,'SELECT')
      AND NOT pg_catalog.has_column_privilege(current_user,c.oid,a.attnum,'UPDATE')
  ) AS pora_report_finalization_seal
), flags AS (
  SELECT
    current_user='ayn_app_staging' AND session_user=current_user AND EXISTS(
      SELECT 1 FROM pg_catalog.pg_roles r CROSS JOIN pg_catalog.pg_roles g
      WHERE r.rolname=current_user AND r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolbypassrls
        AND NOT r.rolcreaterole AND NOT r.rolcreatedb AND NOT r.rolreplication
        AND (r.rolvaliduntil IS NULL OR r.rolvaliduntil>statement_timestamp())
        AND g.rolname='ayn_staging_iam_agenda' AND NOT g.rolcanlogin AND NOT g.rolbypassrls
        AND pg_catalog.pg_has_role(r.oid,g.oid,'USAGE')
    ) AS direct_staging_role,
    pg_catalog.current_setting('transaction_read_only')='on' AS read_only_transaction,
    COALESCE((
      SELECT pg_catalog.has_table_privilege(current_user,oid,'SELECT')
        AND NOT pg_catalog.has_any_column_privilege(current_user,oid,'INSERT')
      FROM resolved_relations WHERE name='finance_annual_cash_classifications'
    ),false) AS cash_classification_read_only,
    COALESCE((
      SELECT pg_catalog.has_column_privilege(current_user,oid,'artifact_id','INSERT')
        AND NOT pg_catalog.has_column_privilege(current_user,oid,'prepared_at','INSERT')
      FROM resolved_relations WHERE name='annual_agenda_download_audit'
    ),false) AS audit_bounded_insert,
    COALESCE((
      SELECT pg_catalog.has_table_privilege(current_user,oid,'SELECT')
        AND pg_catalog.has_column_privilege(current_user,oid,'workspace_id','INSERT')
        AND NOT pg_catalog.has_column_privilege(current_user,oid,'captured_at','INSERT')
        AND NOT pg_catalog.has_column_privilege(current_user,oid,'cells','INSERT')
        AND EXISTS(SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgrelid=rr.oid
          AND t.tgname='derive_gis_catalog_observation' AND t.tgenabled IN ('O','A') AND NOT t.tgisinternal)
      FROM resolved_relations rr WHERE name='gis_catalog_observations'
    ),false) AS gis_observation_bounded_insert,
    COALESCE((
      SELECT pg_catalog.has_column_privilege(current_user,oid,'catalog_id','SELECT')
        AND NOT pg_catalog.has_column_privilege(current_user,oid,'actor_subject','SELECT')
        AND NOT pg_catalog.has_column_privilege(current_user,oid,'request_id','SELECT')
        AND NOT pg_catalog.has_any_column_privilege(current_user,oid,'INSERT')
      FROM resolved_relations WHERE name='campaign_entry_catalog_bindings'
    ),false) AS campaign_binding_no_direct_insert
)
SELECT 'catalog-check-only-not-release-authorization' AS scope,
  session_user::text AS runtime_session_user, current_user::text AS runtime_effective_user,
  flags.*, governance.*, functions.*, pora_seal.*,
  direct_staging_role AND read_only_transaction AND immutable_relations AND all_executable
    AND cash_classification_read_only AND audit_bounded_insert AND gis_observation_bounded_insert AND campaign_binding_no_direct_insert AND pora_report_finalization_seal AS shape_matches
FROM flags CROSS JOIN governance CROSS JOIN functions CROSS JOIN pora_seal;
