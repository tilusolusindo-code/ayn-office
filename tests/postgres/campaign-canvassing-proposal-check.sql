-- Scratch-DB proof for database/postgres/proposals/campaign_canvassing_v1_PROPOSAL.sql (synthetic data only).
\set ON_ERROR_STOP on
SET search_path=ayn_office,pg_catalog;
INSERT INTO workspaces VALUES ('w1','W1'),('w2','W2');
INSERT INTO access_events VALUES ('w1','e1','E1'),('w1','e2','E2'),('w2','e1','E1');
INSERT INTO identities VALUES ('own','own@example.invalid',0),('ast','ast@example.invalid',0),('lead1','l1@example.invalid',0),('lead2','l2@example.invalid',0),('own2','o2@example.invalid',0);
INSERT INTO mandates(id,subject,workspace_id,event_id,division_id,role,parent_id,starts_at,expires_at) VALUES
 ('m-own','own','w1',NULL,NULL,'owner',NULL,0,99999999999),
 ('m-ast','ast','w1',NULL,NULL,'assistant','m-own',0,99999999999),
 ('m-l1','lead1','w1','e1',NULL,'event_lead','m-ast',0,99999999999),
 ('m-l2','lead2','w1','e2',NULL,'event_lead','m-ast',0,99999999999),
 ('m-own2','own2','w2',NULL,NULL,'owner',NULL,0,99999999999);
INSERT INTO sessions VALUES
 (encode(sha256(convert_to(repeat('1',64),'UTF8')),'hex'),'own',0,99999999999,NULL),
 (encode(sha256(convert_to(repeat('2',64),'UTF8')),'hex'),'ast',0,99999999999,NULL),
 (encode(sha256(convert_to(repeat('3',64),'UTF8')),'hex'),'lead1',0,99999999999,NULL),
 (encode(sha256(convert_to(repeat('4',64),'UTF8')),'hex'),'lead2',0,99999999999,NULL),
 (encode(sha256(convert_to(repeat('5',64),'UTF8')),'hex'),'own2',0,99999999999,NULL);
INSERT INTO campaign_registers(workspace_id,id,event_id,name,created_by_mandate_id)
 VALUES ('w1','aaaaaaaa-0000-4000-8000-000000000001','e1','Kampanye contoh','m-own');


CREATE SCHEMA t; GRANT USAGE ON SCHEMA t TO ayn_staging_iam_agenda;
CREATE TABLE t.out(n serial, label text, got text, want text);
GRANT ALL ON t.out TO ayn_staging_iam_agenda; GRANT USAGE ON SEQUENCE t.out_n_seq TO ayn_staging_iam_agenda;
CREATE FUNCTION t.go(label text, who text, area text, unit text, req int, st text, hh int, note text, exp int, want text, ws text DEFAULT 'w1')
RETURNS void LANGUAGE plpgsql AS $$
DECLARE tok text; mand text; subj text; r record; got text;
BEGIN
  SELECT x.tok,x.mand,x.subj INTO tok,mand,subj FROM (VALUES
    ('own','1','m-own','own'),('ast','2','m-ast','ast'),('l1','3','m-l1','lead1'),('l2','4','m-l2','lead2'),('own2','5','m-own2','own2')) x(w,tok,mand,subj) WHERE x.w=who;
  PERFORM set_config('ayn.subject',subj,false); PERFORM set_config('ayn.session_token',repeat(tok,64),false); PERFORM set_config('ayn.mandate',mand,false);
  SELECT * INTO r FROM ayn_office.staging_change_canvassing(ws,'aaaaaaaa-0000-4000-8000-000000000001'::uuid,area,unit,
     ('bbbbbbbb-0000-4000-8000-'||lpad(req::text,12,'0'))::uuid,st,hh,note,exp);
  got:=r.status||':'||coalesce(r.version::text,'-');
  INSERT INTO t.out(label,got,want) VALUES(label,got,want);
