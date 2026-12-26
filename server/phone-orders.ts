import type {DatabaseSync} from 'node:sqlite';
import {websiteStoreIds} from './website-stores.ts';
import {duplicatePhone} from '../app/duplicate-order-rules.ts';
export const decode=(raw:unknown)=>{try{const p=JSON.parse(String(raw));return p&&typeof p==='object'&&!Array.isArray(p)?p:{}}catch{return {}}};
export const phones=(p:any)=>{
 const values=(v:any)=>[duplicatePhone(v?.phone),duplicatePhone(v?.phone2)].filter(p=>/^0[67]\d{8}$/.test(p));
 const current=values(p),all=new Set(current);
 // A prepared form can omit the second source number. Retain it only
 // when the two identities still share a verified phone.
 if(Array.isArray(p?.duplicateAliases))for(const alias of p.duplicateAliases){
  const original=values(alias);if(original.some(phone=>current.includes(phone)))for(const phone of original)all.add(phone);
 }
 return [...all];
};
function activeParcels(db:DatabaseSync){
 return db.prepare("SELECT o.id,o.payload,o.atlas_state_name AS state,y.payload AS source_payload FROM orders o LEFT JOIN youcan_orders y ON y.local_order_id=o.id WHERE o.atlas_state IS NOT 17").all().filter(o=>{
  const state=String(o.state??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return !['livre','livree','delivered'].includes(state);
 });
}
// Compare product identities independently of quantity/offer and phone formatting.
const norm=(v:unknown)=>typeof v==='string'?v.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' '):'';
const nameNorm=(v:unknown)=>norm(v).normalize('NFD').replace(/\p{M}|[\u0640\u200b-\u200f\u202a-\u202e\ufeff]/gu,'').normalize('NFC');
// Quantity offers may arrive in any product name, including website lines.
// Keep the original key too, and strip only explicit multiplier suffixes.
function baseOfferName(value:string){
 return value.replace(/(?:\s+x\s*[0-9٠-٩۰-۹]+|\s*×\s*[0-9٠-٩۰-۹]+|\s*\(\s*[x×]\s*[0-9٠-٩۰-۹]+\s*\))$/u,'').trim();
}
export const websitePendingConflict={error:'Une commande Website existe pour ce numéro. Produit en cours de vérification : réessayez après l’importation.',code:'website_product_pending'};
function parcelIdentity(row:any){
 const p=decode(row.payload);
 return row.source_payload?{...p,duplicateAliases:[decode(row.source_payload)]}:p;
}
export function products(p:any):Set<string>{
 const keys=new Set<string>();
 const add=(kind:string,v:unknown)=>{const value=kind==='name'?nameNorm(v):norm(v);if(value){keys.add(kind+':'+value);if(kind==='name'){const base=baseOfferName(value);if(base)keys.add('name:'+base)}}};
 if(Array.isArray(p.lines))for(const line of p.lines){add('sku',line?.sku);add('name',line?.name);add('productId',line?.productId)}
 const items=p.stockItems??p.items;
 if(Array.isArray(items))for(const item of items){add('stock',item?.stockId);add('sku',item?.sku);add('name',item?.name)}
 add('stock',p.atlasStockId);add('sku',p.atlasSku);add('sku',p.sku);add('stock',p.stockId);
 if(!(Array.isArray(p.lines)&&p.lines.length)&&typeof p.product==='string')for(const name of p.product.split(/\s+\+\s+/))add('name',name);
 // The website source is retained after conversion even if the warehouse
 // title/SKU differs. Compare its product identity, not its obsolete phone.
 if(Array.isArray(p.duplicateAliases))for(const alias of p.duplicateAliases){
  if(alias&&typeof alias==='object')for(const key of products({...alias,duplicateAliases:undefined}))keys.add(key);
 }
 return keys;
}
export function websiteIdentity(row:any){
 const source=decode(row.payload),prepared=decode(row.prepared_payload);
 if(!row.prepared_payload)return source;
 // Keep both the actual selected stock and the stable incoming product
 // identifiers; changes to the offer title/SKU must not bypass the guard.
 return {...prepared,duplicateAliases:[source]};
}
function overlap(a:Set<string>,b:Set<string>){return [...a].some(v=>b.has(v))}
export function matches(a:any,b:any){return overlap(new Set(phones(a)),new Set(phones(b)))&&overlap(products(a),products(b))}
// A source-only product ID is not comparable to a warehouse selection.
// A partial import cannot establish that another product is different.
function unresolvedWebsiteProduct(row:any){
 if(!row.hydrated)return true;
 const p=decode(row.prepared_payload??row.payload);
 const comparable=(v:any)=>[...products(v)].some(key=>!key.startsWith('productId:'));
 if(Array.isArray(p.lines)&&p.lines.length)return p.lines.some((line:any)=>!comparable({lines:[line]}));
 const items=p.stockItems??p.items;
 if(Array.isArray(items)&&items.length)return items.some((item:any)=>!comparable({stockItems:[item]}));
 return !comparable(p);
}
export function activePhoneOrder(db:DatabaseSync,p:any,excludeWebsiteId?:string,excludeOrderId?:string){
 if(!phones(p).length||!products(p).size)return null;
 const parcel=activeParcels(db).find(o=>o.id!==excludeOrderId&&matches(p,parcelIdentity(o)));
 if(parcel)return {kind:'order',id:String(parcel.id)};
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='order_duplicate_edit_reservations'").get()){
  // An Atlas edit may already be in progress while its local order still
  // has the old phone/product. Reserve the new identity until reconciled.
  const edit=db.prepare('SELECT order_id,payload FROM order_duplicate_edit_reservations').all().find(o=>o.order_id!==excludeOrderId&&matches(p,decode(o.payload)));
  if(edit)return {kind:'order',id:String(edit.order_id)};
 }
 const pending=db.prepare("SELECT id,payload,prepared_payload,hydrated,review_status FROM youcan_orders WHERE deleted_at IS NULL AND local_order_id IS NULL AND duplicate_of IS NULL AND store_id IN (?,?) ORDER BY received_at,id").all(...websiteStoreIds());
 const eligible=pending.filter(o=>o.id!==excludeWebsiteId&&!decode(o.payload).blocked);
 const row=eligible.find(o=>matches(p,websiteIdentity(o)));
 if(row)return {kind:'website',id:String(row.id)};
 const phoneSet=new Set(phones(p));
 const unresolved=eligible.find(o=>o.review_status!=='cancelled'&&unresolvedWebsiteProduct(o)&&[...phones(websiteIdentity(o)),...phones(decode(o.payload))].some(phone=>phoneSet.has(phone)));
 // This is a temporary hold, not a confirmed duplicate; never suppress it
 // in reconcileWebsiteDuplicates. Once hydrated, distinct products can pass.
 return unresolved?{kind:'website_pending',id:String(unresolved.id)}:null;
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
  const seen=parcels.map(o=>({key:'order:'+o.id,p:parcelIdentity(o)}));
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

// Aggregate only; no customer details or order contents are logged.
export function auditDuplicateOrders(db:DatabaseSync){
 const index=new Map<string,string>(),matched=new Set<string>(),seen=new Set<string>();
 for(const row of activeParcels(db)){
  const id=String(row.id);if(seen.has(id))continue;seen.add(id);
  const p=parcelIdentity(row);
  for(const phone of phones(p))for(const product of products(p)){
   const key=JSON.stringify([phone,product]),first=index.get(key);
   if(first&&first!==id){matched.add(first);matched.add(id)}else index.set(key,id);
  }
 }
 const repeatedTracking=db.prepare("SELECT COUNT(*) AS n FROM (SELECT tracking FROM orders WHERE tracking IS NOT NULL AND tracking<>'' GROUP BY tracking HAVING COUNT(*)>1)").get();
 return {activeOrders:seen.size,possibleDuplicateOrders:matched.size,repeatedTrackingGroups:Number(repeatedTracking?.n??0)};
}
