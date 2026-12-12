import {getActor} from '../../access';
import {getSqlite} from '../../../server/sqlite';
import {sameOrigin} from '../../../server/request-origin';
import {createHash} from 'node:crypto';
async function alerts(req?:Request){
 const user=await getActor();
 if(user?.role!=='admin'||(req&&!sameOrigin(req)))return Response.json({},{status:403});
 const db=getSqlite().connection;
 const scope=createHash('sha256').update(process.env.ATLAS_API_KEY||'').digest('hex');
 db.exec('CREATE TABLE IF NOT EXISTS stock_alert_reads(email TEXT PRIMARY KEY,last_id INTEGER NOT NULL)');
 if(req){
  const body=await req.json().catch(()=>null) as {id?:number}|null;
  const id=body?.id;
  if(typeof id!=='number'||!Number.isSafeInteger(id)||!db.prepare("SELECT 1 FROM stock_gains WHERE id=? AND scope IN (?,'withyou')").get(id,scope))return Response.json({},{status:400});
  db.prepare('INSERT INTO stock_alert_reads VALUES(?,?) ON CONFLICT(email) DO UPDATE SET last_id=max(last_id,excluded.last_id)').run(user.email,id);
 }
 const read=Number(db.prepare('SELECT last_id FROM stock_alert_reads WHERE email=?').get(user.email)?.last_id??0);
 const rows=db.prepare("SELECT id,sku,name,observed,after_qty-before_qty AS gain,CASE WHEN scope='withyou' THEN 'WithYou' ELSE 'Atlas' END AS carrier FROM stock_gains WHERE scope IN (?,'withyou') ORDER BY id DESC LIMIT 50").all(scope);
 const count=db.prepare("SELECT count(*) AS n FROM stock_gains WHERE id>? AND scope IN (?,'withyou')").get(read,scope)?.n;
 return Response.json({read,rows,count},{headers:{'Cache-Control':'private, no-store'}});
}
export async function GET(){return alerts()}
export async function POST(req:Request){return alerts(req)}
