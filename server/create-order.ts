import {websiteStoreIds} from './website-stores';

import {eq} from 'drizzle-orm';
import {atlasFetch} from '../app/atlas-http';
import {localPhone} from '../app/morocco-phone';
import {upsellCommissionMultiplier} from '../app/upsell-commission';
import {orderItems} from '../app/order-items';
import {canAccessOrder,type Actor} from '../app/rules';
import {cents} from '../app/finance-rules';
import {atlasRead,normalizeStocks,stockSelection} from '../app/atlas-stock';
import {atlasParcelPayload,atlasError} from '../app/atlas-request';
import {getDb} from '../db';
import {orders,products} from '../db/schema';
import {canUseStock} from './member-products';
import {activePhoneOrder,websitePendingConflict} from './phone-orders';
import {atlasDuplicateIndex} from './atlas-duplicate-index';
import {getSqlite} from './sqlite';
import {env} from './runtime';
import {completeAtlasSend,definiteAtlasRejection,failAtlasSend,reserveAtlasSend,uncertainSendMessage} from './atlas-send-guard';

type OrderActor=Actor&{displayName:string};
const out=(data:any,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
const phoneConflict=(kind?:string)=>out(kind==='website_pending'?websitePendingConflict:{error:'This phone number already has an active order for the same product.',code:'active_phone_order'},409);

export async function createOrder(b:any,user:OrderActor,auto?:{enabledSince:string;assignedEmail:unknown}){
 const db=getDb(),reviewStatus=auto?'new':'confirmed';
 const raw=b.payload??{};let items:ReturnType<typeof orderItems>;try{items=orderItems(raw)}catch(e){return out({error:(e as Error).message},400)}const p:any=Object.fromEntries(['fullname','phone','address','cityName','cityId','storeId','product','quantity','price','note','openpackage','phone2','change','allowtry'].map(k=>[k,raw[k]]));p.openpackage=raw.openpackage===true;p.change=raw.change===true;p.allowtry=raw.allowtry===true;p.phone2=localPhone(raw.phone2);if(p.phone2&&!/^0[67]\d{8}$/.test(p.phone2))return out({error:'Invalid second phone number.'},400);for(const k of ['fullname','phone','address','cityName','product','note','cityId','storeId'])if(typeof p[k]!=='string'||p[k].length>1000)return out({error:'Champs invalides'},400);
 p.phone=localPhone(p.phone);
 if(!p.fullname.trim()||!/^0[67]\d{8}$/.test(p.phone)||p.address.replace(/\s/g,'').length<10||!p.cityName||!p.product.trim()||!Number.isInteger(p.price)||p.price<=0||p.price>1000000||!Number.isInteger(p.quantity)||p.quantity<1||p.quantity>9)return out({error:'Vérifiez le nom, le téléphone 06/07, l’adresse (10 caractères hors espaces), le produit, la quantité et le montant entier en DH.'},400);
 let siteOrder:any=null;
 if(b.websiteOrderId!==undefined){
  if(user.role==='agent'&&!getSqlite().connection.prepare("SELECT 1 FROM members WHERE email=? AND active=1 AND deleted_at IS NULL AND work_channel='website'").get(user.email))return out({error:'Accès Website non autorisé'},403);
  if(typeof b.websiteOrderId!=='string')return out({error:'Commande site invalide'},400);
  siteOrder=getSqlite().connection.prepare('SELECT * FROM youcan_orders WHERE id=? AND store_id IN (?,?)').get(b.websiteOrderId,...websiteStoreIds());
  if(!siteOrder||user.role!=='admin'&&siteOrder.assigned_email!==user.email)return out({error:'Commande site introuvable'},404);
  if(b.expectedWebsiteSourceAt!==undefined&&b.expectedWebsiteSourceAt!==siteOrder.source_updated_at)return out({error:'La commande du site a changé. Vérifiez-la de nouveau.'},409);
  if(siteOrder.deleted_at)return out({error:"Cette commande est dans la corbeille."},409);
  if(siteOrder.duplicate_of)return phoneConflict();
  if(siteOrder.review_status!==reviewStatus||auto&&siteOrder.prepared_payload)return out({error:'Confirmez la commande Website avant l’envoi à Atlas.'},409);
  if(!siteOrder.hydrated||JSON.parse(siteOrder.payload).blocked||JSON.parse(siteOrder.payload).currency!=='MAD')return out({error:'Vérifiez les informations et la devise de la commande site.'},409);
 }
 const id=siteOrder?.id??b.requestId??crypto.randomUUID(),now=new Date().toISOString();
 if(typeof id!=='string'||!(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i).test(id))return out({error:'Invalid request identifier.'},400);
 const [existing]=await db.select().from(orders).where(eq(orders.id,id));
 if(existing&&auto)return out({error:'Commande déjà préparée'},409);
 if(existing){if(existing.createdEmail!==user.email)return out({error:'Commande introuvable'},404);const saved=JSON.parse(existing.payload);if(['fullname','phone','phone2','address','cityId','storeId','quantity','price','note','openpackage','change','allowtry'].some(k=>saved[k]!==p[k])||JSON.stringify(saved.stockItems?.map(({stockId,quantity}:any)=>({stockId,quantity})))!==JSON.stringify(items))return out({error:'This order was already saved. Open its details before making changes.'},409);const sent=await transmitOrder(id,user);return out({id,...(await sent.json() as Record<string,unknown>),pending:!sent.ok},sent.ok?200:202)}
 const sql=getSqlite().connection;
 if(!p.cityId.trim())return out({error:'Select an Atlas city before saving.'},400);
 if(raw.fulfillmentMode!==undefined&&raw.fulfillmentMode!=='stock')return out({error:'Invalid parcel type.'},400);
 const key=(env as unknown as Record<string,string>).ATLAS_API_KEY;if(!key)return out({error:'Connect Atlas to load your stock.'},409);
 try{
 if(items.some(i=>!canUseStock(user,i.stockId)))return out({error:'Produit non autorisé pour ce compte.'},403);
 const available=normalizeStocks(await atlasRead(key,'/stocks',1));
 const selected=items.map(i=>({stock:stockSelection(available,i.stockId,i.quantity),quantity:i.quantity}));
 const stock=selected[0].stock;
 p.quantity=items.reduce((n,i)=>n+i.quantity,0);p.product=selected.length===1?stock.name:selected.map(i=>i.stock.name+' × '+i.quantity).join(' + ');p.stockItems=items.map((item,index)=>({...item,sku:selected[index].stock.sku,name:selected[index].stock.name}));if(selected.length===1)p.atlasSku=stock.sku;
 const locals=await db.select().from(products);const local=selected.length===1?locals.find(p=>p.sku===stock.sku):undefined;const costs=selected.map(i=>{const p=locals.find(p=>p.sku===i.stock.sku);return p?.costCents==null?null:p.costCents*i.quantity});const purchaseTotalCents=selected.length>1&&costs.every(c=>c!==null)?costs.reduce<number>((n,c)=>n+(c??0),0):null;
 const upsellSkus=new Set((getSqlite().connection.prepare('SELECT sku FROM product_commission_settings WHERE upsell=1').all() as {sku:string}[]).map(r=>r.sku));const commissionUpsellStockIds=selected.filter(i=>upsellSkus.has(i.stock.sku)).map(i=>i.stock.stockId);
 const candidate=siteOrder?{...p,duplicateAliases:[JSON.parse(siteOrder.payload)]}:p;
 const conflict=activePhoneOrder(sql,candidate,siteOrder?.id);if(conflict)return phoneConflict(conflict.kind);
 if(await atlasDuplicateIndex.check(key,candidate,id))return phoneConflict();
 // Check and reserve the phone/product pair in one SQLite write transaction, before contacting Atlas.
 sql.exec('BEGIN IMMEDIATE');
 try{


  if(siteOrder&&user.role==='agent'&&!sql.prepare("SELECT 1 FROM members WHERE email=? AND active=1 AND deleted_at IS NULL AND work_channel='website'").get(user.email)){sql.exec('ROLLBACK');return out({error:'Accès Website non autorisé'},403)}
  const conflict=activePhoneOrder(sql,candidate,siteOrder?.id);if(conflict){sql.exec('ROLLBACK');return phoneConflict(conflict.kind)}
  if(siteOrder){const current=sql.prepare('SELECT assigned_email,local_order_id,review_status,source_updated_at,payload,duplicate_of,deleted_at,prepared_payload FROM youcan_orders WHERE id=?').get(siteOrder.id);if(!current||current.deleted_at||current.duplicate_of||current.local_order_id||current.review_status!==reviewStatus||auto&&(current.assigned_email!==auto.assignedEmail||current.prepared_payload||!sql.prepare('SELECT 1 FROM website_auto_dispatch WHERE store_id=? AND enabled_since=?').get(siteOrder.store_id,auto.enabledSince))||current.source_updated_at!==siteOrder.source_updated_at||current.payload!==siteOrder.payload||user.role!=='admin'&&current.assigned_email!==user.email){sql.exec('ROLLBACK');return out({error:'Commande site modifiée. Actualisez la liste.'},409)}}
  sql.prepare(`INSERT INTO orders(id,payload,created_by,created_email,commission_rate,commission_multiplier,commission_upsell_stock_ids,created_at,updated_at,product_id,unit_cost_cents,purchase_total_cents,transport_estimate_cents,stock_released)
   VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)`).run(id,JSON.stringify(p),user.displayName,user.email,user.role==='agent'?10:0,upsellCommissionMultiplier(p,commissionUpsellStockIds),JSON.stringify(commissionUpsellStockIds),now,now,local?.id??null,local?.costCents??null,purchaseTotalCents,local?.transportCents??null);
  if(siteOrder){
   if(auto)sql.prepare("UPDATE youcan_orders SET local_order_id=?,review_status='confirmed',review_updated_at=? WHERE id=?").run(id,now,siteOrder.id);
   else sql.prepare('UPDATE youcan_orders SET local_order_id=? WHERE id=?').run(id,siteOrder.id);
  }
  sql.exec('COMMIT');
 }catch(e){sql.exec('ROLLBACK');throw e}

 const sent=await transmitOrder(id,user,true);return out({id,...(await sent.json() as Record<string,unknown>),pending:!sent.ok},sent.ok?201:202);
 }catch(e){return out({error:e instanceof Error?e.message:'Atlas stock is unavailable. Refresh the connection before creating an order.'},409)}
}

export async function transmitOrder(id:string,user:OrderActor,atlasChecked=false){
 if(!user)return out({error:'Accès non autorisé'},403);
 const db=getDb();
 const key=(env as unknown as Record<string,string>).ATLAS_API_KEY;if(!key)return out({error:'API Atlas non configurée. La commande reste enregistrée.'},409);
 const [o]=await db.select().from(orders).where(eq(orders.id,id));if(!o||!canAccessOrder(user,o))return out({error:'Commande introuvable'},404);if(o.tracking)return out({tracking:o.tracking});
 const p=JSON.parse(o.payload),sql=getSqlite().connection;
 if(sql.prepare('SELECT 1 FROM atlas_send_attempts WHERE order_id=?').get(id)){
  try{
   const remote=await atlasDuplicateIndex.findReference(key,id);
   if(remote){
    const price=cents(remote.price),payload=JSON.stringify(price===null?p:{...p,price:price/100});
    if(completeAtlasSend(sql,id,remote.code,payload,cents(remote.cfees),new Date().toISOString()))return out({tracking:remote.code,recovered:true});
   }
  }catch{/* No reliable acknowledgement: never repeat a POST. */}
  return out({error:uncertainSendMessage,code:'atlas_send_uncertain'},409);
 }
 const linked=sql.prepare('SELECT payload FROM youcan_orders WHERE local_order_id=?').get(id);
 const candidate=linked?{...p,duplicateAliases:[JSON.parse(String(linked.payload))]}:p;
 if(p.carrier==='withyou'||p.withyouCode||p.withyouAttempt)return out({error:'Ancien envoi externe. Retransmission bloquée.'},409);if(user.role!=='admin'&&(!Array.isArray(p.stockItems)||!p.stockItems.length||p.stockItems.some((s:any)=>!canUseStock(user,s.stockId))))return out({error:'Produit non autorisé pour ce compte.'},403);if(!p.cityId)return out({error:'Cette commande n’a pas de ville Atlas associée. Le rattachement des brouillons sera disponible après connexion Atlas.'},409);


 const conflict=activePhoneOrder(sql,candidate,id,id);if(conflict)return phoneConflict(conflict.kind);
 if(!atlasChecked){try{if(await atlasDuplicateIndex.check(key,candidate,id))return phoneConflict()}catch(e){return out({error:(e as Error).message},503)}}
 if(!atlasChecked){
  try{
   const fresh=normalizeStocks(await atlasRead(key,'/stocks',1));
   for(const item of orderItems({...p,items:p.stockItems}))stockSelection(fresh,item.stockId,item.quantity);
  }catch{return out({error:'Stock insuffisant ou indisponible. Envoi bloqué.'},409)}
 }
 const reservation=reserveAtlasSend(sql,id,candidate,new Date().toISOString());
 if(reservation==='duplicate'||reservation==='website_pending')return phoneConflict(reservation);
 if(reservation==='uncertain')return out({error:uncertainSendMessage,code:'atlas_send_uncertain'},409);
 if(reservation!=='reserved'){
  const existing=sql.prepare('SELECT tracking FROM orders WHERE id=?').get(id);
  return existing?.tracking?out({tracking:existing.tracking}):out({error:'Un envoi est déjà en cours. Actualisez la liste.'},409);
 }
 let rejected=false;
 try{
  const payload=atlasParcelPayload(p,o.id);
  const r=await atlasFetch('https://api.atlaslivraison.com/api/external/colis',{method:'POST',headers:{'x-api-key':key,'Content-Type':'application/json','Idempotency-Key':o.id},body:JSON.stringify(payload),signal:AbortSignal.timeout(20000)},2);
  const j=await r.json().catch(()=>null) as any;
  rejected=definiteAtlasRejection(r.status,j);
  if(!r.ok||!j?.success||typeof j?.data?.code!=='string'||!j.data.code)throw Error(atlasError(r.status,j,key));
  const atlasPrice=cents(j.data.price);
  if(!completeAtlasSend(sql,id,j.data.code,JSON.stringify(atlasPrice===null?p:{...p,price:atlasPrice/100}),cents(j.data.cfees),new Date().toISOString()))throw Error('Code Atlas déjà lié à une autre commande.');
  return out({tracking:j.data.code});
 }catch(e){
  const error=rejected?(e instanceof Error?e.message:'Erreur de connexion Atlas'):uncertainSendMessage;
  failAtlasSend(sql,id,error,rejected,new Date().toISOString());
  return out({error,...(!rejected?{code:'atlas_send_uncertain'}:{})},502);
 }
}
