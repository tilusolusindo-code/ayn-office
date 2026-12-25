-- Passive archive gateway (TXT only). Numbered migration; NOT applied to staging and NOT enabled until the owner approves switching attachments (flag passiveArchiveGateway). Not in the production ACL.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE passive_archive_files (
  workspace_id text NOT NULL REFERENCES workspaces(id),
  kind text NOT NULL CHECK(kind IN ('document','report')),
  target_id text NOT NULL,
  version bigint NOT NULL CHECK(version BETWEEN 1 AND 9007199254740991),
  id uuid NOT NULL,
  uploader_mandate_id text NOT NULL REFERENCES mandates(id),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
  claimed_type text NOT NULL CHECK(length(claimed_type)<=100),
  bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 65536),
  sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
  quarantine_key text NOT NULL UNIQUE DEFAULT ('gate-quarantine/'||gen_random_uuid()::text),
  sealed_key text NOT NULL UNIQUE DEFAULT ('gate-sealed/'||gen_random_uuid()::text),
  policy text NOT NULL DEFAULT 'ayn-passive-text-v1' CHECK (policy='ayn-passive-text-v1'),
  state text NOT NULL DEFAULT 'quarantined' CHECK(state IN ('quarantined','sealed','blocked','failed')),
  reason text CHECK(reason IN ('invalid_name','invalid_mime','invalid_size','invalid_utf8','unsafe_text','storage','integrity')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_at timestamptz,
  PRIMARY KEY(workspace_id,kind,target_id,version,id),
  CHECK ((state='quarantined' AND decided_at IS NULL AND reason IS NULL)
     OR (state='sealed' AND decided_at IS NOT NULL AND reason IS NULL)
     OR (state IN ('blocked','failed') AND decided_at IS NOT NULL AND reason IS NOT NULL))
);
CREATE INDEX passive_archive_budget ON passive_archive_files(workspace_id,created_at);
CREATE TABLE passive_archive_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id text NOT NULL,
  kind text NOT NULL,
  target_id text NOT NULL,
  version bigint NOT NULL,
  attachment_id uuid NOT NULL,
  actor_mandate_id text NOT NULL REFERENCES mandates(id),
  action text NOT NULL CHECK(action IN ('quarantined','sealed','blocked','failed','preview','download','integrity_failed')),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(workspace_id,kind,target_id,version,attachment_id)
    REFERENCES passive_archive_files(workspace_id,kind,target_id,version,id)
);
ALTER TABLE passive_archive_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE passive_archive_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON passive_archive_files,passive_archive_audit FROM PUBLIC,ayn_staging_iam_agenda;

CREATE FUNCTION passive_archive_scope(k text,p text,v bigint)
RETURNS TABLE(ws text,mandate text,office_owner boolean,can_write boolean)
LANGUAGE sql STABLE SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT a.workspace_id,a.id,a.role='owner',t.can_upload
  FROM staging_actor() a
  CROSS JOIN LATERAL staging_archive_target(a.workspace_id,k,p,v) t
  WHERE t.actor_id=a.id AND t.version=v
$$;

CREATE FUNCTION passive_archive_begin(k text,p text,v bigint,attachment uuid,filename text,media text,size_n int,digest text)
RETURNS TABLE(result text,"quarantineKey" text,"sealedKey" text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE a record; f passive_archive_files%ROWTYPE;
BEGIN
  SELECT * INTO a FROM passive_archive_scope(k,p,v) WHERE can_write;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM 1 FROM workspaces w WHERE w.id=a.ws FOR NO KEY UPDATE;
  SELECT * INTO a FROM passive_archive_scope(k,p,v) WHERE can_write;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO f FROM passive_archive_files x WHERE x.workspace_id=a.ws AND x.kind=k AND x.target_id=p AND x.version=v AND x.id=attachment;
  IF FOUND THEN
    IF f.uploader_mandate_id=a.mandate AND f.state='sealed'
      AND (f.name,f.claimed_type,f.bytes,f.sha256)=(filename,media,size_n,digest) THEN
      RETURN QUERY SELECT 'replayed'::text,NULL::text,NULL::text;
    ELSE RETURN QUERY SELECT 'conflict'::text,NULL::text,NULL::text; END IF;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM passive_archive_files x WHERE x.workspace_id=a.ws AND x.kind=k AND x.target_id=p AND x.version=v)>=32
    OR (SELECT count(*) FROM passive_archive_files x WHERE x.workspace_id=a.ws AND x.created_at>clock_timestamp()-interval '1 minute')>=10
    OR (SELECT count(*) FROM passive_archive_files x WHERE x.workspace_id=a.ws AND x.uploader_mandate_id=a.mandate
          AND x.created_at>clock_timestamp()-interval '1 minute')>=4 THEN
    RETURN QUERY SELECT 'limited'::text,NULL::text,NULL::text; RETURN;
  END IF;
  INSERT INTO passive_archive_files(workspace_id,kind,target_id,version,id,uploader_mandate_id,name,claimed_type,bytes,sha256)
    VALUES(a.ws,k,p,v,attachment,a.mandate,filename,media,size_n,digest) RETURNING * INTO f;
  INSERT INTO passive_archive_audit(workspace_id,kind,target_id,version,attachment_id,actor_mandate_id,action)
    VALUES(a.ws,k,p,v,attachment,a.mandate,'quarantined');
  RETURN QUERY SELECT 'new'::text,f.quarantine_key,f.sealed_key;
