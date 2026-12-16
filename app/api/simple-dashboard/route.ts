import {financialReport} from '../../finance-rules';
import {expenseCategory} from '../../expense-rules';
import {enrichDeliveryDate} from '../../../server/atlas-delivery-date';
import {getSqlite} from '../../../server/sqlite';
import {normalizeAtlasProductName} from '../../atlas-order-sync';
import {legacyPack} from '../../upsell-commission';
import {deliveryTimestamp} from '../../delivery-date-rules';
import {refreshedAtlasStocks} from '../../../server/atlas-stock-refresh';
import {productDeliveryRates} from '../../product-delivery-rates';
import {isOpenParcel} from '../../business-controls-rules';
import {purchaseCost} from '../../purchase-cost';
import {getActor} from '../../access';
import {loadOperations} from '../../../server/operations-data';
import {simpleDashboard} from '../../simple-dashboard-rules';
import {moroccoDay,validDay} from '../../team-statistics';
export async function GET(req:Request){
 if((await getActor())?.role!=='admin')return Response.json({error:'Accès administrateur requis'},{status:403});
 const params=new URL(req.url).searchParams,month=params.get('month')||moroccoDay(new Date()).slice(0,7);
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))return Response.json({error:'Mois invalide.'},{status:400});
 const from=params.get('from'),to=params.get('to');
 if((from!==null||to!==null)&&(!from||!to||!validDay(from)||!validDay(to)||from>to))return Response.json({error:'Période invalide.'},{status:400});
 const key=process.env.ATLAS_API_KEY;
 const [input,snapshot]=await Promise.all([loadOperations(),key?refreshedAtlasStocks(key).catch(()=>null):null]);
 const unitCosts=new Map(input.products.map(product=>[product.sku,product.costCents]));
 const stock=inventoryValue((snapshot?.stocks??[]).filter(row=>row.available>0).map(row=>{
  const cost=row.sku?unitCosts.get(row.sku):null;
  return cost==null?null:cost*row.available;
 }));
 const atlasOrders=input.orders.filter(o=>JSON.parse(o.payload).carrier!=='withyou');
 // Retry missing carrier events independently of the full sync cursor.
 if(key){
  const candidates=atlasOrders.filter(o=>o.tracking&&o.status!=='cancelled'&&o.atlasState===17&&!deliveryTimestamp(JSON.parse(o.payload).atlasDeliveredAt))
   .sort((a,b)=>(Date.parse(JSON.parse(a.payload).atlasDeliveryHistoryCheckedAt)||0)-(Date.parse(JSON.parse(b.payload).atlasDeliveryHistoryCheckedAt)||0));
  for(const o of candidates.slice(0,2)){
   const payload=JSON.parse(o.payload);
   const checked=payload.atlasDeliveryHistoryCheckedAt;
   await enrichDeliveryDate(key,o.tracking,payload,17);
   if(checked===payload.atlasDeliveryHistoryCheckedAt)continue;
   const next=JSON.stringify(payload);
   const result=getSqlite().connection.prepare("UPDATE orders SET payload=? WHERE id=? AND tracking=? AND atlas_state=17 AND payload=? AND status!='cancelled' AND NOT EXISTS (SELECT 1 FROM order_edit_locks WHERE order_id=orders.id AND expires_at>?)").run(next,o.id,o.tracking,o.payload,Date.now());
   if(result.changes)o.payload=next;
  }
 }
 const products=input.products.map(x=>({id:String(x.id),sku:String(x.sku),name:x.name,cost:x.costCents}));
 const byId=new Map(products.map(p=>[p.id,p])),bySku=new Map(products.map(p=>[p.sku,p])),names=new Map<string,Set<string>>(),stocks=new Map<string,string>();
 for(const item of [...products,...(snapshot?.stocks??[])]){
  const name=normalizeAtlasProductName(item.name);
  if(!item.sku)continue;
  if('stockId' in item&&item.stockId)stocks.set(String(item.stockId),item.sku);
  if(!name)continue;
  if(!names.has(name))names.set(name,new Set());
  names.get(name)!.add(item.sku);
 }
 const named=(name:string)=>{const skus=names.get(normalizeAtlasProductName(name));return skus?.size===1?bySku.get([...skus][0]):undefined};
 const valid=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=1&&Number(n)<=1000;
 // Older Atlas parcels retain the combined product label after item IDs are lost.
 // Only use it when each component resolves uniquely and the quantities add up.
 const legacyMixedTotal=(label:unknown,quantity:number)=>{
  if(typeof label!=='string')return null;
  const parts=label.trim().split(/\s+\+\s+/u);
  if(parts.length<2)return null;
  let units=0,total=0;
  for(const part of parts){
   const explicit=/^(.+?)\s+[x×]\s*(\d+)\s*$/iu.exec(part);
   const amount=explicit?Number(explicit[2]):1;
   const item=named(explicit?explicit[1]:part);
   if(!item||!valid(amount))return null;
   units+=amount;
   total+=item.cost*amount;
  }
  return units===quantity?total:null;
 };

 const transitRows=atlasOrders.filter(isOpenParcel);
 const transitCosts=transitRows.map(row=>{
  const saved=purchaseCost(row);
  if(saved!==null)return saved;
  const p=JSON.parse(row.payload);
  if(!valid(p.quantity))return null;
  const linked=byId.get(row.productId);
  if(Array.isArray(p.stockItems)&&p.stockItems.length){
   let units=0,sum=0;
   const seen=new Set<string>();
   for(const item of p.stockItems){
    if(!item?.stockId||seen.has(item.stockId)||!valid(item.quantity))return null;
    seen.add(item.stockId);
    const sku=stocks.get(item.stockId);
    const product=sku?bySku.get(sku):p.stockItems.length===1?linked??bySku.get(p.atlasSku):undefined;
    if(!product||!Number.isSafeInteger(product.cost))return null;
    units+=item.quantity;sum+=item.quantity*product.cost;
   }
   return units===p.quantity?sum:null;
  }
  // Legacy Atlas labels omit the colour or apply the multiplier to the whole pair.
  if(!row.productId&&!p.atlasSku){
   const label=normalizeAtlasProductName(p.product);
   if(label===normalizeAtlasProductName('Bubble mousse شامبو الشيب')){
    const black=unitCosts.get('BUBBLEMO-ASW'),brown=unitCosts.get('BUBBLEMO-BNY');
    if(Number.isSafeInteger(black)&&black===brown)return black*p.quantity;
   }
   if(p.quantity===4&&label===normalizeAtlasProductName('سنام الجمل + مدفئة الركبة الشتوية مبطنة بالفرو - x2')){
    const cream=unitCosts.get('SNAMALJML'),warmer=unitCosts.get('MDFYAALRKBAA');
    if(Number.isSafeInteger(cream)&&Number.isSafeInteger(warmer))return 2*(cream+warmer);
   }
  }
  const pack=legacyPack(p.product);
  const product=linked??(p.atlasSku?bySku.get(p.atlasSku):row.productId?undefined:named(p.product)??(pack?named(pack.name):undefined));
  if(!product)return !row.productId&&!p.atlasSku?legacyMixedTotal(p.product,p.quantity):null;
  if(!Number.isSafeInteger(product.cost)||p.atlasSku&&p.atlasSku!==product.sku)return null;
  return product.cost*(p.quantity===1&&pack&&named(pack.name)?.sku===product.sku?pack.quantity:p.quantity);
 });
 const transit=inventoryValue(transitCosts);
 const inventory={stock:snapshot?stock:null,stockAsOf:snapshot?.updatedAt,transit};
 const dashboard=simpleDashboard(input,month,undefined,from&&to?{from,to}:undefined);
 const webIds=new Set(getSqlite().connection.prepare('SELECT local_order_id FROM youcan_orders WHERE local_order_id IS NOT NULL').all().map(row=>String(row.local_order_id)));
 const wa={entered:0,delivered:0,dayEntered:0,dayDelivered:0,ads:0,adEntries:0,mixed:false};
 const waDelivered:typeof input.orders=[];
 const waMembers=new Set<string>(),siteMembers=new Set<string>();
 const selected=dashboard.tableDay,period=dashboard.tableMonth;
 for(const order of input.orders){
  const created=moroccoDay(order.createdAt);
  const at=order.tracking&&order.atlasState===17&&order.status!=='cancelled'?deliveryTimestamp(JSON.parse(order.payload).atlasDeliveredAt):null;
  const delivered=at?moroccoDay(at):'';
  const enteredHere=created.slice(0,7)===period, deliveredHere=delivered.slice(0,7)===period;
  if(!enteredHere&&!deliveredHere)continue;
  const email=(order.createdEmail??'').trim().toLowerCase();
  if(webIds.has(order.id)){if(email)siteMembers.add(email);continue}
  if(email)waMembers.add(email);
  if(enteredHere)wa.entered++;
  if(deliveredHere){wa.delivered++;waDelivered.push(order)}
  if(created===selected)wa.dayEntered++;
  if(delivered===selected)wa.dayDelivered++;
 }
 for(const expense of input.expenses){
  const email=(expense.memberEmail??'').trim().toLowerCase();
  if(!email||!waMembers.has(email)||expenseCategory(expense)!=='ads'||(expense.accountingMonth||expense.date.slice(0,7))!==period)continue;
  if(siteMembers.has(email)){wa.mixed=true;continue}
  wa.ads+=expense.amountCents;wa.adEntries++;
 }
 // The selection above uses the actual delivery month, not the creation month.
 const waNet=financialReport(input.products,waDelivered,[],[]).total.net;
 const profit=waNet===null||!wa.adEntries?null:waNet-wa.ads;
 const deliveryRates=productDeliveryRates(input.orders,input.products,snapshot?.stocks??[],dashboard.tableMonth);
 const blank=()=>dashboard.dailyDeliveries.map(({date})=>({date,entered:0,count:0}));
 const atlasDays=blank();
 let undated=0;
 for(const o of atlasOrders){
  const payload=JSON.parse(o.payload),days=atlasDays;
  const created=moroccoDay(o.createdAt),entry=days.find(d=>d.date===created);
  if(entry)entry.entered++;
  if(o.status==='cancelled')continue;
  let delivery='';
  if(o.tracking&&o.atlasState===17){
   const at=deliveryTimestamp(payload.atlasDeliveredAt);
   if(at)delivery=moroccoDay(at);else undated++;
  }
  if(delivery){const d=days.find(x=>x.date===delivery);if(d)d.count++}
 }
 const atlas={dailyDeliveries:atlasDays,undated,inventory};
 return Response.json({...dashboard,wa:{...wa,profit},deliveryRates,inventory,atlas},{headers:{'Cache-Control':'private, no-store'}});
}

function inventoryValue(costs:(number|null)[]){
 let cents=0,missing=0;
 for(const cost of costs){
  if(cost===null||!Number.isSafeInteger(cost)||cost<0)missing++;
  else cents+=cost;
 }
 return {cents,missing};
}

