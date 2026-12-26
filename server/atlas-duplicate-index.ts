import {atlasFetch} from '../app/atlas-http.ts';
import {matches,phones,products,websiteIdentity} from './phone-orders.ts';
import {websiteStoreIds} from './website-stores.ts';
import {completeAtlasSend} from './atlas-send-guard.ts';
import {cents} from '../app/finance-rules.ts';
import {isActiveAtlasParcel} from './atlas-duplicate-check.ts';

const base='https://api.atlaslivraison.com/api/external/colis';
const MAX_AGE=10*60_000;
type Snapshot={at:number;rows:Map<string,any>;byPhone:Map<string,any[]>};
type State={snapshot?:Snapshot;pending?:Promise<Snapshot>};
const globalState=globalThis as typeof globalThis & {atlasDuplicateIndexes?:Map<string,State>;atlasDuplicateIndexWorker?:boolean};
const states=globalState.atlasDuplicateIndexes??(globalState.atlasDuplicateIndexes=new Map());
const state=(key:string)=>{let s=states.get(key);if(!s){s={};states.set(key,s)}return s};
export function createAtlasDuplicateIndex(fetcher=atlasFetch,now=()=>Date.now(),getState=state){
 async function read(key:string,page:number,priority:number){
  const r=await fetcher(base+'?'+new URLSearchParams({limit:'100',page:String(page)}),{headers:{'x-api-key':key},cache:'no-store',signal:AbortSignal.timeout(30000)},priority);
  const j=await r.json().catch(()=>null) as any;
  if(!r.ok||j?.success!==true||!Array.isArray(j.data))throw Error('Vérification Atlas indisponible (HTTP '+r.status+').');
  const raw=j.totalPages??j.pagination?.totalPages;
  const total=raw==null&&page===1&&!j.data.length?0:typeof raw==='string'&&/^\d+$/.test(raw)?Number(raw):raw;
  if(!Number.isSafeInteger(total)||total<0||total>1000||(page<total&&!j.data.length)||(total===0&&j.data.length))throw Error('Historique Atlas incomplet.');
  if(j.data.some((p:any)=>!p||typeof p.code!=='string'||!p.code))throw Error('Colis Atlas invalide.');
  return {rows:j.data as any[],total};
 }
 function lookup(snapshot:Snapshot,candidate:any,excludeId?:string){
  return [...new Set(phones(candidate).flatMap(phone=>snapshot.byPhone.get(phone)??[]))].filter(p=>!(excludeId&&(p.importRef===excludeId||p.reference===excludeId))&&matches(candidate,p));
 }
 function refresh(key:string){
  const s=getState(key);if(s.pending)return s.pending;
  const job=(async()=>{
   const at=now(),rows=new Map<string,any>();
   for(let page=1;page<=1000;page++){
    const result=await read(key,page,0);
    for(const p of result.rows)rows.set(p.code,p);
    if(page>=result.total)break;
   }
   const byPhone=new Map<string,any[]>();
   for(const p of rows.values())for(const phone of phones(p)){const list=byPhone.get(phone)??[];list.push(p);byPhone.set(phone,list)}
   const snapshot={at,rows,byPhone};s.snapshot=snapshot;return snapshot;
  })();
  s.pending=job;void job.finally(()=>{if(s.pending===job)s.pending=undefined}).catch(()=>{});return job;
 }
 async function check(key:string,candidate:any,excludeId?:string,excludeCode?:string){
  if(!phones(candidate).length||!products(candidate).size)return null;
  const s=getState(key);
  const snapshot=s.snapshot&&now()-s.snapshot.at<=MAX_AGE?s.snapshot:await refresh(key);
  if(now()-snapshot.at>MAX_AGE)throw Error('Historique Atlas trop ancien. Réessayez après la synchronisation.');
  // Read the head live to include arrivals after the background snapshot.
  // Continue until an already indexed parcel is encountered, including it.
  const recent=new Map<string,any>();
  for(let page=1;page<=1000;page++){
   const result=await read(key,page,1);
   for(const p of result.rows)recent.set(p.code,p);
   if(page>=result.total||result.rows.some(p=>snapshot.rows.has(p.code)))break;
  }
  const current=[...recent.values()].find(p=>p.code!==excludeCode&&isActiveAtlasParcel(p)&&!(excludeId&&(p.importRef===excludeId||p.reference===excludeId))&&matches(candidate,p));
  if(current)return current.code;
  // Any known matching active parcel is checked live before deciding.
  // Recheck only records that were active in the last completed scan.
  for(const p of lookup(snapshot,candidate,excludeId).filter(isActiveAtlasParcel)){
   if(p.code===excludeCode||recent.has(p.code))continue;
   const r=await fetcher(base+'/'+encodeURIComponent(p.code),{headers:{'x-api-key':key},cache:'no-store',signal:AbortSignal.timeout(15000)},1);
   const j=await r.json().catch(()=>null) as any;
   if(!r.ok||j?.success!==true||j.data?.code!==p.code)throw Error('Impossible de vérifier un colis Atlas existant.');
   if(isActiveAtlasParcel(j.data)&&matches(candidate,j.data))return p.code;
  }
  return null;
 }
 function cachedMatch(key:string,candidate:any){const snapshot=getState(key).snapshot;if(!snapshot||now()-snapshot.at>MAX_AGE)return null;return lookup(snapshot,candidate).find(isActiveAtlasParcel)?.code??null}
 async function findReference(key:string,id:string){
  // Recover an accepted POST by its immutable importRef, not by a
  // phone/product heuristic. No match is NOT permission to POST again.
  const snapshot=await refresh(key);
  const refs=[...snapshot.rows.values()].filter(p=>p.importRef===id||p.reference===id);
  if(refs.length!==1)return null;
  const p=refs[0];
  const r=await fetcher(base+'/'+encodeURIComponent(p.code),{headers:{'x-api-key':key},cache:'no-store',signal:AbortSignal.timeout(15000)},1);
  const j=await r.json().catch(()=>null) as any;
  if(!r.ok||j?.success!==true||j.data?.code!==p.code)throw Error('Impossible de vérifier un colis Atlas existant.');
  return j.data;
 }
 return {refresh,check,cachedMatch,findReference};
}
export const atlasDuplicateIndex=createAtlasDuplicateIndex();
export function startAtlasDuplicateIndexWorker(){
 const key=process.env.ATLAS_API_KEY;if(!key||globalState.atlasDuplicateIndexWorker)return;
 globalState.atlasDuplicateIndexWorker=true;
 const tick=async()=>{try{
  const snapshot=await atlasDuplicateIndex.refresh(key);
  console.info('[atlas-duplicate-index] Ready:',snapshot.rows.size,'parcels, scan ms',Date.now()-snapshot.at);
  const {getSqlite}=await import('./sqlite');
  const db=getSqlite().connection;
  // A refresh can recover an accepted POST after a network timeout or restart.
  // Never infer success by phone alone; the immutable reference must be unique.
  const byRef=new Map<string,any[]>();
  for(const parcel of snapshot.rows.values())for(const ref of new Set([parcel.importRef,parcel.reference].filter(v=>typeof v==='string'&&v))){
   const list=byRef.get(ref)??[];list.push(parcel);byRef.set(ref,list);
  }
  for(const attempt of db.prepare("SELECT a.order_id,o.payload FROM atlas_send_attempts a JOIN orders o ON o.id=a.order_id WHERE o.tracking IS NULL").all()){
   const matches=byRef.get(String(attempt.order_id));
   if(matches?.length!==1)continue;
   const parcel=matches[0],p=JSON.parse(String(attempt.payload)),price=cents(parcel.price);
   completeAtlasSend(db,String(attempt.order_id),parcel.code,JSON.stringify(price===null?p:{...p,price:price/100}),cents(parcel.cfees),new Date().toISOString());
  }
  for(const row of db.prepare("SELECT id,payload,prepared_payload FROM youcan_orders WHERE store_id IN (?,?) AND hydrated=1 AND deleted_at IS NULL AND duplicate_of IS NULL AND local_order_id IS NULL").all(...websiteStoreIds())){
   const candidate=websiteIdentity(row),code=atlasDuplicateIndex.cachedMatch(key,candidate);
   if(!code)continue;
   const r=await atlasFetch(base+'/'+encodeURIComponent(code),{headers:{'x-api-key':key},cache:'no-store',signal:AbortSignal.timeout(15000)});
   const response=await r.json().catch(()=>null) as any;
   if(r.ok&&response?.success===true&&response.data?.code===code&&isActiveAtlasParcel(response.data)&&matches(candidate,response.data)){
    db.prepare("UPDATE youcan_orders SET duplicate_of=? WHERE id=? AND payload=? AND prepared_payload IS ? AND duplicate_of IS NULL AND local_order_id IS NULL AND deleted_at IS NULL").run('atlas:'+code,row.id,row.payload,row.prepared_payload);
   }
  }
 }catch{console.warn('[atlas-duplicate-index] Refresh unavailable; will retry.')}finally{setTimeout(()=>{void tick()},15000).unref()}};
 void tick();
}

/** Scheduling hints only. Always verify the individual parcel before writing. */
export function recentAtlasIndex(key:string):ReadonlyMap<string,any>|undefined{
 const snapshot=states.get(key)?.snapshot;
 return snapshot&&Date.now()-snapshot.at<=MAX_AGE?snapshot.rows:undefined;
}