END;
$$;

CREATE FUNCTION passive_archive_decide(k text,p text,v bigint,attachment uuid,digest text,decision text,denial text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE a record;
BEGIN
  IF decision IS NULL OR decision NOT IN ('sealed','blocked','failed') THEN RETURN false; END IF;
  SELECT * INTO a FROM passive_archive_scope(k,p,v) WHERE can_write;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM workspaces w WHERE w.id=a.ws FOR UPDATE;
  IF k='report' THEN
    PERFORM 1 FROM pora_event_reports r WHERE r.workspace_id=a.ws AND r.event_id=p AND r.version=v FOR NO KEY UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  SELECT * INTO a FROM passive_archive_scope(k,p,v) WHERE can_write;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE passive_archive_files f SET state=decision,reason=denial,decided_at=clock_timestamp()
  WHERE f.workspace_id=a.ws AND f.kind=k AND f.target_id=p AND f.version=v AND f.id=attachment
    AND f.uploader_mandate_id=a.mandate AND f.state='quarantined' AND f.sha256=digest
    AND f.created_at>clock_timestamp()-interval '2 minutes';
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO passive_archive_audit(workspace_id,kind,target_id,version,attachment_id,actor_mandate_id,action)
    VALUES(a.ws,k,p,v,attachment,a.mandate,decision);
  RETURN true;
END;
$$;

CREATE FUNCTION passive_archive_list(k text,p text,v bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT jsonb_build_object('canUpload',a.can_write,'entries',COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'size',f.bytes,'status',f.state,'reason',f.reason,
      'policy',f.policy,'createdAt',to_char(f.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'checkedAt',to_char(f.decided_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ORDER BY f.created_at,f.id)
    FROM passive_archive_files f WHERE f.workspace_id=a.ws AND f.kind=k AND f.target_id=p AND f.version=v
      AND (f.state='sealed' OR a.office_owner OR f.uploader_mandate_id=a.mandate)
  ),'[]'::jsonb)) FROM passive_archive_scope(k,p,v) a
$$;

CREATE FUNCTION passive_archive_get(k text,p text,v bigint,attachment uuid)
RETURNS TABLE("sealedKey" text,name text,size int,digest text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT f.sealed_key,f.name,f.bytes,f.sha256 FROM passive_archive_scope(k,p,v) a
  JOIN passive_archive_files f ON f.workspace_id=a.ws AND f.kind=k AND f.target_id=p AND f.version=v AND f.id=attachment
  WHERE f.state='sealed' AND f.policy='ayn-passive-text-v1'
$$;

CREATE FUNCTION passive_archive_record_read(k text,p text,v bigint,attachment uuid,object_key text,digest text,read_mode text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE a record;
BEGIN
  IF read_mode IS NULL OR read_mode NOT IN ('preview','download','integrity_failed') THEN RETURN false; END IF;
  SELECT * INTO a FROM passive_archive_scope(k,p,v);
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM passive_archive_files f WHERE f.workspace_id=a.ws AND f.kind=k AND f.target_id=p
    AND f.version=v AND f.id=attachment AND f.state='sealed' AND f.policy='ayn-passive-text-v1'
    AND f.sealed_key=object_key AND f.sha256=digest FOR UPDATE OF f;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM passive_archive_scope(k,p,v)) THEN RETURN false; END IF;
  IF read_mode='integrity_failed' THEN
    UPDATE passive_archive_files f SET state='failed',reason='integrity',decided_at=clock_timestamp()
      WHERE f.workspace_id=a.ws AND f.kind=k AND f.target_id=p AND f.version=v AND f.id=attachment;
  END IF;
  INSERT INTO passive_archive_audit(workspace_id,kind,target_id,version,attachment_id,actor_mandate_id,action)
    VALUES(a.ws,k,p,v,attachment,a.mandate,read_mode);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION passive_archive_scope(text,text,bigint),passive_archive_begin(text,text,bigint,uuid,text,text,int,text),
  passive_archive_decide(text,text,bigint,uuid,text,text,text),passive_archive_list(text,text,bigint),
  passive_archive_get(text,text,bigint,uuid),passive_archive_record_read(text,text,bigint,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION passive_archive_begin(text,text,bigint,uuid,text,text,int,text),
  passive_archive_decide(text,text,bigint,uuid,text,text,text),passive_archive_list(text,text,bigint),
  passive_archive_get(text,text,bigint,uuid),passive_archive_record_read(text,text,bigint,uuid,text,text,text) TO ayn_staging_iam_agenda;
COMMIT;
