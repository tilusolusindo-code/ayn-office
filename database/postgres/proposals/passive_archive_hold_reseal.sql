-- Rehearsal only; apply after proposals/passive_archive_gateway.sql. Not in the migration ledger or production ACL.
-- Adds (1) an owner-only legal-hold marker and (2) a non-destructive reseal path: the sealed copy is re-created from the
-- verified quarantine copy under a NEW sealed key. Nothing is overwritten or deleted; the old object stays as evidence.
BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

ALTER TABLE passive_archive_files
  ADD COLUMN legal_hold_at timestamptz,
  ADD COLUMN legal_hold_by text REFERENCES mandates(id),
  ADD CONSTRAINT passive_archive_hold_pair CHECK ((legal_hold_at IS NULL)=(legal_hold_by IS NULL));

ALTER TABLE passive_archive_audit DROP CONSTRAINT passive_archive_audit_action_check;
ALTER TABLE passive_archive_audit ADD CONSTRAINT passive_archive_audit_action_check CHECK(action IN
  ('quarantined','sealed','blocked','failed','preview','download','integrity_failed','hold','release','resealed'));

-- Same as the gateway proposal, plus a legalHold flag that only office owners can see.
CREATE OR REPLACE FUNCTION passive_archive_list(k text,p text,v bigint)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT jsonb_build_object('canUpload',a.can_write,'entries',COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'size',f.bytes,'status',f.state,'reason',f.reason,
      'policy',f.policy,'createdAt',to_char(f.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'checkedAt',to_char(f.decided_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      || CASE WHEN a.office_owner THEN jsonb_build_object('legalHold',f.legal_hold_at IS NOT NULL) ELSE '{}'::jsonb END
      ORDER BY f.created_at,f.id)
    FROM passive_archive_files f WHERE f.workspace_id=a.ws AND f.kind=k AND f.target_id=p AND f.version=v
      AND (f.state='sealed' OR a.office_owner OR f.uploader_mandate_id=a.mandate)
  ),'[]'::jsonb)) FROM passive_archive_scope(k,p,v) a
$$;

CREATE FUNCTION passive_archive_set_hold(k text,p text,v bigint,attachment uuid,hold boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE a record; f passive_archive_files%ROWTYPE;
BEGIN
  IF hold IS NULL THEN RETURN false; END IF;
  SELECT * INTO a FROM passive_archive_scope(k,p,v);
  IF NOT FOUND OR NOT a.office_owner THEN RETURN false; END IF;
  SELECT * INTO f FROM passive_archive_files x WHERE x.workspace_id=a.ws AND x.kind=k AND x.target_id=p
    AND x.version=v AND x.id=attachment FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT EXISTS(SELECT 1 FROM passive_archive_scope(k,p,v) s WHERE s.office_owner) THEN RETURN false; END IF;
  IF (f.legal_hold_at IS NOT NULL)=hold THEN RETURN true; END IF; -- idempotent: no duplicate audit
  UPDATE passive_archive_files x SET legal_hold_at=CASE WHEN hold THEN clock_timestamp() END,
    legal_hold_by=CASE WHEN hold THEN a.mandate END
    WHERE x.workspace_id=a.ws AND x.kind=k AND x.target_id=p AND x.version=v AND x.id=attachment;
  INSERT INTO passive_archive_audit(workspace_id,kind,target_id,version,attachment_id,actor_mandate_id,action)
    VALUES(a.ws,k,p,v,attachment,a.mandate,CASE WHEN hold THEN 'hold' ELSE 'release' END);
  RETURN true;
END;
$$;

-- Owner-only. Returns the evidence needed to re-create the sealed copy, or nothing when the entry cannot be resealed.
CREATE FUNCTION passive_archive_reseal_begin(k text,p text,v bigint,attachment uuid)
RETURNS TABLE("quarantineKey" text,"oldSealedKey" text,"newSealedKey" text,name text,size int,digest text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
  SELECT f.quarantine_key,f.sealed_key,'gate-sealed/'||gen_random_uuid()::text,f.name,f.bytes,f.sha256
  FROM passive_archive_scope(k,p,v) a
  JOIN passive_archive_files f ON f.workspace_id=a.ws AND f.kind=k AND f.target_id=p AND f.version=v AND f.id=attachment
  WHERE a.office_owner AND f.policy='ayn-passive-text-v1'
    AND (f.state='sealed' OR (f.state='failed' AND f.reason IN ('integrity','storage')))
$$;

CREATE FUNCTION passive_archive_reseal_commit(k text,p text,v bigint,attachment uuid,old_key text,new_key text,digest text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office,pg_temp AS $$
DECLARE a record;
BEGIN
  IF new_key IS NULL OR new_key !~ '^gate-sealed/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' OR new_key=old_key THEN RETURN false; END IF;
  SELECT * INTO a FROM passive_archive_scope(k,p,v);
  IF NOT FOUND OR NOT a.office_owner THEN RETURN false; END IF;
  PERFORM 1 FROM passive_archive_files f WHERE f.workspace_id=a.ws AND f.kind=k AND f.target_id=p AND f.version=v
    AND f.id=attachment AND f.sealed_key=old_key AND f.sha256=digest AND f.policy='ayn-passive-text-v1'
    AND (f.state='sealed' OR (f.state='failed' AND f.reason IN ('integrity','storage'))) FOR UPDATE OF f;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM passive_archive_scope(k,p,v) s WHERE s.office_owner) THEN RETURN false; END IF;
  UPDATE passive_archive_files f SET sealed_key=new_key,state='sealed',reason=NULL,decided_at=clock_timestamp()
    WHERE f.workspace_id=a.ws AND f.kind=k AND f.target_id=p AND f.version=v AND f.id=attachment;
  INSERT INTO passive_archive_audit(workspace_id,kind,target_id,version,attachment_id,actor_mandate_id,action)
    VALUES(a.ws,k,p,v,attachment,a.mandate,'resealed');
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION passive_archive_list(text,text,bigint),passive_archive_set_hold(text,text,bigint,uuid,boolean),
  passive_archive_reseal_begin(text,text,bigint,uuid),
  passive_archive_reseal_commit(text,text,bigint,uuid,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION passive_archive_list(text,text,bigint),passive_archive_set_hold(text,text,bigint,uuid,boolean),
  passive_archive_reseal_begin(text,text,bigint,uuid),
  passive_archive_reseal_commit(text,text,bigint,uuid,text,text,text) TO ayn_staging_iam_agenda;
COMMIT;
