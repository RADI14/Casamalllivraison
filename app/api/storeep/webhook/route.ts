import {getSqlite} from '../../../../server/sqlite';
import {verifyStoreep,parseStoreep,receiveStoreep} from '../../../../server/storeep';
import {STOREEP_STORE} from '../../../../server/website-stores';
import {assignWebsiteOrders} from '../../../../server/website-assignment';
import {reconcileWebsiteDuplicates} from '../../../../server/phone-orders';
export const runtime='nodejs';
export async function GET(){return Response.json({configured:!!process.env.STOREEP_SIGNING_KEY},{headers:{'Cache-Control':'no-store'}})}
export async function POST(req:Request){
 const key=process.env.STOREEP_SIGNING_KEY;
 if(!key)return new Response(null,{status:503});
 if(Number(req.headers.get('content-length'))>500000)return new Response(null,{status:413});
 const raw=Buffer.from(await req.arrayBuffer());if(raw.length>500000)return new Response(null,{status:413});
 if(!verifyStoreep(raw,req.headers.get('storeep-signature')??'',key,Date.now(),req.headers.get('storeep-timestamp')??''))return new Response(null,{status:401});
 // Log only the structural schema of a verified webhook; never order/customer values.
 const logSchema=()=>{
  try{
   const shape=(v:unknown,depth=0):unknown=>{
    if(depth>4)return typeof v;
    if(Array.isArray(v))return {array:v.length?shape(v[0],depth+1):'empty'};
    if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).slice(0,100).filter(([k])=>/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(k)).map(([k,x])=>[k,shape(x,depth+1)]));
    return v===null?'null':typeof v;
   };
   console.info('Storeep signed schema',JSON.stringify(shape(JSON.parse(raw.toString('utf8')))));
  }catch{console.warn('Storeep signed webhook is not JSON')}
 };
 if(new URL(req.url).searchParams.get('diagnostic')==='1'){logSchema();return Response.json({ok:true,diagnostic:true})}
 let order:ReturnType<typeof parseStoreep>;try{order=parseStoreep(raw)}catch(e){logSchema();console.warn('Storeep parse rejection',e instanceof Error&&['invalid order body','store mismatch','missing order data','invalid order amount','invalid quantity','missing product'].includes(e.message)?e.message:'invalid JSON/schema');return Response.json({error:'Invalid order payload'},{status:400})}
 if(!order)return Response.json({ok:true,ignored:true});
 try{
  const db=getSqlite().connection;
  receiveStoreep(db,order);
  reconcileWebsiteDuplicates(db,STOREEP_STORE);
  assignWebsiteOrders(db,STOREEP_STORE);
  return Response.json({ok:true});
 }catch{return Response.json({error:'Import pending; retry delivery'},{status:503})}
}
