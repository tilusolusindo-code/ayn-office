BEGIN;
SET LOCAL search_path=ayn_office,pg_catalog;

CREATE TABLE commerce_demo_gifts (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  credits INTEGER NOT NULL CHECK (credits IN (25,50,100)),
  remaining INTEGER NOT NULL CHECK (remaining BETWEEN 0 AND credits),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at BIGINT NOT NULL DEFAULT epoch_seconds(),
  PRIMARY KEY(workspace_id,id)
);

CREATE TABLE commerce_demo_orders (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  gift_id TEXT,
  items_json JSONB NOT NULL CHECK (jsonb_typeof(items_json)='array'),
  total INTEGER NOT NULL CHECK (total BETWEEN 1 AND 400),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at BIGINT NOT NULL DEFAULT epoch_seconds(),
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,gift_id) REFERENCES commerce_demo_gifts(workspace_id,id)
);

CREATE INDEX commerce_demo_gift_redemptions ON commerce_demo_orders(workspace_id,gift_id) WHERE gift_id IS NOT NULL;
CREATE INDEX commerce_demo_latest_cards ON commerce_demo_gifts(workspace_id,created_at DESC,id DESC);
CREATE INDEX commerce_demo_latest_orders ON commerce_demo_orders(workspace_id,created_at DESC,id DESC);

ALTER TABLE commerce_demo_gifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE commerce_demo_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON commerce_demo_gifts,commerce_demo_orders FROM PUBLIC;
GRANT SELECT,INSERT (workspace_id,id,credits,remaining,actor_mandate_id) ON commerce_demo_gifts TO ayn_staging_iam_agenda;
GRANT SELECT,INSERT (workspace_id,id,gift_id,items_json,total,actor_mandate_id) ON commerce_demo_orders TO ayn_staging_iam_agenda;

CREATE POLICY commerce_gift_read ON commerce_demo_gifts FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=commerce_demo_gifts.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL));
CREATE POLICY commerce_gift_issue ON commerce_demo_gifts FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (remaining=credits AND EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=commerce_demo_gifts.workspace_id
    AND a.id=actor_mandate_id AND a.role='owner' AND a.event_id IS NULL AND a.division_id IS NULL));
CREATE POLICY commerce_order_read ON commerce_demo_orders FOR SELECT TO ayn_staging_iam_agenda
  USING (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=commerce_demo_orders.workspace_id
    AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL));
CREATE POLICY commerce_order_create ON commerce_demo_orders FOR INSERT TO ayn_staging_iam_agenda
  WITH CHECK (EXISTS(SELECT 1 FROM staging_actor() a WHERE a.workspace_id=commerce_demo_orders.workspace_id
    AND a.id=actor_mandate_id AND a.role IN ('owner','assistant') AND a.event_id IS NULL AND a.division_id IS NULL));

-- AFTER INSERT means an idempotent ON CONFLICT retry cannot debit the gift twice.
-- The conditional update takes the row lock and commits or rolls back with the order.
CREATE FUNCTION commerce_demo_debit_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,ayn_office AS $$
DECLARE basket jsonb;
DECLARE expected_price integer;
DECLARE calculated integer:=0;
DECLARE sku text;
DECLARE seen text[]:='{}';
BEGIN
  IF jsonb_array_length(NEW.items_json) NOT BETWEEN 1 AND 3 THEN
    RAISE EXCEPTION 'invalid synthetic basket' USING ERRCODE='23514';
  END IF;
  FOR basket IN SELECT value FROM jsonb_array_elements(NEW.items_json) LOOP
    sku:=basket->>'sku';
    expected_price:=CASE sku WHEN 'badge' THEN 15 WHEN 'booklet' THEN 25 WHEN 'workshop' THEN 40 END;
    IF expected_price IS NULL OR sku=ANY(seen)
      OR jsonb_typeof(basket->'quantity') IS DISTINCT FROM 'number'
      OR COALESCE(basket->>'quantity','') !~ '^[1-5]$'
      OR jsonb_typeof(basket->'unitCredits') IS DISTINCT FROM 'number'
      OR basket->>'unitCredits' IS DISTINCT FROM expected_price::text THEN
      RAISE EXCEPTION 'invalid synthetic basket' USING ERRCODE='23514';
    END IF;
    seen:=array_append(seen,sku);
    calculated:=calculated+expected_price*(basket->>'quantity')::integer;
  END LOOP;
  IF calculated<>NEW.total THEN
    RAISE EXCEPTION 'invalid synthetic basket total' USING ERRCODE='23514';
  END IF;

  IF NEW.gift_id IS NOT NULL THEN
    UPDATE commerce_demo_gifts SET remaining=remaining-NEW.total
      WHERE workspace_id=NEW.workspace_id AND id=NEW.gift_id AND remaining>=NEW.total;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'synthetic gift unavailable' USING ERRCODE='PZ001';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION commerce_demo_debit_order() FROM PUBLIC;
CREATE TRIGGER commerce_demo_debit_order AFTER INSERT ON commerce_demo_orders
  FOR EACH ROW EXECUTE FUNCTION commerce_demo_debit_order();

COMMIT;
