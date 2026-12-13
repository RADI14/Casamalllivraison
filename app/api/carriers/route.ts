import {getActor} from '../../access';
import {sameOrigin} from '../../../server/request-origin';
import {getSqlite} from '../../../server/sqlite';
import {configure,keys,setup} from '../../../server/carriers';
const fail=(status=403)=>Response.json({error:'Opération refusée'},{status});
function settings(){
 const db=getSqlite().connection;setup(db);
 return Response.json({ready:!!keys(),skus:db.prepare('SELECT sku FROM withyou_products').all().map(r=>r.sku)},{headers:{'Cache-Control':'private, no-store'}});
}
export async function GET(){if(atlasOnly())return new Response(null,{status:410});return (await getActor())?.role==='admin'?settings():fail()}
export async function POST(req:Request){if(atlasOnly())return new Response(null,{status:410});
 if(!sameOrigin(req)||(await getActor())?.role!=='admin')return fail();
 const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
 if(!b||typeof b!=='object')return fail(400);
 if(b.action==='connect'){
  if(typeof b.key!=='string'||typeof b.token!=='string'||![b.key,b.token].every(v=>typeof v==='string'&&v.trim()&&v.length<=2048)||process.env.WITHYOU_KEY&&process.env.WITHYOU_TOKEN)return fail(400);
  configure(b.key.trim(),b.token.trim());
 }else{
  if(typeof b.carrier!=='string'||typeof b.sku!=='string'||!b.sku.trim()||!['atlas','withyou'].includes(b.carrier)||b.carrier==='withyou'&&!keys())return fail(400);
  const db=getSqlite().connection;setup(db);
  db.prepare(b.carrier==='atlas'?'DELETE FROM withyou_products WHERE sku=?':'INSERT OR IGNORE INTO withyou_products(sku) VALUES (?)').run(b.sku.trim());
 }
 return settings();
}

function atlasOnly(){return true}
