import {normalizeAtlasProductName} from './atlas-order-sync.ts';
import {moroccoDay} from './team-statistics.ts';
import {legacyPack} from './upsell-commission.ts';

type Product = {id:string;sku:string;name:string};
type AtlasProduct = {stockId:string;sku:string;name:string};
type Parcel = {
 tracking:string|null;status:string;atlasState:number|null;atlasStateName?:string|null;
 productId:string|null;payload:string;createdAt:string;syncedAt?:string|null;updatedAt?:string|null;
};
type Tally = {id:string;name:string;entered:number;delivered:number;failed:number;pending:number};

export function productDeliveryRates(orders:Parcel[],products:Product[],stocks:AtlasProduct[],month:string){
 const byId=new Map(products.map(product=>[product.id,product]));
 const bySku=new Map(products.filter(product=>product.sku).map(product=>[product.sku,product]));
 const byStock=new Map(stocks.map(stock=>[stock.stockId,stock]));
 const names=new Map<string,Set<string>>();
 for(const {name,sku} of [...products,...stocks]){
  if(!sku)continue;
  const normalized=normalizeAtlasProductName(name).toLowerCase();
  const matches=names.get(normalized)??new Set<string>();
  matches.add(sku);
  names.set(normalized,matches);
 }
 const byTracking=new Map<string,Parcel>();
 const withoutTracking:Parcel[]=[];
 const lastSeen=(order:Parcel)=>Math.max(
  Date.parse(order.syncedAt??'')||0,Date.parse(order.updatedAt??'')||0);
 for(const order of orders){
  const code=order.tracking?.trim().toUpperCase();
  if(!code){withoutTracking.push(order);continue;}
  const previous=byTracking.get(code);
  if(!previous||lastSeen(order)>lastSeen(previous))byTracking.set(code,order);
 }

 const rows=new Map<string,Tally>();
 for(const order of [...byTracking.values(),...withoutTracking]){
  if(moroccoDay(order.createdAt).slice(0,7)!==month)continue;
  const state=(order.atlasStateName??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const failed=/^(?:colis )?(?:retourn[eé]|refus[eé]|annul[eé])(?:e?s?)$|^(?:returned|refused|cancelled|canceled)$/.test(state)||order.status==='cancelled';
  const outcome=order.tracking?.trim()?(failed?'failed':order.atlasState===17?'delivered':'pending'):null;
  const payload=JSON.parse(order.payload);
  const label=normalizeAtlasProductName(payload.product);
  const pieces=label.split(/\s+\+\s+/);
  const itemName=(piece:string|undefined)=>piece?.replace(/\s+×\s*\d+$/u,'');
  const stockItems:{stockId?:string}[]=Array.isArray(payload.stockItems)?payload.stockItems:[];
  const mixed=stockItems.length>1||pieces.length>1&&pieces.every(piece=>itemName(piece)!==piece);
  const entries = mixed
   ? (stockItems.length>1?stockItems:pieces.map(()=>null)).map((item,index)=>{
     const stock=byStock.get(item?.stockId??'');
     return {sku:stock?.sku,name:stock?.name??(pieces.length>1?itemName(pieces[index]):undefined),
      stockId:item?.stockId};
    })
   : [{sku:byId.get(order.productId??'')?.sku||payload.atlasSku||byStock.get(stockItems[0]?.stockId??'')?.sku,
      name:byId.get(order.productId??'')?.name||byStock.get(stockItems[0]?.stockId??'')?.name||legacyPack(label)?.name||label,
      stockId:stockItems[0]?.stockId}];
  const seen=new Set<string>();
  for(const entry of entries){
   const name=normalizeAtlasProductName(entry.name);
   const normalized=name.toLowerCase();
   const matches=names.get(normalized);
   const sku=entry.sku||(matches?.size===1?[...matches][0]:undefined);
   const id=sku?'sku:'+sku:name?'name:'+normalized:entry.stockId?'stock:'+entry.stockId:'unknown';
   if(seen.has(id))continue;
   seen.add(id);
   const row=rows.get(id)??{id,name:(sku&&bySku.get(sku)?.name)||name||entry.stockId||'',entered:0,delivered:0,failed:0,pending:0};
   row.entered++;
   if(outcome)row[outcome]++;
   rows.set(id,row);
  }
 }
 return [...rows.values()].sort((a,b)=>
  b.entered-a.entered||a.name.localeCompare(b.name));
}
