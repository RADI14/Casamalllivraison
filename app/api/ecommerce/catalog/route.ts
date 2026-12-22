import {checkoutCatalog,getPublished,reservedStock} from '../../../../server/ecommerce';
import {refreshedAtlasStocks} from '../../../../server/atlas-stock-refresh';
import type {StoredConfig} from '../../../ecommerce-model';
export async function GET(req:Request){
 const q=new URL(req.url).searchParams,row=getPublished(q.get('shop')??'',q.get('slug')??'');
 if(!row?.published)return Response.json({error:'Page indisponible'},{status:404});
 try{
  const c:StoredConfig=JSON.parse(row.published),key=process.env.ATLAS_API_KEY;if(!key)throw Error();
  const [directory,stock]=await Promise.all([checkoutCatalog(),refreshedAtlasStocks(key)]);
  const item=stock.stocks.find(s=>s.stockId===c.stockId&&s.sku===c.sku);
  return Response.json({cities:directory.cities,available:item&&!item.frozen&&!stock.stale?Math.max(0,Math.min(item.available-reservedStock(c.stockId),9)):0},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Le stock est momentanément indisponible.'},{status:503});}
}
