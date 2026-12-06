import {assignWebsiteOrders} from './website-assignment';
import {atlasRead,normalizeStocks} from '../app/atlas-stock';
import {normalizeEmail} from '../app/rules';
import {auditActor} from './audit-context';
import {createOrder} from './create-order';
import {reconcileWebsiteDuplicates} from './phone-orders';
import {getSqlite} from './sqlite';
import {matchWebsiteParcel} from './youcan-parcel';
import {storeId} from './youcan';

let started=false;

export function startWebsiteAutoDispatch(){
 if(started||!storeId()||!process.env.ATLAS_API_KEY||!process.env.OWNER_EMAIL)return;
 started=true;
 const tick=async()=>{
  try{await auditActor.run('system:website-auto-dispatch',dispatchWebsiteOrders);}
  catch{console.warn('[website-auto-dispatch] Batch paused.');}
  finally{setTimeout(()=>{void tick()},30000).unref();}
 };
 setTimeout(()=>{void tick()},5000).unref();
}

async function dispatchWebsiteOrders(){
 const db=getSqlite().connection,store=storeId(),now=new Date().toISOString();
 const config=db.prepare('SELECT enabled_since FROM website_auto_dispatch WHERE store_id=?').get(store);
 if(!config||!db.prepare('SELECT 1 FROM youcan_connections WHERE store_id=? AND expires_at>?').get(store,Date.now()))return;
 const enabledSince=String(config.enabled_since);
 reconcileWebsiteDuplicates(db,store);assignWebsiteOrders(db,store);
 const rows=db.prepare(`
  SELECT y.*, m.name AS assignee_name, m.active AS assignee_active, m.deleted_at AS assignee_deleted, m.work_channel AS assignee_channel
  FROM youcan_orders y LEFT JOIN members m ON m.email=y.assigned_email
  WHERE y.store_id=? AND y.received_at>=? AND y.hydrated=1 AND y.review_status='new'
   AND y.duplicate_of IS NULL AND y.deleted_at IS NULL AND y.local_order_id IS NULL
   AND y.prepared_payload IS NULL AND COALESCE(y.auto_dispatch_retry_at,'')<=?
   AND json_extract(y.payload,'$.blocked')=0 AND json_extract(y.payload,'$.currency')='MAD'
  ORDER BY y.received_at LIMIT 5
 `).all(store,enabledSince,now);
 if(!rows.length)return;
 const key=process.env.ATLAS_API_KEY!;
 const [rawStocks,cities,stores]=await Promise.all([atlasRead(key,'/stocks'),atlasRead(key,'/cities'),atlasRead(key,'/stores')]);
 const stocks=normalizeStocks(rawStocks);
 for(const row of rows){
  if(!db.prepare(`
   UPDATE youcan_orders SET auto_dispatch_retry_at=?
   WHERE id=? AND source_updated_at=? AND COALESCE(auto_dispatch_retry_at,'')<=?
    AND local_order_id IS NULL AND review_status='new' AND deleted_at IS NULL
    AND EXISTS(SELECT 1 FROM website_auto_dispatch WHERE store_id=? AND enabled_since=?)
  `).run(new Date(Date.now()+900000).toISOString(),row.id,row.source_updated_at,now,store,enabledSince).changes)continue;
  if(row.assigned_email&&(!row.assignee_active||row.assignee_deleted||row.assignee_channel!=='website'))continue;
  let payload:ReturnType<typeof matchWebsiteParcel>;
  try{
   payload=matchWebsiteParcel(JSON.parse(String(row.payload)),stocks,cities,stores);
  }catch{continue;}
  payload.note=('YouCan #'+row.reference+' · '+payload.note).slice(0,1000);
  const actor=row.assigned_email
   ?{role:'agent' as const,displayName:String(row.assignee_name),email:normalizeEmail(String(row.assigned_email))}
   :{role:'admin' as const,displayName:'FastLivraison',email:normalizeEmail(process.env.OWNER_EMAIL!)};
  // The normal creation path validates stock, phone, address and price, and
  // reserves the order and records confirmation in the same transaction.
  await createOrder({websiteOrderId:row.id,expectedWebsiteSourceAt:row.source_updated_at,payload},actor,{enabledSince,assignedEmail:row.assigned_email});
 }
}
