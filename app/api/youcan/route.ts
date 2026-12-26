import {assignWebsiteOrders} from '../../../server/website-assignment';
import {localOrderPhones} from '../../morocco-phone';
import {activePhoneOrder,reconcileWebsiteDuplicates,websiteIdentity,websitePendingConflict} from '../../../server/phone-orders';
import {ensureDispatchQueue,enqueueWebsiteDispatch,kickWebsiteDispatch} from '../../../server/website-dispatch-queue';
import {validWebsiteStatus} from '../../youcan-workflow';
import {getActor} from '../../access';
import {getSqlite} from '../../../server/sqlite';
import {sameOrigin} from '../../../server/request-origin';
import {storeId,secret,hydrateYoucan,activateYoucan,connection} from '../../../server/youcan';
import {STOREEP_STORE,websiteStoreIds,websiteSource} from '../../../server/website-stores';
const syncWebsiteInbox=(db:ReturnType<typeof getSqlite>['connection'])=>{reconcileWebsiteDuplicates(db,storeId());for(const store of websiteStoreIds())assignWebsiteOrders(db,store)};
const out=(b:any,status=200)=>Response.json(b,{status,headers:{'Cache-Control':'private, no-store'}});
const duplicate=(kind:string)=>out(kind==='website_pending'?websitePendingConflict:{error:'Commande en double : ce numéro a déjà une commande en cours pour le même produit.',code:'active_phone_order'},409);
export async function GET(req:Request){const actor=await getActor();if(!actor)return out({error:'Connexion requise'},401);if(actor.role==='agent'&&actor.workChannel!=='website')return out({error:'Accès Website non autorisé'},403);const trash=new URL(req.url).searchParams.get('view')==='trash';if(trash&&actor.role!=='admin')return out({error:'Accès administrateur requis'},403);const db=getSqlite().connection;syncWebsiteInbox(db);
 ensureDispatchQueue(db);
 const rows=db.prepare("SELECT y.*,o.tracking,CASE WHEN q.state IN ('queued','running') THEN 'sending' ELSE o.status END AS order_status,q.state AS dispatch_state,q.error AS dispatch_error FROM youcan_orders y LEFT JOIN orders o ON o.id=y.local_order_id LEFT JOIN website_dispatch_queue q ON q.id=y.id"+ ' WHERE y.store_id IN (?,?) AND y.duplicate_of IS NULL AND y.deleted_at IS '+(trash?'NOT NULL':'NULL')+(actor.role==='admin'?'':' AND y.assigned_email=?')+' ORDER BY y.received_at DESC LIMIT 500').all(...(actor.role==='admin'?[...websiteStoreIds()]:[...websiteStoreIds(),actor.email]));
 const c=db.prepare('SELECT connected_at,expires_at FROM youcan_connections WHERE store_id=?').get(storeId());
 return out({orders:rows.map(r=>{const {prepared_payload,...safe}=r;return {...safe,source:websiteSource(r.store_id),prepared:prepared_payload?localOrderPhones(JSON.parse(String(prepared_payload))):null,payload:localOrderPhones(JSON.parse(String(r.payload)))}}),storeepConfigured:!!process.env.STOREEP_SIGNING_KEY,configured:!!(secret()&&storeId()),connected:!!c&&Number(c.expires_at)>Date.now(),isAdmin:actor.role==='admin',autoDispatch:actor.role==='admin'&&!!db.prepare('SELECT 1 FROM website_auto_dispatch WHERE store_id=?').get(storeId())});
}
export async function POST(req:Request){const actor=await getActor();if(!actor)return out({error:'Connexion requise'},401);if(actor.role==='agent'&&actor.workChannel!=='website')return out({error:'Accès Website non autorisé'},403);if(!sameOrigin(req))return out({error:'Origine refusée'},403);let b:any;try{b=await req.json()}catch{return out({error:'Requête invalide'},400)}const db=getSqlite().connection;
 try{
 syncWebsiteInbox(db);
 if(['subscribe','refresh','assign','delete','restore','auto_dispatch'].includes(b.action)&&actor.role!=='admin')return out({error:'Accès administrateur requis'},403);
 if(b.action==='auto_dispatch'){
  if(typeof b.enabled!=='boolean')return out({error:'Réglage invalide'},400);
  if(b.enabled){
   if(!storeId()||!process.env.ATLAS_API_KEY||!process.env.OWNER_EMAIL||!db.prepare('SELECT 1 FROM youcan_connections WHERE store_id=? AND expires_at>?').get(storeId(),Date.now()))return out({error:'Connectez YouCan et Atlas avant d’activer l’envoi automatique.'},409);
   db.prepare('INSERT OR IGNORE INTO website_auto_dispatch(store_id,enabled_since) VALUES(?,?)').run(storeId(),new Date().toISOString());
  }else db.prepare('DELETE FROM website_auto_dispatch WHERE store_id=?').run(storeId());
  return out({ok:true,enabled:b.enabled});
 }
 if(b.action==='delete'||b.action==='restore'){
  if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>100||b.ids.some((id:any)=>typeof id!=='string'))return out({error:'Sélectionnez de 1 à 100 commandes.'},400);
  const ids=[...new Set<string>(b.ids)];let changed=0;db.exec('BEGIN IMMEDIATE');
  try{for(const id of ids){
   const row=db.prepare('SELECT * FROM youcan_orders WHERE id=? AND store_id IN (?,?) AND duplicate_of IS NULL').get(id,...websiteStoreIds());
   if(!row){db.exec('ROLLBACK');return out({error:'Commande introuvable'},404)}
   if(row.local_order_id||row.review_status==='confirmed'){db.exec('ROLLBACK');return out({error:'Seules les commandes non confirmées et non envoyées à Atlas peuvent être supprimées.'},409)}
   if(b.action==='delete'&&!row.deleted_at){changed+=Number(db.prepare('UPDATE youcan_orders SET deleted_at=?,deleted_by=? WHERE id=?').run(new Date().toISOString(),actor.email,id).changes)}
   if(b.action==='restore'&&row.deleted_at){
    if(row.review_status!=='cancelled'&&!JSON.parse(String(row.payload)).blocked&&activePhoneOrder(db,JSON.parse(String(row.prepared_payload??row.payload)),id)){db.exec('ROLLBACK');return out({error:'Ce numéro a déjà une commande en cours pour le même produit. Restauration impossible.'},409)}
    changed+=Number(db.prepare('UPDATE youcan_orders SET deleted_at=NULL,deleted_by=NULL WHERE id=?').run(id).changes);
   }
  }db.exec('COMMIT');return out({ok:true,changed})}catch(e){db.exec('ROLLBACK');throw e}
 }
 if(b.action==='subscribe'&&actor.role==='admin'){await activateYoucan(connection(db));return out({ok:true})}
 if(b.action==='refresh'&&actor.role==='admin'&&b.id!==undefined){if(typeof b.id!=='string')return out({error:'Commande invalide'},400);const row=db.prepare('SELECT remote_id,local_order_id,prepared_payload FROM youcan_orders WHERE id=? AND store_id=? AND deleted_at IS NULL').get(b.id,storeId());if(!row)return out({error:'Commande introuvable'},404);if(row.local_order_id||row.prepared_payload)return out({error:'Informations déjà préparées. Les corrections enregistrées sont conservées.'},409);await hydrateYoucan(db,String(row.remote_id));return out({ok:true})}
 if(b.action==='refresh'&&actor.role==='admin'){const pending=db.prepare("SELECT remote_id FROM youcan_orders WHERE store_id=? AND (hydrated=0 OR COALESCE(json_extract(payload,'$.address'),'')='') AND local_order_id IS NULL AND prepared_payload IS NULL AND deleted_at IS NULL AND duplicate_of IS NULL LIMIT 10").all(storeId());for(const p of pending)await hydrateYoucan(db,String(p.remote_id));return out({ok:true})}
 if(typeof b.id!=='string')return out({error:'Commande invalide'},400);
 const row=db.prepare('SELECT * FROM youcan_orders WHERE id=? AND store_id IN (?,?)').get(b.id,...websiteStoreIds());if(!row||actor.role!=='admin'&&row.assigned_email!==actor.email)return out({error:'Commande introuvable'},404);
 if(row.deleted_at)return out({error:'Cette commande est dans la corbeille.'},410);
 if(row.duplicate_of)return out({error:'Commande en double : ce numéro a déjà une commande en cours pour le même produit.',code:'active_phone_order'},409);
 ensureDispatchQueue(db);
 if(['status','prepare','assign'].includes(b.action)&&db.prepare("SELECT 1 FROM website_dispatch_queue WHERE id=? AND state IN ('queued','running')").get(row.id))return out({error:'Envoi Atlas en cours.'},409);
 if(b.action==='details'){
  if(row.store_id!==STOREEP_STORE&&!row.local_order_id&&!row.prepared_payload)await hydrateYoucan(db,String(row.remote_id));
  syncWebsiteInbox(db);
  const fresh=db.prepare('SELECT * FROM youcan_orders WHERE id=? AND store_id IN (?,?)').get(row.id,...websiteStoreIds())!;
  if(actor.role==='agent'&&(fresh.assigned_email!==actor.email||!db.prepare("SELECT 1 FROM members WHERE email=? AND active=1 AND deleted_at IS NULL AND work_channel='website'").get(actor.email)))return out({error:'Commande introuvable'},404);
  if(fresh.deleted_at)return out({error:'Cette commande est dans la corbeille.'},410);
  if(fresh.duplicate_of)return out({error:'Commande en double : ce numéro a déjà une commande en cours pour le même produit.',code:'active_phone_order'},409);
  const {prepared_payload,...safe}=fresh;
  return out({order:{...safe,source:websiteSource(fresh.store_id),payload:localOrderPhones(JSON.parse(String(fresh.payload))),prepared:prepared_payload?localOrderPhones(JSON.parse(String(prepared_payload))):null}});
 }
 if(b.action==='status'){
  if(!validWebsiteStatus(b.status))return out({error:'Statut invalide'},400);
  if(b.sourceUpdatedAt!==undefined&&b.sourceUpdatedAt!==row.source_updated_at)return out({error:'La commande du site a changé. Actualisez avant confirmation.'},409);
  if(row.local_order_id)return out({error:'Ce colis est déjà préparé pour Atlas.'},409);
  const source=JSON.parse(String(row.payload));
  if(b.status==='confirmed'&&(!row.hydrated||source.blocked||source.currency!=='MAD'))return out({error:'Vérifiez les informations et la devise avant confirmation.'},409);
  if(b.status==='confirmed'){const conflict=activePhoneOrder(db,websiteIdentity(row),String(row.id));if(conflict)return duplicate(conflict.kind);}
  const result=db.prepare('UPDATE youcan_orders SET review_status=?,review_updated_at=? WHERE id=? AND local_order_id IS NULL AND deleted_at IS NULL').run(b.status,new Date().toISOString(),row.id);
  return result.changes?out({ok:true}):out({error:'Commande modifiée. Actualisez la liste.'},409);
 }
 if(b.action==='prepare'){
  if(row.local_order_id)return out({error:'Ce colis est déjà préparé pour Atlas.'},409);
  if(b.sourceUpdatedAt!==row.source_updated_at)return out({error:'La commande du site a changé. Rouvrez ses informations.'},409);
  if(!b.payload||typeof b.payload!=='object'||JSON.stringify(b.payload).length>16000)return out({error:'Informations invalides'},400);
  const allowed=['fullname','phone','phone2','address','cityId','cityName','storeId','product','quantity','price','note','openpackage','change','allowtry','fulfillmentMode','atlasStockId','items'];
  const payload=Object.fromEntries(allowed.filter(k=>b.payload[k]!==undefined).map(k=>[k,b.payload[k]]));
  const conflict=activePhoneOrder(db,websiteIdentity({...row,prepared_payload:JSON.stringify(payload)}),String(row.id));if(conflict)return duplicate(conflict.kind);
  const result=db.prepare('UPDATE youcan_orders SET prepared_payload=?,review_updated_at=? WHERE id=? AND local_order_id IS NULL AND deleted_at IS NULL').run(JSON.stringify(payload),new Date().toISOString(),row.id);
  return result.changes?out({ok:true}):out({error:'Commande modifiée. Actualisez la liste.'},409);
 }
 if(b.action==='send'){
  if(row.review_status!=='confirmed')return out({error:'Seules les commandes avec le statut Confirmer peuvent être envoyées.'},409);
  if(!process.env.ATLAS_API_KEY)return out({error:'Atlas non connecté'},409);
  if(row.local_order_id){const existing=db.prepare('SELECT tracking FROM orders WHERE id=?').get(row.local_order_id);if(existing?.tracking)return out({tracking:existing.tracking});}
  const queued=enqueueWebsiteDispatch(db,row,actor);
  kickWebsiteDispatch();
  return out(queued,202);
 }
 if(b.action==='assign'&&actor.role==='admin'){if(row.local_order_id)return out({error:'Commande déjà confirmée'},409);if(!db.prepare("SELECT 1 FROM members WHERE email=? AND active=1 AND deleted_at IS NULL AND work_channel='website'").get(b.email))return out({error:'Collaboratrice introuvable'},400);db.prepare('UPDATE youcan_orders SET assigned_email=? WHERE id=? AND local_order_id IS NULL AND deleted_at IS NULL').run(b.email,b.id);return out({ok:true})}
 return out({error:'Action refusée'},403);
 }catch(e){return out({error:(e as Error).message},502)}
}
