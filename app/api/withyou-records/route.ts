import {getActor} from '../../access';
import {getSqlite} from '../../../server/sqlite';
import {sameOrigin} from '../../../server/request-origin';
function records(){
 const db=getSqlite().connection;
 db.exec("CREATE TABLE IF NOT EXISTS wy_records(kind TEXT NOT NULL,ref TEXT NOT NULL,name TEXT NOT NULL,units INTEGER NOT NULL,issued TEXT NOT NULL,paid TEXT NOT NULL,updated TEXT NOT NULL,PRIMARY KEY(kind,ref))");
 return db;
}
const fail=(status:number)=>Response.json({error:'Données invalides ou accès refusé'},{status});
function data(){
 return Response.json({rows:records().prepare('SELECT * FROM wy_records ORDER BY issued DESC,updated DESC').all()},{headers:{'Cache-Control':'private, no-store'}});
}
export async function GET(){if(atlasOnly())return new Response(null,{status:410});return (await getActor())?.role==='admin'?data():fail(403)}
export async function POST(req:Request){if(atlasOnly())return new Response(null,{status:410});
 if(!sameOrigin(req)||(await getActor())?.role!=='admin')return fail(403);
 const b=await req.json().catch(()=>null) as Record<string,unknown>|null;
 if(!b)return fail(400);
 const field=(k:string)=>typeof b[k]==='string'?String(b[k]).trim():'';
 const kind=field('kind'),ref=field('ref').toUpperCase(),name=field('name'),amount=field('amount').replace(',','.'),issued=field('issued'),paid=field('paid');
 const date=(s:string)=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().startsWith(s);
 if(!ref||ref.length>120||name.length>250||!['stock','invoice','balance'].includes(kind))return fail(400);
 if(kind==='balance'){
  if(ref!=='UNBILLED'||issued||paid||!/^\d{1,9}$/.test(name)||!(/^-?\d{1,9}(\.\d{1,2})?$/.test(amount))||Number(name)===0&&Number(amount)!==0)return fail(400);
 }else if(kind==='stock'?(!name||!/^\d{1,9}$/.test(amount)||issued||paid):(!/^-?\d{1,9}(\.\d{1,2})?$/.test(amount)||!date(issued)||paid&&(!date(paid)||paid<issued)))return fail(400);
 const units=Math.round(Number(amount)*(kind==='stock'?1:100));
 const db=records(),updated=new Date().toISOString();
 const result=db.prepare('INSERT INTO wy_records(kind,ref,name,units,issued,paid,updated) VALUES(?,?,?,?,?,?,?) ON CONFLICT(kind,ref) DO UPDATE SET name=excluded.name,units=excluded.units,issued=excluded.issued,paid=excluded.paid,updated=excluded.updated WHERE wy_records.updated=?').run(kind,ref,name,units,issued,paid,updated,field('version'));
 if(!result.changes)return Response.json({error:'Référence déjà enregistrée ou modifiée. Rechargez et utilisez Modifier.'},{status:409});
 return data();
}
function atlasOnly(){return true}
