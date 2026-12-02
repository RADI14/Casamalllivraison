import {parcelHistory} from './atlas-feed-rules.ts';

export function isFailedShipment(label:string|null|undefined){
 const state=(label??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 return /^(?:colis )?(?:retourn|refus|annul)ee?s?$|^(?:returned|refused|cancelled|canceled)$/.test(state);
}

export function failedShipmentAttempts(history:unknown){
 let failed=0, open=true;
 const events=parcelHistory(history).filter(event=>event.at!==null);
 events.sort((a,b)=>Date.parse(a.at!)-Date.parse(b.at!));
 for(const event of events){
  const state=event.stateName.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  if(isFailedShipment(state)){
   if(open)failed++;
   open=false;
  }else if(event.stateId===17||/^(?:colis )?(?:expedie|reexpedie|en livraison|en cours de livraison|out for delivery|shipped|reshipped)(?:e?s?)$/.test(state)){
   open=true;
  }
 }
 return failed;
}
