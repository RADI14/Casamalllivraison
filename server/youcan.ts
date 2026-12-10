import {createHmac,timingSafeEqual,createHash,randomBytes,createCipheriv,createDecipheriv,randomUUID} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
export const origin='https://api.youcan.shop';
export const secret=()=>process.env.YOUCAN_CLIENT_SECRET??'';
export const storeId=()=>process.env.YOUCAN_STORE_ID??'';
export function verifyYoucan(body:string,signature:string,key:string){if(!key||! /^[a-f0-9]{64}$/i.test(signature))return false;const expected=createHmac('sha256',key).update(body).digest();return timingSafeEqual(expected,Buffer.from(signature,'hex'))}
export function seal(value:string,key:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',createHash('sha256').update(key).digest(),iv);const bytes=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64')}
export function unseal(value:string,key:string){const b=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',createHash('sha256').update(key).digest(),b.subarray(0,12));cipher.setAuthTag(b.subarray(12,28));return Buffer.concat([cipher.update(b.subarray(28)),cipher.final()]).toString('utf8')}
export async function youcanRequest(token:string,path:string,body?:any){
 const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error('YouCan indisponible ('+r.status+'). Réessayez ou reconnectez le magasin.');return r.json() as Promise<any>;
}
export function connection(db:DatabaseSync){const c=db.prepare('SELECT * FROM youcan_connections WHERE store_id=?').get(storeId()) as any;if(!c||c.expires_at<Date.now())throw Error('Connectez ou reconnectez YouCan avant de synchroniser.');return unseal(c.token_cipher,secret())}
export async function activateYoucan(token:string){
 for(const event of ['order.created','order.updated','app.uninstalled']){
 const hook=await youcanRequest(token,'/resthooks/subscribe',{event,target_url:'https://fastlivraison.com/api/youcan/webhook'});
 if(typeof (hook.data??hook)?.id!=='string')throw Error('Activation des notifications YouCan non confirmée.');
 }
}
const text=(v:any,max=1000)=>typeof v==='string'?v.slice(0,max):'';
const unwrap=(value:any)=>value?.data??value;
function addressText(value:any){
 const address=unwrap(value);if(typeof address==='string')return text(address).trim();
 if(!address||typeof address!=='object'||Array.isArray(address))return '';
 const first=[address.first_line,address.address,address.address1,address.line1].find(v=>typeof v==='string'&&v.trim());
 const second=[address.second_line,address.address2,address.line2].find(v=>typeof v==='string'&&v.trim());
 return [first,second].filter(Boolean).map(v=>v.trim()).join(', ').slice(0,1000);
}
// Convert an explicitly named offer to physical units once, at intake.
// Numeric prices, model names and unrelated variation values are not quantities.
export function youcanPhysicalQuantity(value:any,variations:any){
 const ordered=Number(value);
 if(!Number.isInteger(ordered)||ordered<1)return ordered;
 const labels=variations&&typeof variations==='object'?Object.values(variations):[];
 const counts=new Set<number>();
 for(const label of labels){
  if(typeof label!=='string')continue;
  const v=label.normalize('NFKC').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).trim();
  const arabic=v.match(/^(?:عرض\s+)?(واحدة|واحد|جوج|ثلاثة|ثلاث|ربعة|أربعة|اربعة|خمسة)(?=\s|ب|$)/);
  const words:Record<string,number>={واحدة:1,واحد:1,جوج:2,ثلاثة:3,ثلاث:3,ربعة:4,أربعة:4,اربعة:4,خمسة:5};
  const numeric=v.match(/^(?:pack|lot)\s*(?:de\s*)?(\d+)\b/i)??v.match(/^(\d+)\s*(?:pi[eè]ces?|pcs?|unit[eé]s?|قطع|قطعة)(?=\s|$)/i);
  const count=arabic?words[arabic[1]]:numeric?Number(numeric[1]):1;
  if(count>1&&count<=9)counts.add(count);
 }
 if(counts.size>1)throw Error('Quantité de l’offre YouCan ambiguë. Vérifiez les variantes.');
 return ordered*([...counts][0]??1);
}
export function youcanAddress(value:string){
 const address=value.trim().replace(/^(?:(?:adresse|العنوان)(?:\s*[:：-]\s*|\s+))+/iu,'').trim();
 if(!address)return '';
 const prefix=/[\u0621-\u063a\u0641-\u064a]/u.test(address)?'العنوان: ':'Adresse : ';
 return (prefix+address).slice(0,1000);
}
export function orderDraft(o:any){
 const customer=unwrap(o.customer)??{},shipping=unwrap(o.shipping)??{};
 const candidates=[shipping.address,o.shipping_address,customer.address,customer.default_address].map(unwrap);
 const address=candidates.find(v=>addressText(v))??candidates.find(v=>v&&typeof v==='object'&&!Array.isArray(v))??{};
 const lines=o.variants?.data??o.variants??[];
 // Derive the COD from the original YouCan total on every import, never from
 // the previously adjusted price, so webhook retries cannot add another dirham.
 const currency=text(o.currency||o.customer_currency?.code||'MAD',10),total=Number(o.total);
 const price=Number.isFinite(total)&&total>0?Math.round(total*100+(currency==='MAD'?100:0))/100:0;
 return {fullname:text(address.full_name||[address.first_name,address.last_name].filter(Boolean).join(' ')||customer.full_name||[customer.first_name,customer.last_name].filter(Boolean).join(' ')),phone:text(address.phone||customer.phone,40),phone2:'',address:youcanAddress(addressText(address)||text(customer.region).trim().replace(/&#(?:34|x22);|&quot;/gi,'"').replace(/&#(?:39|x27);|&apos;/gi,"'").replace(/&amp;/gi,'&')),cityName:text(address.city?.name||address.city||customer.city,150),price,note:text(o.notes),blocked:['cancelled','canceled','refunded','closed'].includes(String(o.status_object?.slug??o.status_new??'').toLowerCase()),currency,lines:Array.isArray(lines)?lines.slice(0,50).map((line:any)=>({productId:text(line.variant?.product?.id||line.variant?.product_id||line.product?.id,100),name:text(line.variant?.product?.name||line.product?.name||line.name,200),variant:Object.values(line.variant?.variations??{}).filter(v=>typeof v==='string'&&v!=='default').map(v=>text(v,100)).join(' / '),sku:text(line.variant?.sku||line.sku,100),quantity:youcanPhysicalQuantity(line.quantity,line.variant?.variations)})):[]};
}
export function receiveYoucan(db:DatabaseSync,o:any,eventAt:string,hydrated=false){
 if(typeof o?.id!=='string'||! /^[a-zA-Z0-9-]{1,100}$/.test(o.id))throw Error('Invalid order ID');
 const stamp=typeof o.updated_at==='string'&&Number.isFinite(Date.parse(o.updated_at))?new Date(o.updated_at).toISOString():eventAt;
 const payload=JSON.stringify(orderDraft(o));
 db.prepare(`INSERT INTO youcan_orders(id,store_id,remote_id,reference,payload,source_updated_at,received_at,hydrated) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(store_id,remote_id) DO UPDATE SET review_status=CASE WHEN youcan_orders.review_status='cancelled' THEN 'cancelled' WHEN youcan_orders.payload<>excluded.payload THEN 'new' ELSE youcan_orders.review_status END,prepared_payload=CASE WHEN youcan_orders.payload<>excluded.payload THEN NULL ELSE youcan_orders.prepared_payload END,payload=excluded.payload,reference=excluded.reference,source_updated_at=excluded.source_updated_at,hydrated=excluded.hydrated WHERE youcan_orders.local_order_id IS NULL AND youcan_orders.deleted_at IS NULL AND excluded.source_updated_at>=youcan_orders.source_updated_at AND (excluded.hydrated=1 OR youcan_orders.hydrated=0)`).run(randomUUID(),storeId(),o.id,String(o.ref??o.id).slice(0,100),payload,stamp,new Date().toISOString(),hydrated?1:0);
}
// Orders retain a SKU snapshot. Read the current variant by its stable ID so
// orders placed before the merchant configured Atlas SKUs can still be linked.
export function currentVariantSku(line:any,product:any){
 const variant=unwrap(line.variant)??{},p=unwrap(product),variants=unwrap(p?.variants);
 if(!Array.isArray(variants))return '';
 const byId=variants.filter(v=>typeof variant.id==='string'&&v.id===variant.id);
 if(byId.length)return byId.length===1?text(byId[0].sku,100).trim():'';
 const signature=(v:any)=>v&&typeof v==='object'&&!Array.isArray(v)?JSON.stringify(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):'';
 const wanted=signature(variant.variations);
 const matches=wanted&&wanted!=='{}'?variants.filter(v=>signature(v.variations)===wanted):[];
 return matches.length===1?text(matches[0].sku,100).trim():'';
}
const productSkuCache=new Map<string,{until:number;value:any}>();
async function currentProduct(token:string,id:string){
 const key=storeId()+':'+id,cached=productSkuCache.get(key);if(cached&&cached.until>Date.now())return cached.value;
 const value=await youcanRequest(token,'/products/'+encodeURIComponent(id)+'?include=variants');
 if(productSkuCache.size>=100)productSkuCache.delete(productSkuCache.keys().next().value!);
 productSkuCache.set(key,{until:Date.now()+300000,value});return value;
}
export async function hydrateYoucan(db:DatabaseSync,id:string){
 const token=connection(db),response=await youcanRequest(token,'/orders/'+encodeURIComponent(id)+'?include=customer,variants,shipping'),o=unwrap(response);
 const lines=unwrap(o.variants);
 const reads=new Map<string,Promise<any>>();
 if(Array.isArray(lines))await Promise.all(lines.slice(0,9).map(async line=>{
  const variant=unwrap(line.variant),productId=unwrap(variant?.product)?.id??variant?.product_id;
  if(typeof productId!=='string'||! /^[a-zA-Z0-9-]{1,100}$/.test(productId))return;
  try{if(!reads.has(productId))reads.set(productId,currentProduct(token,productId));const sku=currentVariantSku(line,await reads.get(productId));if(sku&&variant)variant.sku=sku}catch{/* Preserve the order when the product has been removed or cannot be read. */}
 }));
 receiveYoucan(db,o,new Date().toISOString(),true);
}
