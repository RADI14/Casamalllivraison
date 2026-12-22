CREATE TABLE ecommerce_pages (
 id TEXT PRIMARY KEY,
 draft TEXT NOT NULL,
 published TEXT,
 published_shop TEXT,
 published_slug TEXT,
 published_domain TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(published_shop,published_slug)
);
CREATE INDEX ecommerce_domain ON ecommerce_pages(published_domain);
CREATE TABLE ecommerce_assets(id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE ecommerce_orders(order_id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES ecommerce_pages(id), quantity INTEGER NOT NULL, price INTEGER NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX ecommerce_orders_page ON ecommerce_orders(page_id,created_at);
CREATE TABLE ecommerce_attempts(key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE ecommerce_events(
 id TEXT PRIMARY KEY, provider TEXT NOT NULL, pixel_id TEXT NOT NULL, token_cipher TEXT NOT NULL,
 payload TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL,
 sent_at TEXT, error TEXT
);
