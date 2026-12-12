import {getSqlite} from '../../../server/sqlite';
import {sameOrigin} from '../../../server/request-origin';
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
 const db=trackingDb();
 const states=new Map(db.prepare('SELECT * FROM wy_dashboard_status').all().map(r=>[String(r.id),r]));
 const atlasOrders=input.orders.filter(o=>JSON.parse(o.payload).carrier!=='withyou');
 const transit=inventoryValue(atlasOrders.filter(isOpenParcel).map(purchaseCost));
 const inventory={stock:snapshot?stock:null,stockAsOf:snapshot?.updatedAt,transit};
 const dashboard=simpleDashboard(input,month,undefined,from&&to?{from,to}:undefined);
 const deliveryRates=productDeliveryRates(input.orders,input.products,snapshot?.stocks??[],dashboard.tableMonth);
 const blank=()=>dashboard.dailyDeliveries.map(({date})=>({date,entered:0,count:0}));
 const atlasDays=blank(),wyDays=blank();
 const parcels:{id:string;ref:string;state:string;date:string;created:string}[]=[];
 const costs:(number|null)[]=[];
 let unknown=0,undated=0;
 for(const o of input.orders){
  const payload=JSON.parse(o.payload),wy=payload.carrier==='withyou',days=wy?wyDays:atlasDays;
  const created=moroccoDay(o.createdAt),entry=days.find(d=>d.date===created);
  if(entry)entry.entered++;
  if(o.status==='cancelled')continue;
  let delivery='';
  if(wy){
   const row=states.get(o.id),state=String(row?.state||''),date=String(row?.day||'');
   parcels.push({id:o.id,ref:payload.withyouCode||o.id,state,date,created});
   if(state==='delivered')delivery=date;
   else if(state==='transit')costs.push(purchaseCost(o));
   else if(!state)unknown++;
  }else if(o.tracking&&o.atlasState===17){
   const at=deliveryTimestamp(payload.atlasDeliveredAt);
   if(at)delivery=moroccoDay(at);else undated++;
  }
  if(delivery){const d=days.find(x=>x.date===delivery);if(d)d.count++}
 }
 const manual=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='wy_records'").get()
 ?db.prepare("SELECT ref,units,updated FROM wy_records WHERE kind='stock'").all():[];
 const price=new Map(input.products.map(p=>[p.sku.trim().toUpperCase(),p.costCents]));
 const wyStock=manual.length?inventoryValue(manual.filter(r=>Number(r.units)>0).map(r=>{
  const unit=price.get(String(r.ref).trim().toUpperCase());
  return unit==null?null:unit*Number(r.units);
 })):null;
 const atlas={dailyDeliveries:atlasDays,undated,inventory};
 const withyou={dailyDeliveries:wyDays,undated:0,unknown,parcels,inventory:{stock:wyStock,stockAsOf:manual.length?Math.max(...manual.map(r=>Date.parse(String(r.updated)))):undefined,transit:inventoryValue(costs)}};
 return Response.json({...dashboard,deliveryRates,inventory,atlas,withyou},{headers:{'Cache-Control':'private, no-store'}});
}

function inventoryValue(costs:(number|null)[]){
 let cents=0,missing=0;
 for(const cost of costs){
  if(cost===null||!Number.isSafeInteger(cost)||cost<0)missing++;
  else cents+=cost;
 }
 return {cents,missing};
}

function trackingDb(){
 const db=getSqlite().connection;
 db.exec("CREATE TABLE IF NOT EXISTS wy_dashboard_status(id TEXT PRIMARY KEY,state TEXT NOT NULL,day TEXT NOT NULL)");
 return db;
}
export async function POST(req:Request){
 if(!sameOrigin(req)||(await getActor())?.role!=='admin')return Response.json({}, {status:403});
 const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
 const bad=()=>Response.json({}, {status:400});
 if(!b||typeof b.id!=='string'||typeof b.state!=='string'||!['delivered','transit','closed',''].includes(b.state))return bad();
 const db=trackingDb(),o=db.prepare('SELECT created_at,payload,status FROM orders WHERE id=?').get(b.id);
 if(!o||o.status==='cancelled'||JSON.parse(String(o.payload)).carrier!=='withyou')return bad();
 const day=b.state==='delivered'?String(b.date):'';
 if(b.state==='delivered'&&(!validDay(day)||day<moroccoDay(String(o.created_at))||day>moroccoDay(new Date())))return bad();
 db.prepare('INSERT INTO wy_dashboard_status(id,state,day) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,day=excluded.day').run(b.id,b.state,day);
 return Response.json({ok:true});
}
