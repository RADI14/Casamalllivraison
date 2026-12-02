CREATE TABLE website_auto_dispatch (
 store_id TEXT PRIMARY KEY,
 enabled_since TEXT NOT NULL
);
ALTER TABLE youcan_orders ADD COLUMN auto_dispatch_retry_at TEXT;
