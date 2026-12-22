import {getSqlite} from './sqlite';
import {atlasRead} from '../app/atlas-stock';
import {refreshedAtlasStocks} from './atlas-stock-refresh';
import {normalizeConfig,publicConfig,type StoredConfig} from '../app/ecommerce-model';
import {seal,unseal} from './youcan';
export const db=()=>getSqlite().connection;
export type PageRow={id:string;draft:string;published:string|null;published_shop:string|null;published_slug:string|null;published_domain:string|null;created_at:string;updated_at:string};
export const getPage=(id:string)=>db().prepare('SELECT * FROM ecommerce_pages WHERE id=?').get(id) as PageRow|undefined;
export const getPublished=(shop:string,slug:string)=>db().prepare('SELECT * FROM ecommerce_pages WHERE published_shop=? AND published_slug=? AND published IS NOT NULL').get(shop,slug) as PageRow|undefined;
export const configs=(row:PageRow)=>({id:row.id,config:publicConfig(JSON.parse(row.draft)),published:row.published?publicConfig(JSON.parse(row.published)):null,updatedAt:row.updated_at,metaTokenSet:!!JSON.parse(row.draft).metaTokenCipher,tiktokTokenSet:!!JSON.parse(row.draft).tiktokTokenCipher});
const secret=()=>process.env.ECOMMERCE_ENCRYPTION_KEY||process.env.ADMIN_PASSWORD||'';
export const decodeToken=(cipher:string)=>unseal(cipher,secret());
let catalog:{until:number;request:Promise<{cities:{id:string;name:string}[];stores:{id:string;name:string}[]}>}|undefined;
export async function checkoutCatalog(){
 const key=process.env.ATLAS_API_KEY;if(!key)throw Error('Atlas non connecté.');
 if(catalog&&catalog.until>Date.now())return catalog.request;
 const request=Promise.all([atlasRead(key,'/cities'),atlasRead(key,'/stores')]).then(([cities,stores])=>{
  if(!Array.isArray(cities)||!Array.isArray(stores))throw Error('Répertoire Atlas indisponible.');
  const safe=(r:any)=>typeof r?.id==='string'&&typeof r?.name==='string'&&r.id.length<=100;
  return {cities:cities.filter(safe).map((r:any)=>({id:r.id as string,name:r.name as string})),stores:stores.filter(safe).map((r:any)=>({id:r.id as string,name:r.name as string}))};
 });
 catalog={until:Date.now()+300000,request};request.catch(()=>{if(catalog?.request===request)catalog=undefined;});return request;
}
export async function validatedConfig(input:any,old:StoredConfig|undefined,publishing:boolean){
 const c:StoredConfig=normalizeConfig(input,publishing);
 for(const [key,pixel] of [['meta','metaPixel'],['tiktok','tiktokPixel']] as const){
  const cipher=key==='meta'?'metaTokenCipher':'tiktokTokenCipher';
  const token=input[key+'Token'];
  if(input['clear'+key+'Token']===true||!c[pixel])continue;
  if(typeof token==='string'&&token.trim()){
   if(token.length>2000||!secret())throw Error('Jeton invalide ou clé de chiffrement absente.');
   c[cipher]=seal(token.trim(),secret());
  }else if(old?.[pixel]===c[pixel]&&old[cipher])c[cipher]=old[cipher];
 }
 if(publishing){
  const key=process.env.ATLAS_API_KEY;if(!key)throw Error('Connectez Atlas avant de publier.');
  const [{stocks,stale},directory]=await Promise.all([refreshedAtlasStocks(key),checkoutCatalog()]);
  const stock=stocks.find(s=>s.stockId===c.stockId&&s.sku===c.sku);
  if(stale||!stock||stock.frozen||!stock.sku||stocks.filter(s=>s.sku===stock.sku).length!==1)throw Error('SKU Atlas introuvable, ambigu ou indisponible.');
  c.productName=stock.name;
  if(c.atlasStoreId&&!directory.stores.some(s=>s.id===c.atlasStoreId))throw Error('Boutique Atlas invalide.');
  if(directory.stores.length>1&&!c.atlasStoreId)throw Error('Choisissez la boutique Atlas.');
  if(!c.atlasStoreId&&directory.stores.length===1)c.atlasStoreId=directory.stores[0].id;
  if(c.autoDispatch&&!process.env.OWNER_EMAIL)throw Error('Administrateur non configuré.');
 }
 return c;
}

export function reservedStock(stockId:string){
 const row=db().prepare(`SELECT COALESCE(SUM(CAST(json_extract(y.prepared_payload,'$.quantity') AS INTEGER)),0) AS qty
 FROM youcan_orders y LEFT JOIN orders o ON o.id=y.local_order_id
 WHERE y.store_id='fastlivraison-native' AND y.deleted_at IS NULL AND y.duplicate_of IS NULL AND y.review_status<>'cancelled'
 AND COALESCE(o.status,'')<>'cancelled' AND o.tracking IS NULL AND json_extract(y.prepared_payload,'$.atlasStockId')=?`).get(stockId);
 return Number(row?.qty??0);
}
