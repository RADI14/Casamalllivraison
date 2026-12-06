ALTER TABLE members ADD COLUMN work_channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK(work_channel IN ('whatsapp','website'));
UPDATE members SET work_channel='website' WHERE email IN (SELECT assigned_email FROM youcan_orders WHERE assigned_email IS NOT NULL AND local_order_id IS NULL AND deleted_at IS NULL AND review_status!='cancelled');
CREATE TABLE website_assignment_cursor(store_id TEXT PRIMARY KEY,last_email TEXT NOT NULL);