END $$;
GRANT EXECUTE ON FUNCTION t.go TO ayn_staging_iam_agenda;
SET ROLE ayn_staging_iam_agenda;
\o /dev/null
SELECT t.go('create staf by event lead','l1','31.71.01','RW 03',1,'staf',25,NULL,0,'recorded:1');
SELECT t.go('replay same request','l1','31.71.01','RW 03',1,'staf',25,NULL,0,'replayed:1');
SELECT t.go('same request different body','l1','31.71.01','RW 03',1,'staf',30,NULL,0,'conflict:-');
SELECT t.go('same request different status','l1','31.71.01','RW 03',1,'siap_pimpinan',NULL,NULL,1,'conflict:-');
SELECT t.go('stale expected version','l1','31.71.01','RW 03',2,'siap_pimpinan',NULL,NULL,0,'conflict:1');
SELECT t.go('skip step belum->siap','l1','31.71.01','RW 04',3,'siap_pimpinan',10,NULL,0,'invalid_request:-');
SELECT t.go('households 0 leaving belum','l1','31.71.01','RW 05',4,'staf',0,NULL,0,'invalid_request:-');
SELECT t.go('four-eyes: same subject cannot advance','l1','31.71.01','RW 03',5,'siap_pimpinan',NULL,NULL,1,'forbidden:-');
SELECT t.go('other actor advances to siap','own','31.71.01','RW 03',6,'siap_pimpinan',NULL,NULL,1,'recorded:2');
SELECT t.go('event lead cannot mark dikunjungi','l1','31.71.01','RW 03',7,'dikunjungi',NULL,NULL,2,'forbidden:-');
SELECT t.go('owner who made last step cannot mark dikunjungi (four-eyes)','own','31.71.01','RW 03',8,'dikunjungi',NULL,NULL,2,'forbidden:-');
SELECT t.go('rollback needs note','own','31.71.01','RW 03',9,'staf',NULL,NULL,2,'invalid_request:-');
SELECT t.go('rollback with note','own','31.71.01','RW 03',10,'staf',NULL,'salah input',2,'recorded:3');
SELECT t.go('lead of other event cannot write','l2','31.71.01','RW 03',11,'siap_pimpinan',NULL,NULL,3,'not_found:-');
SELECT t.go('other workspace owner cannot write','own2','31.71.01','RW 03',12,'siap_pimpinan',NULL,NULL,3,'not_found:-');
SELECT t.go('bad area code (address-like)','own','Jl. Mawar 3','RW 03',13,'staf',5,NULL,0,'invalid_request:-');
SELECT t.go('note too long','own','31.71.02','RW 01',14,'staf',5,repeat('x',121),0,'invalid_request:-');
SELECT t.go('unknown status','own','31.71.02','RW 01',15,'menang',5,NULL,0,'invalid_request:-');
SELECT t.go('unknown campaign workspace','own','31.71.02','RW 01',16,'staf',5,NULL,0,'not_found:-','nope');
SELECT t.go('owner creates second unit','own','31.71.02','RW 01',17,'staf',12,NULL,0,'recorded:1');
SELECT t.go('assistant advances other subject','ast','31.71.02','RW 01',18,'siap_pimpinan',NULL,NULL,1,'recorded:2');
SELECT t.go('owner marks dikunjungi (different subject)','own','31.71.02','RW 01',19,'dikunjungi',NULL,NULL,2,'recorded:3');
SELECT t.go('third unit: assistant records','ast','31.71.02','RW 02',20,'staf',8,NULL,0,'recorded:1');
SELECT t.go('third unit: owner reviews','own','31.71.02','RW 02',21,'siap_pimpinan',NULL,NULL,1,'recorded:2');
SELECT t.go('assistant marks dikunjungi (different subject)','ast','31.71.02','RW 02',22,'dikunjungi',NULL,NULL,2,'recorded:3');
\o
-- read side
DO $$ DECLARE n int; BEGIN
  PERFORM set_config('ayn.subject','lead1',false); PERFORM set_config('ayn.session_token',repeat('3',64),false); PERFORM set_config('ayn.mandate','m-l1',false);
  SELECT count(*) INTO n FROM ayn_office.campaign_canvassing_events; INSERT INTO t.out(label,got,want) VALUES('lead sees own campaign events',n::text,'9');
  SELECT count(*) INTO n FROM ayn_office.campaign_canvassing_current; INSERT INTO t.out(label,got,want) VALUES('current view has 3 units',n::text,'3');
  PERFORM set_config('ayn.subject','lead2',false); PERFORM set_config('ayn.session_token',repeat('4',64),false); PERFORM set_config('ayn.mandate','m-l2',false);
  SELECT count(*) INTO n FROM ayn_office.campaign_canvassing_events; INSERT INTO t.out(label,got,want) VALUES('other event lead sees 0',n::text,'0');
  PERFORM set_config('ayn.subject','own2',false); PERFORM set_config('ayn.session_token',repeat('5',64),false); PERFORM set_config('ayn.mandate','m-own2',false);
  SELECT count(*) INTO n FROM ayn_office.campaign_canvassing_events; INSERT INTO t.out(label,got,want) VALUES('other workspace owner sees 0',n::text,'0');
