import {createHash} from 'node:crypto';
import {checkoutFields,NATIVE_STORE,type StoredConfig} from '../../../ecommerce-model';
import {checkoutCatalog,db,getPublished,reservedStock} from '../../../../server/ecommerce';
import {refreshedAtlasStocks} from '../../../../server/atlas-stock-refresh';
import {activePhoneOrder} from '../../../../server/phone-orders';
import {enqueueWebsiteDispatch} from '../../../../server/website-dispatch-store';
import {assignWebsiteOrders} from '../../../../server/website-assignment';
import {queueConversions} from '../../../../server/ecommerce-events';
import {normalizeEmail} from '../../../rules';
import {websiteNote} from '../../../website-note';
import {sameOrigin} from '../../../../server/request-origin';
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const limited=(v:unknown)=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,250}$/.test(v)?v:undefined;
export async function POST(req:Request){
 try{
  const origin=req.headers.get('origin')??'';
  const u=new URL(origin);
  if(!sameOrigin(req)&&!(u.host===req.headers.get('host')&&(u.protocol==='https:'||process.env.NODE_ENV!=='production')))return reply({error:'Origine refusée'},403);
  const text=await req.text();if(text.length>6000)return reply({error:'Requête invalide'},413);
  const b=JSON.parse(text),sql=db(),row=getPublished(String(b.shop??''),String(b.slug??''));
  if(!row?.published)return reply({error:'Page indisponible'},404);
  const c:StoredConfig=JSON.parse(row.published),fields=checkoutFields(b,c);
  const existing=sql.prepare('SELECT e.*,y.payload FROM ecommerce_orders e JOIN youcan_orders y ON y.id=e.order_id WHERE e.order_id=?').get(fields.requestId);
  if(existing){
   const p=JSON.parse(String(existing.payload));
   if(existing.page_id!==row.id||p.phone!==fields.phone||p.fullname!==fields.fullname||p.address!==fields.address||p.cityId!==fields.cityId||existing.quantity!==fields.quantity)return reply({error:'Référence déjà utilisée'},409);
   return reply({id:fields.requestId,price:existing.price,quantity:existing.quantity,duplicate:true});
  }
  if(b.version!==createHash('sha256').update(row.published).digest('hex')||b.expectedPrice!==fields.price)return reply({error:'L’offre a changé. Rechargez la page.'},409);
  const ip=(req.headers.get('x-forwarded-for')??req.headers.get('x-real-ip')??'unknown').split(',')[0].trim().slice(0,100),rateKey=createHash('sha256').update(row.id+':'+ip).digest('hex'),now=Date.now();
  sql.prepare('DELETE FROM ecommerce_attempts WHERE expires_at<=?').run(now);
  const attempt=sql.prepare('INSERT INTO ecommerce_attempts VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1 RETURNING attempts').get(rateKey,now+600000);
  if(Number(attempt?.attempts)>12)return reply({error:'Trop de tentatives. Réessayez dans quelques minutes.'},429);
  const key=process.env.ATLAS_API_KEY;if(!key)return reply({error:'Commande momentanément indisponible.'},503);
  let directory:Awaited<ReturnType<typeof checkoutCatalog>>,snapshot:Awaited<ReturnType<typeof refreshedAtlasStocks>>;
  try{[directory,snapshot]=await Promise.all([checkoutCatalog(),refreshedAtlasStocks(key)]);}catch{return reply({error:'Le stock est momentanément indisponible.'},503);}
  const stock=snapshot.stocks.find(s=>s.stockId===c.stockId&&s.sku===c.sku),city=directory.cities.find(x=>x.id===fields.cityId);
  if(snapshot.stale||!stock||stock.frozen||stock.available<fields.quantity)return reply({error:'Offre momentanément indisponible.'},409);
  if(!city)return reply({error:'Choisissez une ville valide.'},400);
  if(c.atlasStoreId&&!directory.stores.some(s=>s.id===c.atlasStoreId)||!c.atlasStoreId&&directory.stores.length>1)return reply({error:'Boutique indisponible.'},409);
  const lines=[{productId:stock.stockId,name:stock.name,sku:stock.sku,quantity:fields.quantity,variant:''}];
  const draft={fullname:fields.fullname,phone:fields.phone,phone2:'',address:fields.address,cityName:city.name,cityId:city.id,price:fields.price,note:'',blocked:false,currency:'MAD',lines};
  const ref='FL-'+fields.requestId.slice(0,8).toUpperCase(),stamp=new Date().toISOString();
  const prepared={fulfillmentMode:'stock',...draft,storeId:c.atlasStoreId||directory.stores[0]?.id||'',product:stock.name,atlasStockId:stock.stockId,items:[{stockId:stock.stockId,quantity:fields.quantity}],quantity:fields.quantity,note:websiteNote('',ref,lines),openpackage:false,change:false,allowtry:false};
  const owner=normalizeEmail(process.env.OWNER_EMAIL??''),auto=c.autoDispatch&&!!owner;
  sql.exec('BEGIN IMMEDIATE');
  try{
   if(sql.prepare('SELECT 1 FROM ecommerce_orders WHERE order_id=?').get(fields.requestId)){sql.exec('ROLLBACK');return reply({error:'Commande déjà reçue. Vérifiez sa référence.'},409);}
   const current=sql.prepare('SELECT published FROM ecommerce_pages WHERE id=?').get(row.id);
   if(current?.published!==row.published){sql.exec('ROLLBACK');return reply({error:'L’offre a changé. Rechargez la page.'},409);}
   if(stock.available-reservedStock(c.stockId)<fields.quantity){sql.exec('ROLLBACK');return reply({error:'Offre momentanément indisponible.'},409);}
   if(activePhoneOrder(sql,draft)){sql.exec('ROLLBACK');return reply({error:'Ce numéro a déjà une commande en cours pour ce produit.'},409);}
   sql.prepare('INSERT INTO youcan_orders(id,store_id,remote_id,reference,payload,source_updated_at,received_at,hydrated,review_status,prepared_payload) VALUES(?,?,?,?,?,?,?,1,?,?)').run(fields.requestId,NATIVE_STORE,fields.requestId,ref,JSON.stringify(draft),stamp,stamp,auto?'confirmed':'new',JSON.stringify(prepared));
   sql.prepare('INSERT INTO ecommerce_orders VALUES(?,?,?,?,?)').run(fields.requestId,row.id,fields.quantity,fields.price,stamp);
   if(auto){const saved=sql.prepare('SELECT * FROM youcan_orders WHERE id=?').get(fields.requestId);enqueueWebsiteDispatch(sql,saved,{email:owner});}
   if(fields.consent&&(c.metaTokenCipher||c.tiktokTokenCipher))queueConversions(sql,c,{id:fields.requestId,phone:fields.phone,quantity:fields.quantity,price:fields.price,url:u.origin+'/shop/'+c.shop+'/'+c.slug,agent:(req.headers.get('user-agent')??'').slice(0,500),fbp:limited(b.fbp),fbc:limited(b.fbc),ttp:limited(b.ttp),ttclid:limited(b.ttclid)});
   sql.exec('COMMIT');
  }catch(e){sql.exec('ROLLBACK');throw e}
  if(!auto){try{assignWebsiteOrders(sql,NATIVE_STORE)}catch{/* the website inbox retries assignment */}}
  return reply({id:fields.requestId,price:fields.price,quantity:fields.quantity},201);
 }catch(e){
  const safe=(e as Error).message;
  if(safe==='Vérifiez le nom, numéro 06/07, ville, adresse et offre.'||safe==='Requête invalide.')return reply({error:safe},400);
  return reply({error:'La commande n’a pas pu être enregistrée. Réessayez.'},503);
 }
}
