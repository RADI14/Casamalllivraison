-- No historical orders are removed or modified by this migration.
CREATE TABLE atlas_send_attempts (
 order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
 attempted_at TEXT NOT NULL
);
-- A pre-upgrade interrupted send may already have created an Atlas parcel.
INSERT INTO atlas_send_attempts(order_id,attempted_at)
SELECT id,updated_at FROM orders WHERE tracking IS NULL AND
 (status='sending' OR (status='error' AND substr(COALESCE(error,''),1,15) NOT IN ('Atlas (HTTP 400','Atlas (HTTP 401','Atlas (HTTP 403','Atlas (HTTP 404','Atlas (HTTP 405','Atlas (HTTP 422','Atlas (HTTP 429')));
CREATE TABLE order_duplicate_edit_reservations (
 order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
 payload TEXT NOT NULL,
 token TEXT NOT NULL
);
CREATE INDEX youcan_local_order_guard ON youcan_orders(local_order_id);
