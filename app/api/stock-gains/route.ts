import {createHash} from 'node:crypto';
import {getActor} from '../../access';
import {getSqlite} from '../../../server/sqlite';
export async function GET(req:Request){
 if((await getActor())?.role!=='admin')return Response.json({},{status:403});
 const params=new URL(req.url).searchParams;
 const scope=params.get('carrier')==='withyou'?'withyou':createHash('sha256').update(process.env.ATLAS_API_KEY||'').digest('hex');
 const q=(params.get('q')||'').trim().slice(0,120);
 const limit=Math.max(5,Math.min(5000,Number.parseInt(params.get('limit')||'5',10)||5));
 const db=getSqlite().connection;
 const where=" FROM stock_gains WHERE scope=? AND instr(lower(name||' '||sku),lower(?))>0";
 const summary=db.prepare('SELECT count(*) AS count,coalesce(sum(after_qty-before_qty),0) AS total'+where).get(scope,q);
 const rows=db.prepare('SELECT id,sku,name,before_qty,after_qty,observed'+where+' ORDER BY id DESC LIMIT ?').all(scope,q,limit);
 return Response.json({rows,...summary},{headers:{'Cache-Control':'private, no-store'}});
}