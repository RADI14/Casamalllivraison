import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import type {StoredConfig} from '../app/ecommerce-model';
import {db,decodeToken} from './ecommerce';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
type EventInput={id:string;phone:string;quantity:number;price:number;url:string;agent:string;fbp?:string;fbc?:string;ttp?:string;ttclid?:string};
export function queueConversions(sql:DatabaseSync,c:StoredConfig,d:EventInput){
 const time=Math.floor(Date.now()/1000),phone=hash('212'+d.phone.slice(1)),content={content_id:c.sku,quantity:d.quantity,price:d.price/d.quantity};
 const put=(provider:string,pixel:string,cipher:string,payload:unknown)=>sql.prepare('INSERT OR IGNORE INTO ecommerce_events(id,provider,pixel_id,token_cipher,payload,retry_at) VALUES(?,?,?,?,?,?)').run(d.id+':'+provider,provider,pixel,cipher,JSON.stringify(payload),Date.now());
 if(c.metaPixel&&c.metaTokenCipher)put('meta',c.metaPixel,c.metaTokenCipher,{data:[{event_name:'Purchase',event_time:time,event_id:d.id,action_source:'website',event_source_url:d.url,user_data:{ph:[phone],client_user_agent:d.agent,...(d.fbp?{fbp:d.fbp}:{}),...(d.fbc?{fbc:d.fbc}:{})},custom_data:{currency:'MAD',value:d.price,content_type:'product',content_ids:[c.sku],num_items:d.quantity,contents:[{id:c.sku,quantity:d.quantity,item_price:d.price/d.quantity}]}}]});
 if(c.tiktokPixel&&c.tiktokTokenCipher)put('tiktok',c.tiktokPixel,c.tiktokTokenCipher,{event_source:'web',event_source_id:c.tiktokPixel,data:[{event:'Purchase',event_time:time,event_id:d.id,user:{phone,user_agent:d.agent,...(d.ttp?{ttp:d.ttp}:{}),...(d.ttclid?{ttclid:d.ttclid}:{})},page:{url:d.url},properties:{currency:'MAD',value:d.price,content_type:'product',contents:[content]}}]});
}
const state=globalThis as typeof globalThis&{nativeEventStarted?:boolean;nativeEventRunning?:boolean};
export async function processConversions(){
 if(state.nativeEventRunning)return;state.nativeEventRunning=true;
 try{
  const sql=db(),now=Date.now();
  const rows=sql.prepare('SELECT * FROM ecommerce_events WHERE sent_at IS NULL AND attempts<8 AND retry_at<=? ORDER BY retry_at LIMIT 10').all(now);
  for(const row of rows){
   if(!sql.prepare('UPDATE ecommerce_events SET attempts=attempts+1,retry_at=? WHERE id=? AND sent_at IS NULL AND retry_at<=?').run(now+Math.min(3600000,30000*2**Number(row.attempts)),row.id,now).changes)continue;
   try{
    const token=decodeToken(String(row.token_cipher)),meta=row.provider==='meta';
    const url=meta?'https://graph.facebook.com/v25.0/'+encodeURIComponent(String(row.pixel_id))+'/events':'https://business-api.tiktok.com/open_api/v1.3/event/track/';
    const headers:Record<string,string>=meta?{'Authorization':'Bearer '+token,'Content-Type':'application/json'}:{'Access-Token':token,'Content-Type':'application/json'};
    const response=await fetch(url,{method:'POST',headers,body:String(row.payload),signal:AbortSignal.timeout(10000)});
    const json:any=await response.json();
    if(!response.ok||(meta?!(json.events_received>0):json.code!==0))throw Error('API '+response.status+(meta?'':' · code '+String(Number(json.code)||0)));
    sql.prepare("UPDATE ecommerce_events SET sent_at=?,payload='',token_cipher='',error=NULL WHERE id=?").run(new Date().toISOString(),row.id);
   }catch(e){const safe=/^API \d+(?: · code \d+)?$/.test((e as Error).message)?(e as Error).message:'Transmission impossible';sql.prepare("UPDATE ecommerce_events SET error=?,payload=CASE WHEN attempts>=8 THEN '' ELSE payload END,token_cipher=CASE WHEN attempts>=8 THEN '' ELSE token_cipher END WHERE id=?").run(safe,row.id);}
  }
 }catch{console.warn('[ecommerce-events] Processing paused.')}finally{state.nativeEventRunning=false;}
}
export function startEcommerceEvents(){
 if(state.nativeEventStarted)return;state.nativeEventStarted=true;
 setInterval(()=>void processConversions(),30000).unref();
}
