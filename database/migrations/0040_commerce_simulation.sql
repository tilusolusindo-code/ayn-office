CREATE TABLE commerce_demo_gifts (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  credits INTEGER NOT NULL CHECK (credits IN (25,50,100)),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,id)
) STRICT;

CREATE TABLE commerce_demo_orders (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  id TEXT NOT NULL,
  gift_id TEXT,
  items_json TEXT NOT NULL CHECK (json_valid(items_json)),
  total INTEGER NOT NULL CHECK(total BETWEEN 1 AND 400),
  actor_mandate_id TEXT NOT NULL REFERENCES mandates(id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(workspace_id,id),
  FOREIGN KEY(workspace_id,gift_id) REFERENCES commerce_demo_gifts(workspace_id,id)
) STRICT;

CREATE INDEX commerce_demo_gift_redemptions ON commerce_demo_orders(workspace_id,gift_id) WHERE gift_id IS NOT NULL;

CREATE INDEX commerce_demo_latest_cards ON commerce_demo_gifts(workspace_id,created_at DESC,id DESC);

CREATE INDEX commerce_demo_latest_orders ON commerce_demo_orders(workspace_id,created_at DESC,id DESC);

CREATE TRIGGER commerce_demo_require_balance BEFORE INSERT ON commerce_demo_orders
WHEN NEW.gift_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM commerce_demo_gifts g WHERE g.workspace_id=NEW.workspace_id AND g.id=NEW.gift_id
    AND g.credits-COALESCE((SELECT sum(o.total) FROM commerce_demo_orders o
      WHERE o.workspace_id=g.workspace_id AND o.gift_id=g.id),0)>=NEW.total
)
BEGIN
  SELECT RAISE(IGNORE);
END;
