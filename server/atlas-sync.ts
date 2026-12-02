import {atlasFetch} from '../app/atlas-http.ts';
import {upsellCommissionMultiplier,savedUpsellIds} from '../app/upsell-commission';
import {enrichDeliveryDate} from './atlas-delivery-date';
import {getDb} from '../db';
import {getSqlite} from './sqlite';
import {reconcilePurchaseCosts} from './reconcile-purchase-costs';
import {orders} from '../db/schema';
import {atlasOrderSnapshot} from '../app/atlas-order-sync';
import {and,eq,gt,isNotNull,asc,sql,type SQL} from 'drizzle-orm';
let cooldownUntil=0;
export async function syncAtlasBatch(key:string,cursor?:string,scope?:SQL){
 if(Date.now()<cooldownUntil)return {updated:0,failed:0,batchLimit:20,nextCursor:cursor??null,retryAfterMs:cooldownUntil-Date.now()};
 const db=getDb();const batch=await db.select().from(orders).where(and(scope,isNotNull(orders.tracking),cursor?gt(orders.id,cursor):undefined)).orderBy(asc(orders.id)).limit(21);const rows=batch.slice(0,20);
 let updated=0,failed=0;
 const deliveredWithoutCost:string[]=[];
 for(let i=0;i<rows.length&&Date.now()>=cooldownUntil;i+=1)await Promise.all(rows.slice(i,i+1).map(async o=>{try{const r=await atlasFetch('https://api.atlaslivraison.com/api/external/colis/'+encodeURIComponent(o.tracking!),{cache:'no-store',headers:{'x-api-key':key},signal:AbortSignal.timeout(12000)});if(r.status===429){const seconds=Number(r.headers.get('retry-after'));cooldownUntil=Date.now()+Math.max(30000,Number.isFinite(seconds)&&seconds>0?seconds*1000:120000);}if(!r.ok)throw Error();const j=await r.json() as any;if(!j.success||j.data?.code!==o.tracking||!Number.isInteger(j.data.stateId))throw Error();const snapshot=atlasOrderSnapshot(JSON.parse(o.payload),j.data),now=new Date().toISOString();const status=snapshot.cancelled?'cancelled':o.status==='cancelled'&&!snapshot.stateName?'cancelled':'sent';await enrichDeliveryDate(key,o.tracking!,snapshot.payload,j.data.stateId,atlasFetch,{stateName:snapshot.stateName});const payload=JSON.stringify(snapshot.payload);const changed=payload!==o.payload||j.data.stateId!==o.atlasState||snapshot.stateName!==o.atlasStateName||status!==o.status||snapshot.transportCents!==null&&snapshot.transportCents!==o.transportActualCents;const saved=await db.update(orders).set({payload,status,commissionMultiplier:upsellCommissionMultiplier(snapshot.payload,savedUpsellIds(o.commissionUpsellStockIds)),...(snapshot.productChanged?{productId:null,unitCostCents:null,purchaseTotalCents:null,commissionMultiplier:1,commissionUpsellStockIds:'[]'}:{}),...(snapshot.transportCents!==null?{transportActualCents:snapshot.transportCents}:{}),atlasState:j.data.stateId,atlasStateName:snapshot.stateName,syncedAt:now,...(changed?{updatedAt:now}:{})}).where(and(eq(orders.id,o.id),eq(orders.payload,o.payload),eq(orders.status,o.status),eq(orders.updatedAt,o.updatedAt),sql`NOT EXISTS (SELECT 1 FROM order_edit_locks WHERE order_id=${o.id} AND expires_at>${Date.now()})`)).returning({id:orders.id});if(saved.length){
  updated++;
  if(j.data.stateId===17&&status==='sent'&&(snapshot.productChanged||o.unitCostCents==null&&o.purchaseTotalCents==null))deliveredWithoutCost.push(o.id);
 }else failed++;}catch{failed++}}));
 reconcilePurchaseCosts(getSqlite().connection,key,deliveredWithoutCost);
 return {updated,failed,batchLimit:20,nextCursor:cooldownUntil>Date.now()?cursor??null:batch.length>20?rows[rows.length-1].id:null,...(cooldownUntil>Date.now()?{retryAfterMs:cooldownUntil-Date.now()}:{})};
}
