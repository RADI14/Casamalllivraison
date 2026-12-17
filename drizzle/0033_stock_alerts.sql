CREATE TABLE atlas_stock_snapshots (
  scope TEXT NOT NULL,
  stock_id TEXT NOT NULL,
  name TEXT NOT NULL,
  available INTEGER NOT NULL,
  observed_at INTEGER NOT NULL,
  PRIMARY KEY (scope, stock_id)
);

CREATE TABLE atlas_stock_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scope TEXT NOT NULL,
  stock_id TEXT NOT NULL,
  name TEXT NOT NULL,
  previous INTEGER NOT NULL,
  available INTEGER NOT NULL,
  retry_at INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX atlas_stock_alerts_stock_id ON atlas_stock_alerts (scope, stock_id, id);

CREATE TRIGGER atlas_stock_enqueue_alert
AFTER UPDATE OF available ON atlas_stock_snapshots
WHEN OLD.available <> NEW.available
BEGIN
  INSERT INTO atlas_stock_alerts (scope, stock_id, name, previous, available)
  VALUES (NEW.scope, NEW.stock_id, NEW.name, OLD.available, NEW.available);
END;
