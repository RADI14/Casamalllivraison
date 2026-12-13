CREATE TABLE IF NOT EXISTS wy_records(kind TEXT NOT NULL,ref TEXT NOT NULL,name TEXT NOT NULL,units INTEGER NOT NULL,issued TEXT NOT NULL,paid TEXT NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(kind,ref));
CREATE TABLE stock_gains(id INTEGER PRIMARY KEY,scope TEXT NOT NULL,sku TEXT NOT NULL,name TEXT NOT NULL,before_qty INTEGER NOT NULL,after_qty INTEGER NOT NULL,observed INTEGER NOT NULL,CHECK(after_qty>before_qty));
CREATE INDEX stock_gains_scope ON stock_gains(scope,id DESC);
CREATE TABLE atlas_last_quantity(scope TEXT NOT NULL,item TEXT NOT NULL,qty INTEGER NOT NULL,PRIMARY KEY(scope,item));
INSERT OR REPLACE INTO atlas_last_quantity
 SELECT s.scope,j.value->>'stockId',j.value->>'available' FROM atlas_stock_snapshot s,json_each(s.stocks) j
 WHERE json_valid(s.stocks) AND j.value->>'stockId' IS NOT NULL AND json_type(j.value,'$.available')='integer';
CREATE TRIGGER stock_gains_atlas AFTER UPDATE OF stocks ON atlas_stock_snapshot
WHEN NEW.stocks<>OLD.stocks
BEGIN
 INSERT INTO stock_gains(scope,sku,name,before_qty,after_qty,observed)
 SELECT NEW.scope,coalesce(nullif(j.value->>'sku',''),j.value->>'stockId'),coalesce(j.value->>'name',''),coalesce(q.qty,0),j.value->>'available',NEW.updated_at
 FROM json_each(NEW.stocks) j LEFT JOIN atlas_last_quantity q ON q.scope=NEW.scope AND q.item=(j.value->>'stockId')
 WHERE json_type(j.value,'$.available')='integer' AND (j.value->>'available')>coalesce(q.qty,0)
 GROUP BY j.value->>'stockId';
 INSERT INTO atlas_last_quantity SELECT NEW.scope,j.value->>'stockId',j.value->>'available' FROM json_each(NEW.stocks) j
 WHERE json_type(j.value,'$.available')='integer' ON CONFLICT(scope,item) DO UPDATE SET qty=excluded.qty;
END;
CREATE TRIGGER stock_gains_baseline AFTER INSERT ON atlas_stock_snapshot BEGIN
 INSERT OR REPLACE INTO atlas_last_quantity SELECT NEW.scope,j.value->>'stockId',j.value->>'available' FROM json_each(NEW.stocks) j WHERE json_type(j.value,'$.available')='integer';
END;
CREATE TRIGGER stock_gain_wy_new AFTER INSERT ON wy_records WHEN NEW.kind='stock' AND NEW.units>0 BEGIN
 INSERT INTO stock_gains(scope,sku,name,before_qty,after_qty,observed) VALUES('withyou',NEW.ref,NEW.name,0,NEW.units,unixepoch('subsec')*1000);
END;
CREATE TRIGGER stock_gain_wy_edit AFTER UPDATE ON wy_records WHEN NEW.kind='stock' AND NEW.units>OLD.units BEGIN
 INSERT INTO stock_gains(scope,sku,name,before_qty,after_qty,observed) VALUES('withyou',NEW.ref,NEW.name,OLD.units,NEW.units,unixepoch('subsec')*1000);
END;