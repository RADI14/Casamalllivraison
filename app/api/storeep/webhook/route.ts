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
 let order:ReturnType<typeof parseStoreep>;try{order=parseStoreep(raw)}catch{return Response.json({error:'Invalid order payload'},{status:400})}
 if(!order)return Response.json({ok:true,ignored:true});
 try{
  const db=getSqlite().connection;
  receiveStoreep(db,order);
  reconcileWebsiteDuplicates(db,STOREEP_STORE);
  assignWebsiteOrders(db,STOREEP_STORE);
  return Response.json({ok:true});
 }catch{return Response.json({error:'Import pending; retry delivery'},{status:503})}
}
