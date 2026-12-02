import {normalizeAtlasProductName} from './atlas-order-sync.ts';
import {isFailedShipment} from './atlas-shipment-attempts.ts';
import {legacyPack} from './upsell-commission.ts';

type Product = {id:string;sku:string;name:string};
type AtlasProduct = {stockId:string;sku:string;name:string};
type Parcel = {
 tracking:string|null;status:string;atlasState:number|null;atlasStateName?:string|null;
 productId:string|null;payload:string;
};
type Tally = {id:string;name:string;delivered:number;failed:number;pending:number};

export function productDeliveryRates(orders:Parcel[],products:Product[],stocks:AtlasProduct[]){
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
 const rows=new Map<string,Tally>();
 for(const order of orders){
  if(!order.tracking)continue;
  const failed=isFailedShipment(order.atlasStateName)||order.status==='cancelled';
  const payload=JSON.parse(order.payload);
  const historicalFailures=payload.atlasShipmentHistoryCode===order.tracking&&
   Number.isSafeInteger(payload.atlasFailedShipmentAttempts)?payload.atlasFailedShipmentAttempts:0;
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
   const row=rows.get(id)??{id,name:(sku&&bySku.get(sku)?.name)||name||entry.stockId||'',delivered:0,failed:0,pending:0};
   row.failed+=Math.max(historicalFailures,Number(failed));
   row.delivered+=Number(!failed&&order.atlasState===17);
   row.pending+=Number(!failed&&order.atlasState!==17);
   rows.set(id,row);
  }
 }
 return [...rows.values()].sort((a,b)=>
  (b.delivered+b.failed+b.pending)-(a.delivered+a.failed+a.pending)||a.name.localeCompare(b.name));
}
