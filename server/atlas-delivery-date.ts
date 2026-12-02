import {failedShipmentAttempts} from '../app/atlas-shipment-attempts.ts';
import {atlasFetch} from '../app/atlas-http.ts';
import {atlasDeliveredAt,deliveryTimestamp} from '../app/delivery-date-rules.ts';
/** Read actual carrier events, never use entry time or sync time as delivery time. */
export async function enrichDeliveryDate(key:string,code:string,payload:Record<string,any>,state:number,fetcher:typeof fetch=atlasFetch,attempts?:{stateName:string|null}){
 if(state!==17){delete payload.atlasDeliveredAt;delete payload.atlasDeliveryHistoryCheckedAt;if(!attempts)return;}
 const checked=Date.parse(payload.atlasDeliveryHistoryCheckedAt??'');
 const attemptsCurrent=!attempts||(payload.atlasShipmentHistoryState===JSON.stringify([state,attempts.stateName])&&payload.atlasShipmentHistoryCode===code&&Number.isSafeInteger(payload.atlasFailedShipmentAttempts));
 if(state!==17&&attemptsCurrent)return;
 const ttl=deliveryTimestamp(payload.atlasDeliveredAt)?86400000:300000;
 if(attemptsCurrent&&Number.isFinite(checked)&&checked<=Date.now()&&Date.now()-checked<ttl)return;
 try{const r=await fetcher('https://api.atlaslivraison.com/api/external/colis/'+encodeURIComponent(code)+'/history',{cache:'no-store',headers:{'x-api-key':key},signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Atlas history unavailable');const j=await r.json() as any;if(j.success!==true)throw Error('Atlas history unavailable');if(attempts){payload.atlasFailedShipmentAttempts=failedShipmentAttempts(j.data);payload.atlasShipmentHistoryCode=code;payload.atlasShipmentHistoryState=JSON.stringify([state,attempts.stateName]);}if(state===17){const at=atlasDeliveredAt(j.data);if(at)payload.atlasDeliveredAt=at;else delete payload.atlasDeliveredAt;payload.atlasDeliveryHistoryCheckedAt=new Date().toISOString();}}catch{/* Keep existing confirmed date; missing history stays unknown and will retry. */}
}