END $$;
-- privilege / immutability probes
DO $$ DECLARE ok boolean; BEGIN
  BEGIN INSERT INTO ayn_office.campaign_canvassing_events(workspace_id,campaign_id,area_code,unit_label,version,request_id,actor_mandate_id,actor_subject,from_status,to_status,households)
    VALUES('w1','aaaaaaaa-0000-4000-8000-000000000001','31.71.09','RW 1',1,gen_random_uuid(),'m-own','own','belum','staf',1); ok:=true;
  EXCEPTION WHEN insufficient_privilege THEN ok:=false; END;
  INSERT INTO t.out(label,got,want) VALUES('app role cannot INSERT directly',ok::text,'false');
  BEGIN PERFORM actor_subject FROM ayn_office.campaign_canvassing_events; ok:=true;
  EXCEPTION WHEN insufficient_privilege THEN ok:=false; END;
  INSERT INTO t.out(label,got,want) VALUES('actor_subject column not readable',ok::text,'false');
  BEGIN UPDATE ayn_office.campaign_canvassing_events SET households=1; ok:=true;
  EXCEPTION WHEN insufficient_privilege THEN ok:=false; END;
  INSERT INTO t.out(label,got,want) VALUES('app role cannot UPDATE',ok::text,'false');
END $$;
RESET ROLE;
-- append-only trigger fires even for the table owner / superuser harness
DO $$ DECLARE ok boolean; BEGIN
  BEGIN UPDATE ayn_office.campaign_canvassing_events SET households=1; ok:=true; EXCEPTION WHEN insufficient_privilege THEN ok:=false; END;
  INSERT INTO t.out(label,got,want) VALUES('owner UPDATE blocked by trigger',ok::text,'false');
  BEGIN DELETE FROM ayn_office.campaign_canvassing_events; ok:=true; EXCEPTION WHEN insufficient_privilege THEN ok:=false; END;
  INSERT INTO t.out(label,got,want) VALUES('owner DELETE blocked by trigger',ok::text,'false');
  BEGIN TRUNCATE ayn_office.campaign_canvassing_events; ok:=true; EXCEPTION WHEN insufficient_privilege THEN ok:=false; END;
  INSERT INTO t.out(label,got,want) VALUES('owner TRUNCATE blocked by trigger',ok::text,'false');
END $$;
SELECT n,label,got,want,CASE WHEN got=want THEN 'PASS' ELSE 'FAIL' END AS result FROM t.out ORDER BY n;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM t.out WHERE got<>want) THEN RAISE EXCEPTION 'canvassing proposal check FAILED'; END IF; END $$;
