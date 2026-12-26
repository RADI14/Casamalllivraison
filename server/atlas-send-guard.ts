import type {DatabaseSync} from 'node:sqlite';
import {activePhoneOrder} from './phone-orders.ts';
export const uncertainSendMessage='Envoi Atlas à vérifier : une tentative précédente a peut-être créé le colis. Aucun nouvel envoi automatique pour éviter un doublon.';
export function definiteAtlasRejection(status:number,body:any){
 // A confirmed validation/auth/rate-limit rejection cannot be mistaken
 // for a lost response. A 409, 5xx, invalid JSON or timeout is ambiguous.
 return [400,401,403,404,405,422,429].includes(status)&&body?.success===false;
}
export function reserveAtlasSend(db:DatabaseSync,id:string,p:any,now:string){
 db.exec('BEGIN IMMEDIATE');
 try{
  if(db.prepare('SELECT 1 FROM atlas_send_attempts WHERE order_id=?').get(id)){db.exec('ROLLBACK');return 'uncertain';}
  const conflict=activePhoneOrder(db,p,id,id);if(conflict){db.exec('ROLLBACK');return conflict.kind==='website_pending'?'website_pending':'duplicate';}
  const lock=db.prepare("UPDATE orders SET status='sending',error=NULL,updated_at=? WHERE id=? AND status IN ('draft','error') AND tracking IS NULL").run(now,id);
  if(!lock.changes){db.exec('ROLLBACK');return 'busy';}
  db.prepare('INSERT INTO atlas_send_attempts(order_id,attempted_at) VALUES(?,?)').run(id,now);
  db.exec('COMMIT');return 'reserved';
 }catch(e){db.exec('ROLLBACK');throw e;}
}
export function completeAtlasSend(db:DatabaseSync,id:string,tracking:string,payload:string,fee:number|null,now:string){
 db.exec('BEGIN IMMEDIATE');
 try{
  const own=db.prepare('SELECT tracking FROM orders WHERE id=?').get(id);
  if(!own||own.tracking&&own.tracking!==tracking||db.prepare('SELECT 1 FROM orders WHERE tracking=? AND id<>?').get(tracking,id)){db.exec('ROLLBACK');return false;}
  if(!own.tracking)db.prepare("UPDATE orders SET status='sent',tracking=?,payload=?,transport_actual_cents=?,error=NULL,updated_at=? WHERE id=? AND tracking IS NULL").run(tracking,payload,fee,now,id);
  db.prepare('DELETE FROM atlas_send_attempts WHERE order_id=?').run(id);
  db.exec('COMMIT');return true;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
export function failAtlasSend(db:DatabaseSync,id:string,error:string,definite:boolean,now:string){
 db.exec('BEGIN IMMEDIATE');
 try{
  db.prepare("UPDATE orders SET status='error',error=?,updated_at=? WHERE id=? AND tracking IS NULL").run(error,now,id);
  if(definite)db.prepare('DELETE FROM atlas_send_attempts WHERE order_id=?').run(id);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
}
