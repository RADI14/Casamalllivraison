import type {DatabaseSync} from 'node:sqlite';
// Allocate each unassigned new order once; preserve confirmed orders and history.
export function assignWebsiteOrders(db:DatabaseSync,store:string){
 if(!store)return 0;
 db.exec('BEGIN IMMEDIATE');
 try{
  const agents=db.prepare("SELECT email FROM members WHERE active=1 AND deleted_at IS NULL AND work_channel='website' ORDER BY email").all().map(r=>String(r.email));
  // Release unfinished work assigned to accounts no longer handling Website.
  db.prepare("UPDATE youcan_orders SET assigned_email=NULL WHERE store_id=? AND local_order_id IS NULL AND deleted_at IS NULL AND review_status IN ('new','no_reply_1','no_reply_2','no_reply_3','no_reply_4') AND assigned_email IS NOT NULL AND NOT EXISTS(SELECT 1 FROM members WHERE email=assigned_email AND active=1 AND deleted_at IS NULL AND work_channel='website')").run(store);
  let last=String(db.prepare('SELECT last_email FROM website_assignment_cursor WHERE store_id=?').get(store)?.last_email??''), count=0;
  if(agents.length){
   const pending=db.prepare("SELECT id,prepared_payload FROM youcan_orders WHERE store_id=? AND assigned_email IS NULL AND local_order_id IS NULL AND duplicate_of IS NULL AND deleted_at IS NULL AND review_status IN ('new','no_reply_1','no_reply_2','no_reply_3','no_reply_4') AND hydrated=1 AND COALESCE(json_extract(payload,'$.blocked'),0)=0 ORDER BY received_at,id").all(store);
   for(const row of pending){const eligible=store==='fastlivraison-native'?agents.filter(email=>row.prepared_payload&&db.prepare('SELECT 1 FROM member_products WHERE member_email=? AND stock_id=?').get(email,JSON.parse(String(row.prepared_payload)).atlasStockId)):agents;if(!eligible.length)continue;const next=eligible.find(email=>email>last)??eligible[0]!;db.prepare('UPDATE youcan_orders SET assigned_email=? WHERE id=? AND assigned_email IS NULL').run(next,row.id);last=next;count++;}
   if(count)db.prepare('INSERT INTO website_assignment_cursor VALUES(?,?) ON CONFLICT(store_id) DO UPDATE SET last_email=excluded.last_email').run(store,last);
  }
  db.exec('COMMIT');return count;
 }catch(e){db.exec('ROLLBACK');throw e}
}
