import {atlasFetch} from '../app/atlas-http.ts';
import {upsellCommissionMultiplier,savedUpsellIds} from '../app/upsell-commission';
import {enrichDeliveryDate} from './atlas-delivery-date';
import {getDb} from '../db';
import {getSqlite} from './sqlite';
import {reconcilePurchaseCosts} from './reconcile-purchase-costs';
import {orders} from '../db/schema';
import {atlasOrderSnapshot} from '../app/atlas-order-sync';
import {inArray,and,eq,gt,isNotNull,asc,sql,type SQL} from 'drizzle-orm';
import {recentAtlasIndex} from './atlas-duplicate-index';
import {phones,products as productKeys} from './phone-orders';
type Candidate={id:string;tracking:string|null;status:string;atlasState:number|null;atlasStateName:string|null;syncedAt:string|null};
const retryAt=new Map<string,number>();
function chooseAtlasChecks(local:Candidate[],remote:ReadonlyMap<string,any>|undefined,now:number){
 for(const [id,until] of retryAt)if(until<=now)retryAt.delete(id);
 const queues:string[][]=[[],[],[],[]];
 for(const o of local){
  if(!o.tracking||retryAt.has(o.id))continue;
  const p=remote?.get(o.tracking);
  const last=Date.parse(o.syncedAt??'')||0;
  const age=now-last;
  const delivered=Number(p?.stateId)===17||/^(livrée?|delivered)$/i.test(String(p?.stateName??'').trim());
  const mismatch=p&&((p.stateId!=null&&Number.isInteger(Number(p.stateId))&&Number(p.stateId)!==o.atlasState)
    ||(typeof p.stateName==='string'&&p.stateName!==o.atlasStateName));
  const closed=o.status==='cancelled'||o.atlasState===17||/^retourn[ée]s?$/i.test((o.atlasStateName??'').trim());
  if(delivered&&o.atlasState!==17&&age>=15000)queues[0].push(o.id);
  else if(mismatch&&age>=60000)queues[1].push(o.id);
  else if(!closed&&age>=120000)queues[2].push(o.id);
  else if(closed&&age>=86400000)queues[3].push(o.id);
 }
 // Preserve capacity for ordinary checks even during a large backlog.
 const ids=queues.flatMap((q,i)=>q.splice(0,[5,2,2,1][i]));
 for(const q of queues)ids.push(...q.slice(0,10-ids.length));
 return ids;
}

