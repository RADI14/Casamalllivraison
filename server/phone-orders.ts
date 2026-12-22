import type {DatabaseSync} from 'node:sqlite';
import {websiteStoreIds} from './website-stores.ts';
import {duplicatePhone} from '../app/duplicate-order-rules.ts';
const decode=(raw:unknown)=>{try{return JSON.parse(String(raw))}catch{return {}}};
export const phones=(p:any)=>[...new Set([duplicatePhone(p.phone),duplicatePhone(p.phone2)].filter(p=>/^0[67]\d{8}$/.test(p)))];
function activeParcels(db:DatabaseSync){
 return db.prepare("SELECT id,payload,atlas_state_name AS state FROM orders WHERE atlas_state IS NOT 17").all().filter(o=>{
  const state=String(o.state??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return !['livre','livree','delivered'].includes(state);
 });
}
// Compare product identities independently of quantity/offer and phone formatting.
const norm=(v:unknown)=>typeof v==='string'?v.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' '):'';
export function products(p:any):Set<string>{
 const keys=new Set<string>();
 const add=(kind:string,v:unknown)=>{const value=norm(v);if(value)keys.add(kind+':'+value)};
 if(Array.isArray(p.lines)&&p.lines.length){for(const line of p.lines){add('sku',line.sku);add('name',line.name);add('productId',line.productId)}}
 else {
  const items=p.stockItems??p.items;
  if(Array.isArray(items))for(const item of items){add('stock',item.stockId);add('sku',item.sku);add('name',item.name)}
  else add('stock',p.atlasStockId);
  add('sku',p.atlasSku);add('sku',p.sku);add('stock',p.stockId);
  if(typeof p.product==='string')for(const name of p.product.split(/\s+\+\s+/))add('name',name.replace(/\s+×\s+\d+$/,''));
 }
 return keys;
}
function websiteIdentity(row:any){
 const source=decode(row.payload),prepared=decode(row.prepared_payload);
 if(!row.prepared_payload)return source;
 // A prepared form often carries stock IDs but no SKU; preserve matching
 // source names/SKUs when the selected product still has the same name.
 const sourceNames=products(source),preparedNames=products(prepared);
 if([...preparedNames].some(k=>k.startsWith('name:')&&sourceNames.has(k)))return {...prepared,lines:source.lines};
 return prepared;
}
function overlap(a:Set<string>,b:Set<string>){return [...a].some(v=>b.has(v))}
export function matches(a:any,b:any){return overlap(new Set(phones(a)),new Set(phones(b)))&&overlap(products(a),products(b))}
export function activePhoneOrder(db:DatabaseSync,p:any,excludeWebsiteId?:string,excludeOrderId?:string){
 if(!phones(p).length||!products(p).size)return null;
 const parcel=activeParcels(db).find(o=>o.id!==excludeOrderId&&matches(p,decode(o.payload)));
 if(parcel)return {kind:'order',id:String(parcel.id)};
 const pending=db.prepare("SELECT id,payload,prepared_payload FROM youcan_orders WHERE deleted_at IS NULL AND local_order_id IS NULL AND duplicate_of IS NULL AND store_id IN (?,?) ORDER BY received_at,id").all(...websiteStoreIds());
 const row=pending.find(o=>o.id!==excludeWebsiteId&&!decode(o.payload).blocked&&matches(p,websiteIdentity(o)));
 return row?{kind:'website',id:String(row.id)}:null;
}
// Recover previously suppressed orders only when their original blocker is
// identifiable and the products are demonstrably different. Never reopen
// cancelled, deleted or already converted orders, or genuine duplicates.
export function reconcileWebsiteDuplicates(db:DatabaseSync,store:string){
 db.exec('BEGIN IMMEDIATE');
 try{
  const parcels=activeParcels(db);
  const scope=websiteStoreIds();
  const stores=scope.includes(store)?scope:[store,store];
  const rows=db.prepare('SELECT id,payload,prepared_payload,review_status,local_order_id,duplicate_of FROM youcan_orders WHERE store_id IN (?,?) AND deleted_at IS NULL ORDER BY received_at,id').all(...stores);
  const eligible=(row:any)=>!row.local_order_id&&!decode(row.payload).blocked;
  const seen=parcels.map(o=>({key:'order:'+o.id,p:decode(o.payload)}));
  const original=new Map([...seen,...rows.filter(eligible).map(r=>({key:'website:'+r.id,p:websiteIdentity(r)}))].map(o=>[o.key,o.p]));
  // Preserve the earliest matching blocker across both phone fields.
  const index=new Map<string,number>();
  function candidates(p:any){
   const ids:string[]=[];
   const keys=products(p);
   for(const phone of phones(p))for(const key of keys)ids.push(phone+'|'+key);
   return ids;
  }
  seen.forEach(({p},i)=>{for(const id of candidates(p))if(!index.has(id))index.set(id,i)});
  let count=0;
  for(const row of rows){
   if(!eligible(row))continue;
   const p=websiteIdentity(row);
   if(row.duplicate_of){
    const blocker=original.get(String(row.duplicate_of));
    if(!blocker||!products(p).size||!products(blocker).size||overlap(products(p),products(blocker)))continue;
    db.prepare('UPDATE youcan_orders SET duplicate_of=NULL WHERE id=? AND local_order_id IS NULL AND duplicate_of IS NOT NULL').run(row.id);
   }
   const ids=candidates(p);
   let first=seen.length;
   for(const id of ids)first=Math.min(first,index.get(id)??seen.length);
   const duplicate=seen[first];
   if(duplicate){db.prepare('UPDATE youcan_orders SET duplicate_of=? WHERE id=? AND local_order_id IS NULL AND duplicate_of IS NULL').run(duplicate.key,row.id);count++;}
   else {for(const id of ids)index.set(id,seen.length);seen.push({key:'website:'+row.id,p});}
  }
  db.exec('COMMIT');return count;
 }catch(e){db.exec('ROLLBACK');throw e}
}
