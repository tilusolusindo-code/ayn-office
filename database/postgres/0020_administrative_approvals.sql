BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE approval_requests (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'administrative' CHECK (source='administrative'),
  requester_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  reviewer_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  description TEXT NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 2000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','withdrawn')),
  decision_note TEXT NOT NULL DEFAULT '' CHECK (length(decision_note)<=1000),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version>=1),
  updated_by_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  CHECK (requester_mandate_id<>reviewer_mandate_id),
  CHECK (status<>'rejected' OR length(btrim(decision_note))>0)
);
CREATE INDEX approval_requester_page ON approval_requests(requester_mandate_id,created_at DESC,id DESC);
CREATE INDEX approval_reviewer_page ON approval_requests(reviewer_mandate_id,created_at DESC,id DESC);

CREATE VIEW active_approval_routes WITH (security_invoker=true) AS
SELECT child.id AS requester_id,parent.id AS reviewer_id
FROM active_mandates child JOIN active_mandates parent ON child.parent_id=parent.id
WHERE child.subject<>parent.subject;

CREATE TABLE approval_audit (
  request_id TEXT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  previous_status TEXT,
  status TEXT NOT NULL,
  occurred_at BIGINT NOT NULL,
  PRIMARY KEY(request_id,version)
);
CREATE TABLE approval_notifications (
  id TEXT PRIMARY KEY DEFAULT ('a'||replace(pg_catalog.gen_random_uuid()::text,'-','')),
  request_id TEXT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  recipient_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  recipient_subject TEXT NOT NULL REFERENCES identities(subject),
  kind TEXT NOT NULL CHECK (kind IN ('approval_requested','approval_approved','approval_rejected','approval_withdrawn')),
  created_at BIGINT NOT NULL,
  read_at BIGINT,
  UNIQUE(request_id,version,recipient_mandate_id)
);
CREATE INDEX approval_notifications_recipient ON approval_notifications(recipient_subject,created_at DESC,id DESC);

CREATE FUNCTION record_approval_request() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,ayn_office AS $$
BEGIN
  INSERT INTO approval_audit VALUES(NEW.id,NEW.version,NEW.updated_by_mandate_id,
    CASE WHEN TG_OP='UPDATE' THEN OLD.status END,NEW.status,NEW.updated_at);
  INSERT INTO approval_notifications(request_id,version,recipient_mandate_id,recipient_subject,kind,created_at)
  SELECT NEW.id,NEW.version,recipient.id,recipient.subject,
    CASE NEW.status WHEN 'pending' THEN 'approval_requested' WHEN 'approved' THEN 'approval_approved'
      WHEN 'rejected' THEN 'approval_rejected' WHEN 'withdrawn' THEN 'approval_withdrawn' END,NEW.updated_at
  FROM active_approval_routes route
  JOIN active_mandates recipient ON recipient.id=CASE WHEN NEW.status IN ('pending','withdrawn')
    THEN NEW.reviewer_mandate_id ELSE NEW.requester_mandate_id END
  WHERE route.requester_id=NEW.requester_mandate_id AND route.reviewer_id=NEW.reviewer_mandate_id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER record_approval_created AFTER INSERT ON approval_requests
  FOR EACH ROW EXECUTE FUNCTION record_approval_request();
CREATE TRIGGER record_approval_decided AFTER UPDATE OF status ON approval_requests
  FOR EACH ROW WHEN (OLD.status<>NEW.status) EXECUTE FUNCTION record_approval_request();

CREATE VIEW visible_approval_notifications WITH (security_invoker=true) AS
SELECT n.id,n.recipient_subject,n.kind,n.created_at,n.read_at,m.workspace_id,m.event_id,m.division_id,r.title AS approval_title
FROM approval_notifications n JOIN approval_requests r ON r.id=n.request_id
JOIN active_approval_routes route ON route.requester_id=r.requester_mandate_id AND route.reviewer_id=r.reviewer_mandate_id
JOIN active_mandates m ON m.id=r.requester_mandate_id
JOIN active_mandates recipient ON recipient.id=n.recipient_mandate_id AND recipient.subject=n.recipient_subject
WHERE recipient.id=CASE WHEN n.kind IN ('approval_requested','approval_withdrawn')
  THEN r.reviewer_mandate_id ELSE r.requester_mandate_id END;

ALTER TABLE approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON approval_requests,approval_audit,approval_notifications,active_approval_routes,visible_approval_notifications FROM PUBLIC;
REVOKE ALL ON FUNCTION record_approval_request() FROM PUBLIC;
COMMIT;
