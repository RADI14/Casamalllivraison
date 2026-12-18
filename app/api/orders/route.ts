import {createOrder,transmitOrder} from '../../../server/create-order';
import {atlasFetch} from '../../atlas-http.ts';
import {localOrderPhones} from '../../morocco-phone';
import {audited} from '../../../server/audited-request';
import {editAtlasOrder} from '../../../server/edit-atlas-order';
import {loadCommissionLedger} from '../../../server/order-commission-payments';
import {getSqlite} from '../../../server/sqlite';
import {sameOrigin} from '../../../server/request-origin';
import {env} from '../../../server/runtime';
import {getActor,orderScope} from '../../access';
import {canAccessOrder,commission} from '../../rules';
import {getDb} from '../../../db';
import {orders,products} from '../../../db/schema';
import {cancelAtlasParcel} from '../../atlas-cancel';
import {desc,eq,and} from 'drizzle-orm';
const out=(data:any,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(req:Request){const actor=await getActor();if(!actor)return out({error:'Accès non autorisé'},403);
 if(new URL(req.url).searchParams.get('summary')==='1'){
  const sql='SELECT count(*) AS count FROM orders WHERE id NOT IN (SELECT local_order_id FROM youcan_orders WHERE local_order_id IS NOT NULL)'+(actor.role==='admin'?'':' AND created_email=?');
  const row=getSqlite().connection.prepare(sql).get(...(actor.role==='admin'?[]:[actor.email]));
  return out({whatsappCount:Number(row?.count??0),role:actor.role,workChannel:actor.role==='agent'?actor.workChannel:undefined});
 }
 const rows=await getDb().select().from(orders).where(orderScope(actor)).orderBy(desc(orders.createdAt));const photoProducts=await getDb().select({id:products.id,sku:products.sku}).from(products);const photoSkuById=new Map(photoProducts.map(p=>[p.id,p.sku]));const ledger=loadCommissionLedger(getSqlite().connection,actor.role==='admin'?undefined:actor.email);const websiteIds=new Set(getSqlite().connection.prepare('SELECT local_order_id FROM youcan_orders WHERE local_order_id IS NOT NULL').all().map(r=>String(r.local_order_id)));return out({orders:rows.map(r=>{const {purchaseTotalCents,unitCostCents,transportEstimateCents,transportActualCents,transportOverrideCents,...safe}=r;return {...(actor.role==='admin'?r:safe),source:websiteIds.has(r.id)?'website':'whatsapp',photoSku:r.productId?photoSkuById.get(r.productId):undefined,commission:commission(r),...ledger.states.get(r.id),payload:localOrderPhones(JSON.parse(r.payload))}}),role:actor.role,workChannel:actor.role==='agent'?actor.workChannel:undefined});}
async function handlePost(req:Request){
 const user=await getActor();if(!user)return out({error:'Accès non autorisé'},403);
 if(!sameOrigin(req))return out({error:'Origine refusée'},403);
 let b:any;try{b=await req.json()}catch{return out({error:'Requête invalide'},400)}
 const db=getDb();
 if(b.action==='edit')return editAtlasOrder(b,user);
 if(b.action==='create')return createOrder(b,user);
 if(b.action==='transport'){
 return out({error:'Transport costs are managed by Atlas.'},409);
 }
 if(b.action==='cancel'){
 const [o]=await db.select().from(orders).where(eq(orders.id,b.id));if(!o||!canAccessOrder(user,o)||o.status!=='draft'||o.tracking)return out({error:'Seul un brouillon peut être annulé.'},409);const p=JSON.parse(o.payload),now=new Date().toISOString(),movement=o.id+':release';
 if(Array.isArray(p.stockItems)&&p.stockItems.length){const changed=await db.update(orders).set({status:'cancelled',updatedAt:now}).where(and(eq(orders.id,o.id),eq(orders.status,'draft'))).returning();return changed.length?out({ok:true}):out({error:'Seul un brouillon peut être annulé.'},409)}
 const released=await env.DB!.batch([
 env.DB!.prepare(`INSERT INTO stock_movements(id,product_id,order_id,delta,reason,actor,created_at) SELECT ?,product_id,id,?,?,?,? FROM orders WHERE id=? AND status='draft' AND product_id IS NOT NULL AND stock_released=0 ON CONFLICT(id) DO NOTHING`).bind(movement,p.quantity,'Annulation brouillon',user.email,now,o.id),
 env.DB!.prepare(`UPDATE products SET stock=stock+? WHERE id=? AND EXISTS(SELECT 1 FROM orders WHERE id=? AND status='draft' AND stock_released=0) AND EXISTS(SELECT 1 FROM stock_movements WHERE id=?)`).bind(p.quantity,o.productId??'',o.id,movement),
 env.DB!.prepare(`UPDATE orders SET status='cancelled',stock_released=1,updated_at=? WHERE id=? AND status='draft'`).bind(now,o.id)
 ]);if(!released[2].meta.changes)return out({error:'Seul un brouillon peut être annulé.'},409);return out({ok:true});
 }
 if(b.action==='cancel_atlas'){
 const [o]=await db.select().from(orders).where(eq(orders.id,b.id));
 if(!o||!canAccessOrder(user,o))return out({error:'Commande introuvable'},404);
 if(getSqlite().connection.prepare('SELECT 1 FROM order_edit_locks WHERE order_id=? AND expires_at>?').get(o.id,Date.now()))return out({error:'Une modification est en cours. Réessayez après son enregistrement.'},409);
 if(o.status==='cancelled')return out({ok:true});
 if(!o.tracking||o.status==='sending')return out({error:'Order cannot be cancelled.'},409);
 const key=(env as unknown as Record<string,string>).ATLAS_API_KEY;if(!key)return out({error:'API Atlas non configurée.'},409);
 try{await cancelAtlasParcel(key,o.tracking);await db.update(orders).set({status:'cancelled',atlasState:null,atlasStateName:'Annulée',error:null,updatedAt:new Date().toISOString()}).where(eq(orders.id,o.id));return out({ok:true});}catch(e){return out({error:e instanceof Error?e.message:'Erreur de connexion Atlas'},502)}
 }
 if(b.action==='assignCity'){
 const [o]=await db.select().from(orders).where(eq(orders.id,b.id));
 if(!o||!canAccessOrder(user,o)||o.status!=='draft')return out({error:'Seul un brouillon peut changer de ville.'},409);
 const key=(env as unknown as Record<string,string>).ATLAS_API_KEY;if(!key)return out({error:'Connectez Atlas pour choisir une ville.'},409);
 try{const r=await atlasFetch('https://api.atlaslivraison.com/api/external/cities',{headers:{'x-api-key':key},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error();const j=await r.json() as any;const city=j.data?.find((c:any)=>c.id===b.cityId);if(!city)return out({error:'Ville invalide'},400);const p=JSON.parse(o.payload);await db.update(orders).set({payload:JSON.stringify({...p,cityId:city.id,cityName:city.name}),updatedAt:new Date().toISOString()}).where(and(eq(orders.id,o.id),eq(orders.status,'draft')));return out({ok:true});}catch{return out({error:'Impossible de récupérer les villes Atlas'},502)}
 }
 if(b.action==='send')return transmitOrder(b.id,user);
 return out({error:'Action inconnue'},400);
}

export const POST=audited(handlePost);
