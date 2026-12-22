import {getActor} from '../../access';
import {sameOrigin} from '../../../server/request-origin';
import {configs,db,getPage,validatedConfig,type PageRow} from '../../../server/ecommerce';
import {uuidPattern} from '../../ecommerce-model';
const result=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(){
 if((await getActor())?.role!=='admin')return result({error:'Accès administrateur requis'},403);
 const sql=db();
 const pages=(sql.prepare('SELECT * FROM ecommerce_pages ORDER BY updated_at DESC').all() as PageRow[]).map(r=>{
  const counts=sql.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(e.price),0) AS revenue,
   COALESCE(SUM(CASE WHEN y.review_status='confirmed' THEN 1 ELSE 0 END),0) AS confirmed,
   COALESCE(SUM(CASE WHEN lower(o.atlas_state_name) IN ('livré','livrée','livre','livree','delivered') THEN 1 ELSE 0 END),0) AS delivered
   FROM ecommerce_orders e LEFT JOIN youcan_orders y ON y.id=e.order_id LEFT JOIN orders o ON o.id=y.local_order_id WHERE e.page_id=? AND y.deleted_at IS NULL`).get(r.id);
  const events=sql.prepare(`SELECT
   COALESCE(SUM(CASE WHEN v.sent_at IS NOT NULL THEN 1 ELSE 0 END),0) AS eventSent,
   COALESCE(SUM(CASE WHEN v.sent_at IS NULL AND v.attempts<8 THEN 1 ELSE 0 END),0) AS eventPending,
   COALESCE(SUM(CASE WHEN v.sent_at IS NULL AND v.attempts>=8 THEN 1 ELSE 0 END),0) AS eventFailed
   FROM ecommerce_orders e JOIN ecommerce_events v ON v.id IN (e.order_id||':meta',e.order_id||':tiktok') WHERE e.page_id=?`).get(r.id);
  return {...configs(r),counts:{...counts,...events}};
 });
 return result({pages});
}
export async function POST(req:Request){
 if((await getActor())?.role!=='admin'||!sameOrigin(req))return result({error:'Accès refusé'},403);
 try{
  const raw=await req.text();if(raw.length>120000)return result({error:'Page trop volumineuse'},413);
  const b=JSON.parse(raw),id=b.id??crypto.randomUUID();
  if(!uuidPattern.test(id)||!['save','publish','unpublish'].includes(b.action))return result({error:'Action invalide'},400);
  const current=getPage(id),sql=db(),now=new Date().toISOString();
  if(b.action==='unpublish'){
   if(!current)return result({error:'Page introuvable'},404);
   sql.prepare('UPDATE ecommerce_pages SET published=NULL,published_shop=NULL,published_slug=NULL,published_domain=NULL,updated_at=? WHERE id=?').run(now,id);
   return result({page:configs(getPage(id)!)});
  }
  const c=await validatedConfig(b.config,current?JSON.parse(current.draft):undefined,b.action==='publish');
  const serialized=JSON.stringify(c);
  if(b.action==='publish'&&sql.prepare('SELECT 1 FROM ecommerce_pages WHERE published_shop=? AND published_slug=? AND id<>?').get(c.shop,c.slug,id))return result({error:'Cette URL est déjà utilisée.'},409);
  sql.prepare('INSERT INTO ecommerce_pages(id,draft,created_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET draft=excluded.draft,updated_at=excluded.updated_at').run(id,serialized,now,now);
  if(b.action==='publish')sql.prepare('UPDATE ecommerce_pages SET published=?,published_shop=?,published_slug=?,published_domain=? WHERE id=?').run(serialized,c.shop,c.slug,c.domain||null,id);
  return result({page:configs(getPage(id)!)});
 }catch(e){return result({error:e instanceof Error?e.message:'Enregistrement impossible'},400)}
}
