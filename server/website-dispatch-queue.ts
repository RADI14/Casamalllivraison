import type {DatabaseSync} from 'node:sqlite';
import {getSqlite} from './sqlite';
import {createOrder,transmitOrder} from './create-order';
import {websiteParcelPayload} from './youcan-parcel';
import {auditActor} from './audit-context';
import {normalizeEmail} from '../app/rules';
type SendActor={email:string;displayName:string;role:'admin'|'agent'};
const globalState=globalThis as typeof globalThis & {websiteDispatchQueueRunning?:boolean;websiteDispatchQueueStarted?:boolean};
import {claimDispatch} from './website-dispatch-store';
export {ensureDispatchQueue,enqueueWebsiteDispatch} from './website-dispatch-store';
async function dispatch(db:DatabaseSync,job:any){
 const row=db.prepare('SELECT * FROM youcan_orders WHERE id=? AND store_id=?').get(job.id,process.env.YOUCAN_STORE_ID??'');
 const owner=normalizeEmail(process.env.OWNER_EMAIL??''),email=String(job.email);
 const member=db.prepare("SELECT name FROM members WHERE email=? AND active=1 AND deleted_at IS NULL AND work_channel='website'").get(email);
 const actor:SendActor|null=email===owner?{email,displayName:'FastLivraison',role:'admin'}:member?{email,displayName:String(member.name),role:'agent'}:null;
 if(!actor||!row||actor.role==='agent'&&row.assigned_email!==email||row.deleted_at||row.duplicate_of||row.review_status!=='confirmed'||row.source_updated_at!==job.source_at||row.payload!==job.source_payload||row.prepared_payload!==job.prepared_payload)throw Error('Commande modifiée ou accès retiré. Vérifiez avant de renvoyer.');
 const key=process.env.ATLAS_API_KEY;if(!key)throw Error('Atlas non connecté.');
 let response:Response;
 if(row.local_order_id)response=await transmitOrder(String(row.local_order_id),actor);
 else{
  const payload=await websiteParcelPayload(row,key);
  if(!String(payload.note??'').startsWith('YouCan #'+row.reference))payload.note=('YouCan #'+row.reference+' · '+(payload.note??'')).slice(0,1000);
  response=await createOrder({websiteOrderId:row.id,expectedWebsiteSourceAt:row.source_updated_at,payload},actor);
 }
 const result=await response.json() as any;
 if(!response.ok||!result.tracking)throw Error(result.error??'Envoi Atlas non confirmé. Vérifiez puis réessayez.');
}
export function kickWebsiteDispatch(){
 if(globalState.websiteDispatchQueueRunning)return;
 globalState.websiteDispatchQueueRunning=true;
 void (async()=>{
  try{
   const db=getSqlite().connection;
   for(let i=0;i<100;i++){
    const job=claimDispatch(db);if(!job)break;
    try{await auditActor.run(String(job.email),()=>dispatch(db,job));db.prepare("UPDATE website_dispatch_queue SET state='sent',error=NULL,lease_until=0 WHERE id=? AND lease_until=?").run(job.id,job.lease_until)}
    catch(e){db.prepare("UPDATE website_dispatch_queue SET state='error',error=?,lease_until=0 WHERE id=? AND lease_until=?").run((e as Error).message.slice(0,500),job.id,job.lease_until)}
   }
  }catch{console.warn('[website-dispatch] Queue processing unavailable.')}
  finally{globalState.websiteDispatchQueueRunning=false}
 })();
}
export function startWebsiteDispatchWorker(){
 if(globalState.websiteDispatchQueueStarted)return;
 globalState.websiteDispatchQueueStarted=true;
 setInterval(kickWebsiteDispatch,1000).unref();
 kickWebsiteDispatch();
}
