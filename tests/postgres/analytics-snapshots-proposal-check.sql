-- Scratch-DB proof for database/postgres/proposals/analytics_snapshots_v1_PROPOSAL.sql (synthetic data only).
\set ON_ERROR_STOP on
SET search_path=ayn_office,pg_catalog;
INSERT INTO workspaces VALUES ('w1','W1'),('w2','W2');
INSERT INTO identities VALUES ('own','own@example.invalid',0),('ast','ast@example.invalid',0),('own2','o2@example.invalid',0);
INSERT INTO mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
 ('m-own','own','w1',NULL,NULL,'owner',NULL,0,99999999999),
 ('m-ast','ast','w1',NULL,NULL,'assistant','m-own',0,99999999999),
 ('m-own2','own2','w2',NULL,NULL,'owner',NULL,0,99999999999);
INSERT INTO sessions VALUES
 (encode(sha256(convert_to(repeat('1',64),'UTF8')),'hex'),'own',0,99999999999,NULL),
 (encode(sha256(convert_to(repeat('2',64),'UTF8')),'hex'),'ast',0,99999999999,NULL),
 (encode(sha256(convert_to(repeat('5',64),'UTF8')),'hex'),'own2',0,99999999999,NULL);

CREATE SCHEMA t;
-- business date D = yesterday in WIB; its window is the WIB day before D.
CREATE FUNCTION t.d(offset_days int) RETURNS date LANGUAGE sql STABLE AS $$ SELECT ((now() AT TIME ZONE 'Asia/Jakarta')::date)+offset_days $$;
CREATE FUNCTION t.seed(ws text, d date, prefix text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE f bigint:=ayn_office.analytics_wib_midnight_ms(d)-86400000; e bigint:=ayn_office.analytics_wib_midnight_ms(d);
BEGIN
  INSERT INTO ayn_office.agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by) VALUES
   (ws,prefix||'a1','own','office','A1','','',f,f+3600000,'scheduled',1,0,0,'own'),
   (ws,prefix||'a2','own','office','A2','','',f+36000000,f+39600000,'scheduled',1,0,0,'own'),
   (ws,prefix||'a3','own','office','A3','','',e-1,e+3600000,'scheduled',1,0,0,'own'),
   (ws,prefix||'a4','own','office','cancelled','','',f+7200000,f+10800000,'cancelled',1,0,0,'own'),
   (ws,prefix||'a5','own','principal','private','','',f+7200000,f+10800000,'scheduled',1,0,0,'own'),
   (ws,prefix||'a6','own','office','before','','',f-1,f+1000,'scheduled',1,0,0,'own'),
   (ws,prefix||'a7','own','office','at end','','',e,e+3600000,'scheduled',1,0,0,'own');
END $$;
SELECT t.seed('w1',t.d(-1),'x');
SELECT t.seed('w2',t.d(-1),'y');

