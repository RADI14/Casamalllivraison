import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {localPhone} from '../app/morocco-phone.ts';
import {STOREEP_STORE} from './website-stores.ts';

export function verifyStoreep(raw:Buffer,header:string,key:string,now=Date.now(),timestampHeader=''){
 if(!key||header.length>1024)return false;
 const parts=header.split(',').map(p=>p.trim());
 const ts=parts.filter(p=>p.startsWith('t=')).map(p=>p.slice(2));
 if(ts.length!==1||!/^\d{10}$/.test(ts[0]!)||Math.abs(now/1000-Number(ts[0]))>300||timestampHeader&&timestampHeader!==ts[0])return false;
 const mac=createHmac('sha256',key).update(ts[0]+'.').update(raw).digest();
 return parts.some(p=>/^v1=[a-f0-9]{64}$/i.test(p)&&timingSafeEqual(mac,Buffer.from(p.slice(3),'hex')));
}
const txt=(v:unknown,max=1000)=>typeof v==='string'?v.trim().slice(0,max):typeof v==='number'&&Number.isSafeInteger(v)?String(v):'';
const flag=(v:unknown)=>v===true||v===1||v==='1'||v==='true';
const sku='QTAAAALBSLAW';
// Storeep's product_quantity is the physical quantity. Some offer payloads
// may report one bundle instead; the three known, fixed Kitchenstore offers
// are repaired only when quantity is one, never multiplied a second time.
export function storeepLine(item:any){
 const variant:string=Array.isArray(item.product_variants)?item.product_variants.map((v:any)=>txt(v?.value,100)).filter(Boolean).join(' / '):'';
 const code=txt(item.product_sku,100);
 const quantity=Number(item.product_quantity);
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000)throw Error('invalid quantity');
 let physical=quantity;
 if(code===sku&&quantity===1){
  const v=variant.normalize('NFKC').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
  if(/جوج\s+قط/.test(v))physical=2;
  else if(/3\s+قط/.test(v))physical=3;
 }
 return {productId:txt(item.product_id,100),name:txt(item.product_name,200),variant,sku:code,quantity:physical};
}
export function parseStoreep(raw:Buffer){
 // Node 24 supplies the original JSON token as context.source, preserving
 // legacy numeric Storeep IDs (which can be larger than JS's safe range).
 const body=JSON.parse(raw.toString('utf8'),(key,value,context?:{source?:string})=>typeof value==='number'&&/(?:^|_)id$/.test(key)&&/^\d{1,19}$/.test(context?.source??'')?context!.source:value);
 if(!body||typeof body!=='object'||Array.isArray(body))throw Error('invalid order body');
 if(body.type&&body.type!=='order-created')return null;
 if(body.store_id&&String(body.store_id)!==STOREEP_STORE.slice('storeep:'.length))throw Error('store mismatch');
 // Dashboard webhooks use event_data; app webhooks use data.
 const record=(v:unknown)=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const o=record(body.event_data)?body.event_data:record(body.data)?body.data:body;
 if(flag(o.order_is_test)||flag(o.order_is_abandoned)||o.order_status==='abandoned')return null;
 const id=txt(o.order_id,100),ref=txt(o.order_number,100)||id;
 if(!id||!ref||!Array.isArray(o.order_items)||!o.order_items.length||o.order_items.length>50)throw Error('missing order data');
 const currency=txt(o.order_currency,10).toUpperCase(),total=Number(o.order_total),price=Number(o.order_cod_amount??o.order_total);
 if(!currency||!Number.isFinite(total)||total<0||!Number.isFinite(price)||price<0||price>total)throw Error('invalid order amount');
 const lines=o.order_items.map(storeepLine);
 if(lines.some((l:ReturnType<typeof storeepLine>)=>!l.name))throw Error('missing product');
 const address=[o.customer_address1,o.customer_address2,o.customer_neighborhood,o.customer_district,o.customer_apartment,o.customer_floor].map(v=>txt(v)).filter(Boolean).join(', ').slice(0,1000);
 const phone=localPhone(txt(o.customer_phone,40)),phone2=localPhone(txt(o.customer_whatsapp,40));
 const payload={fullname:txt(o.customer_fullname,200),phone,phone2:phone2===phone?'':phone2,address,cityName:txt(o.customer_city,150),price:Math.round(price*100)/100,note:txt(o.customer_note),currency,blocked:['cancelled','canceled','refunded','closed','abandoned'].includes(txt(o.order_status).toLowerCase()),lines};
 return {id,ref,payload};
}
export function receiveStoreep(db:DatabaseSync,order:NonNullable<ReturnType<typeof parseStoreep>>,now=new Date().toISOString()){
 // Use the immutable order id and unique DB index to make retries idempotent.
 return db.prepare('INSERT INTO youcan_orders(id,store_id,remote_id,reference,payload,source_updated_at,received_at,hydrated) VALUES(?,?,?,?,?,?,?,1) ON CONFLICT(store_id,remote_id) DO NOTHING').run(randomUUID(),STOREEP_STORE,order.id,order.ref,JSON.stringify(order.payload),now,now);
}