let cooldownUntil=0;
export async function syncAtlasBatch(key:string,cursor?:string,scope?:SQL,background=false){
 if(Date.now()<cooldownUntil)return {updated:0,failed:0,batchLimit:20,nextCursor:cursor??null,retryAfterMs:cooldownUntil-Date.now()};
 const db=getDb();
 let ids:string[]=[];
 if(background){
  const local=await db.select({id:orders.id,tracking:orders.tracking,status:orders.status,atlasState:orders.atlasState,atlasStateName:orders.atlasStateName,syncedAt:orders.syncedAt}).from(orders).where(and(scope,isNotNull(orders.tracking))).orderBy(asc(orders.syncedAt),asc(orders.id));
  ids=chooseAtlasChecks(local,recentAtlasIndex(key),Date.now());
 }
 const batch=background?(ids.length?await db.select().from(orders).where(and(scope,inArray(orders.id,ids))):[]):await db.select().from(orders).where(and(scope,isNotNull(orders.tracking),cursor?gt(orders.id,cursor):undefined)).orderBy(asc(orders.id)).limit(21);const rows=background?batch.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id)):batch.slice(0,20);
 let changedCount=0,newlyDelivered=0;
 let updated=0,failed=0;
 const deliveredWithoutCost:string[]=[];
 for(let i=0;i<rows.length&&Date.now()>=cooldownUntil;i+=1)await Promise.all(rows.slice(i,i+1).map(async o=>{try{const r=await atlasFetch('https://api.atlaslivraison.com/api/external/colis/'+encodeURIComponent(o.tracking!),{cache:'no-store',headers:{'x-api-key':key},signal:AbortSignal.timeout(12000)});if(r.status===429){const seconds=Number(r.headers.get('retry-after'));cooldownUntil=Date.now()+Math.max(30000,Number.isFinite(seconds)&&seconds>0?seconds*1000:120000);}if(!r.ok)throw Error();const j=await r.json() as any;if(!j.success||j.data?.code!==o.tracking||!Number.isInteger(j.data.stateId))throw Error();const snapshot=atlasOrderSnapshot(JSON.parse(o.payload),j.data),now=new Date().toISOString();const status=snapshot.cancelled?'cancelled':o.status==='cancelled'&&!snapshot.stateName?'cancelled':'sent';await enrichDeliveryDate(key,o.tracking!,snapshot.payload,j.data.stateId);const payload=JSON.stringify(snapshot.payload);const changed=payload!==o.payload||j.data.stateId!==o.atlasState||snapshot.stateName!==o.atlasStateName||status!==o.status||snapshot.transportCents!==null&&snapshot.transportCents!==o.transportActualCents;const saved=await db.update(orders).set({payload,status,commissionMultiplier:upsellCommissionMultiplier(snapshot.payload,savedUpsellIds(o.commissionUpsellStockIds)),...(snapshot.productChanged?{productId:null,unitCostCents:null,purchaseTotalCents:null,commissionMultiplier:1,commissionUpsellStockIds:'[]'}:{}),...(snapshot.transportCents!==null?{transportActualCents:snapshot.transportCents}:{}),atlasState:j.data.stateId,atlasStateName:snapshot.stateName,syncedAt:now,...(changed?{updatedAt:now}:{})}).where(and(eq(orders.id,o.id),eq(orders.payload,o.payload),eq(orders.status,o.status),eq(orders.updatedAt,o.updatedAt),sql`NOT EXISTS (SELECT 1 FROM order_edit_locks WHERE order_id=${o.id} AND expires_at>${Date.now()})`)).returning({id:orders.id});if(saved.length){
  const sqlDb=getSqlite().connection,edit=sqlDb.prepare('SELECT payload,token FROM order_duplicate_edit_reservations WHERE order_id=?').get(o.id);
  if(edit&&(()=>{const target=JSON.parse(String(edit.payload)),actual=snapshot.payload;return JSON.stringify(phones(target).sort())===JSON.stringify(phones(actual).sort())&&[...productKeys(target)].filter(k=>k.startsWith('name:')).every(k=>productKeys(actual).has(k));})())sqlDb.prepare('DELETE FROM order_duplicate_edit_reservations WHERE order_id=? AND token=?').run(o.id,edit.token);
  updated++;if(changed)changedCount++;
  if(j.data.stateId===17&&o.atlasState!==17&&status==='sent')newlyDelivered++;
  if(j.data.stateId===17&&status==='sent'&&(snapshot.productChanged||o.unitCostCents==null&&o.purchaseTotalCents==null))deliveredWithoutCost.push(o.id);
 }else{failed++;if(background)retryAt.set(o.id,Date.now()+30000)}}catch{failed++;if(background&&Date.now()>=cooldownUntil)retryAt.set(o.id,Date.now()+90000)}}));
 reconcilePurchaseCosts(getSqlite().connection,key,deliveredWithoutCost);
 if(background){
  if(changedCount||failed)console.info('[atlas-sync] batch',JSON.stringify({updated,changedCount,newlyDelivered,failed,limited:cooldownUntil>Date.now()}));
  return {updated,failed,batchLimit:10,nextCursor:ids.length===10?'pending':null,retryAfterMs:Math.max(0,cooldownUntil-Date.now())};
 }
 return {updated,failed,batchLimit:20,nextCursor:cooldownUntil>Date.now()?cursor??null:batch.length>20?rows[rows.length-1].id:null,...(cooldownUntil>Date.now()?{retryAfterMs:cooldownUntil-Date.now()}:{})};
}