CREATE TABLE t.out(n serial, label text, got text, want text);
GRANT USAGE ON SCHEMA t TO ayn_staging_iam_agenda;
GRANT ALL ON t.out TO ayn_staging_iam_agenda; GRANT USAGE ON SEQUENCE t.out_n_seq TO ayn_staging_iam_agenda;
GRANT EXECUTE ON FUNCTION t.d(int) TO ayn_staging_iam_agenda;
CREATE FUNCTION t.as_who(who text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE tok text; mand text; subj text;
BEGIN
  SELECT x.tok,x.mand,x.subj INTO tok,mand,subj FROM (VALUES ('own','1','m-own','own'),('ast','2','m-ast','ast'),('own2','5','m-own2','own2')) x(w,tok,mand,subj) WHERE x.w=who;
  PERFORM set_config('ayn.subject',subj,false); PERFORM set_config('ayn.session_token',repeat(tok,64),false); PERFORM set_config('ayn.mandate',mand,false);
END $$;
-- Runs one statement as an actor; records the SQLSTATE of a failure or ok:<rows>.
CREATE FUNCTION t.try(label text, who text, stmt text, want text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n bigint; got text;
BEGIN
  PERFORM t.as_who(who);
  BEGIN EXECUTE stmt; GET DIAGNOSTICS n=ROW_COUNT; got:='ok:'||n;
  EXCEPTION WHEN OTHERS THEN got:=SQLSTATE; END;
  INSERT INTO t.out(label,got,want) VALUES(label,got,want);
END $$;
CREATE FUNCTION t.val(label text, who text, stmt text, want text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got text;
BEGIN
  PERFORM t.as_who(who);
  EXECUTE stmt INTO got;
  INSERT INTO t.out(label,got,want) VALUES(label,coalesce(got,'null'),want);
END $$;
GRANT EXECUTE ON FUNCTION t.as_who(text),t.try(text,text,text,text),t.val(text,text,text,text) TO ayn_staging_iam_agenda;

SET ROLE ayn_staging_iam_agenda;
\o /dev/null
-- snapshots
SELECT t.try('owner captures snapshot for yesterday','own',format($q$INSERT INTO analytics_snapshots(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id) VALUES ('w1',%L,'v1','own','m-own')$q$,t.d(-1)),'ok:1');
SELECT t.val('count uses only office scheduled in the closed WIB day (boundaries)','own',format($q$SELECT agenda_count::text FROM analytics_snapshots WHERE workspace_id='w1' AND business_date=%L$q$,t.d(-1)),'3');
SELECT t.try('replay is a no-op, not a second snapshot','own',format($q$INSERT INTO analytics_snapshots(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id) VALUES ('w1',%L,'v1','own','m-own') ON CONFLICT DO NOTHING$q$,t.d(-1)),'ok:0');
SELECT t.try('future business date is not due','own',format($q$INSERT INTO analytics_snapshots(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id) VALUES ('w1',%L,'v1','own','m-own')$q$,t.d(2)),'55000');
SELECT t.try('assistant cannot capture','ast',format($q$INSERT INTO analytics_snapshots(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id) VALUES ('w1',%L,'v1','ast','m-ast')$q$,t.d(-2)),'42501');
SELECT t.try('other workspace owner cannot capture for w1','own2',format($q$INSERT INTO analytics_snapshots(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id) VALUES ('w1',%L,'v1','own2','m-own2')$q$,t.d(-2)),'42501');
SELECT t.try('app cannot supply the count','own',format($q$INSERT INTO analytics_snapshots(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id,agenda_count) VALUES ('w1',%L,'v1','own','m-own',999)$q$,t.d(-2)),'42501');
SELECT t.try('app cannot supply the capture time','own',format($q$INSERT INTO analytics_snapshots(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id,captured_at) VALUES ('w1',%L,'v1','own','m-own',now()-interval '9 days')$q$,t.d(-2)),'42501');
SELECT t.try('unknown metric version rejected','own',format($q$INSERT INTO analytics_snapshots(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id) VALUES ('w1',%L,'v2','own','m-own')$q$,t.d(-2)),'22023');
SELECT t.try('snapshot cannot be updated','own',$q$UPDATE analytics_snapshots SET agenda_count=0$q$,'42501');
SELECT t.try('snapshot cannot be deleted','own',$q$DELETE FROM analytics_snapshots$q$,'42501');
-- live change after the snapshot does not rewrite it, and is visible as a hint
RESET ROLE;
INSERT INTO ayn_office.agenda_entries(workspace_id,id,owner_subject,visibility,title,location,notes,starts_at,ends_at,status,version,created_at,updated_at,updated_by)
 VALUES ('w1','late1','own','office','late','','',ayn_office.analytics_wib_midnight_ms(t.d(-1))-3600000,ayn_office.analytics_wib_midnight_ms(t.d(-1)),'scheduled',1,0,0,'own');
SET ROLE ayn_staging_iam_agenda;
SELECT t.val('snapshot unchanged after late live change','own',format($q$SELECT agenda_count::text FROM analytics_snapshots WHERE workspace_id='w1' AND business_date=%L$q$,t.d(-1)),'3');
SELECT t.val('status shows snapshot 3 vs live 4 and ready','own',format($q$SELECT status||':'||snapshot_count||':'||live_count FROM analytics_report_status('w1',%L)$q$,t.d(-1)),'ready_to_publish:3:4');
-- reports
SELECT t.try('report needs a snapshot','own',format($q$INSERT INTO analytics_reports(workspace_id,business_date,metric_version,publisher_subject,publisher_mandate_id) VALUES ('w1',%L,'v1','own','m-own')$q$,t.d(-2)),'55000');
SELECT t.val('status without snapshot says waiting','own',format($q$SELECT status||':'||coalesce(previous_report_date::text,'none') FROM analytics_report_status('w1',%L)$q$,t.d(-2)),'waiting_for_snapshot:none');
SELECT t.try('assistant cannot publish','ast',format($q$INSERT INTO analytics_reports(workspace_id,business_date,metric_version,publisher_subject,publisher_mandate_id) VALUES ('w1',%L,'v1','ast','m-ast')$q$,t.d(-1)),'42501');
SELECT t.try('owner publishes the report for yesterday','own',format($q$INSERT INTO analytics_reports(workspace_id,business_date,metric_version,publisher_subject,publisher_mandate_id) VALUES ('w1',%L,'v1','own','m-own')$q$,t.d(-1)),'ok:1');
SELECT t.try('publish replay is a no-op','own',format($q$INSERT INTO analytics_reports(workspace_id,business_date,metric_version,publisher_subject,publisher_mandate_id) VALUES ('w1',%L,'v1','own','m-own') ON CONFLICT DO NOTHING$q$,t.d(-1)),'ok:0');
SELECT t.try('report cannot be updated','own',$q$UPDATE analytics_reports SET published_at=now()$q$,'42501');
SELECT t.try('report cannot be deleted','own',$q$DELETE FROM analytics_reports$q$,'42501');
SELECT t.val('status published','own',format($q$SELECT status FROM analytics_report_status('w1',%L)$q$,t.d(-1)),'published');
SELECT t.val('future report date is not due','own',format($q$SELECT status FROM analytics_report_status('w1',%L)$q$,t.d(2)),'not_due');
SELECT t.try('older snapshot captured later','own',format($q$INSERT INTO analytics_snapshots(workspace_id,business_date,metric_version,creator_subject,creator_mandate_id) VALUES ('w1',%L,'v1','own','m-own')$q$,t.d(-2)),'ok:1');
SELECT t.val('status for a later date names the last earlier report','own',format($q$SELECT coalesce(previous_report_date::text,'none') FROM analytics_report_status('w1',%L)$q$,t.d(-1)),'none');
-- reading
SELECT t.val('assistant can read snapshots','ast',$q$SELECT count(*)::text FROM analytics_snapshots$q$,'2');
SELECT t.val('assistant reads the status','ast',format($q$SELECT count(*)::text FROM analytics_report_status('w1',%L)$q$,t.d(-1)),'1');
SELECT t.val('other workspace owner sees no snapshots','own2',$q$SELECT count(*)::text FROM analytics_snapshots$q$,'0');
SELECT t.val('other workspace owner gets no status for w1','own2',format($q$SELECT count(*)::text FROM analytics_report_status('w1',%L)$q$,t.d(-1)),'0');
\o
RESET ROLE;
SELECT n, label, got, want, CASE WHEN got=want THEN 'ok' ELSE 'FAIL' END AS result FROM t.out ORDER BY n;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM t.out WHERE got<>want) THEN RAISE EXCEPTION 'analytics proposal proof failed'; END IF; END $$;
