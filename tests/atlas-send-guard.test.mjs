import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {reserveAtlasSend,completeAtlasSend,failAtlasSend,definiteAtlasRejection} from '../server/atlas-send-guard.ts';
import {activePhoneOrder} from '../server/phone-orders.ts';
const p={phone:'0612345678',product:'Chopper'};
const now='2026-12-26T12:00:00Z';
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE orders(id TEXT PRIMARY KEY,payload TEXT,status TEXT,atlas_state INTEGER,atlas_state_name TEXT,tracking TEXT,error TEXT,updated_at TEXT,transport_actual_cents INTEGER)");
 for(const f of ['0027_youcan.sql','0028_youcan_workflow.sql','0029_youcan_phone_duplicates.sql','0031_youcan_order_trash.sql','0036_duplicate_dispatch_guards.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 return db;
}
function add(db,id,payload=p){db.prepare("INSERT INTO orders(id,payload,status,updated_at) VALUES(?,?,'draft',?)").run(id,JSON.stringify(payload),now);}
test('ambiguous send keeps durable marker, repeated click cannot POST, reconciliation attaches exact tracking once',()=>{
 const db=setup();add(db,'a');
 assert.equal(reserveAtlasSend(db,'a',p,now),'reserved');
 assert.equal(reserveAtlasSend(db,'a',p,now),'uncertain');
 failAtlasSend(db,'a','timeout',false,now);
 assert.equal(reserveAtlasSend(db,'a',p,now),'uncertain');
 assert.equal(completeAtlasSend(db,'a','CODE',JSON.stringify(p),3500,now),true);
 assert.equal(reserveAtlasSend(db,'a',p,now),'busy');
 add(db,'b',{...p,product:'Different'});
 assert.equal(reserveAtlasSend(db,'b',{...p,product:'Different'},now),'reserved');
 assert.equal(completeAtlasSend(db,'b','CODE',JSON.stringify(p),3500,now),false);
 assert.equal(db.prepare("SELECT tracking FROM orders WHERE id='b'").get().tracking,null);
 db.close();
});
test('explicit validation rejection can retry, 503 and malformed replies may not',()=>{
 const db=setup();add(db,'a');
 assert.equal(reserveAtlasSend(db,'a',p,now),'reserved');
 assert.equal(definiteAtlasRejection(422,{success:false}),true);
 assert.equal(definiteAtlasRejection(503,{success:false}),false);
 assert.equal(definiteAtlasRejection(400,null),false);
 failAtlasSend(db,'a','invalid city',true,now);
 assert.equal(reserveAtlasSend(db,'a',p,now),'reserved');
 db.close();
});
test('different request IDs cannot send the same active phone/product; edit reservations cover concurrent changes',()=>{
 const db=setup();add(db,'a');add(db,'b',{...p,phone:'+212612345678'});
 assert.equal(reserveAtlasSend(db,'a',p,now),'duplicate');
 assert.equal(reserveAtlasSend(db,'b',p,now),'duplicate');
 const newTarget={phone:'0712345678',product:'Knife'};
 db.prepare('INSERT INTO order_duplicate_edit_reservations VALUES(?,?,?)').run('a',JSON.stringify(newTarget),'token');
 assert.equal(activePhoneOrder(db,newTarget).id,'a');
 assert.equal(activePhoneOrder(db,newTarget,undefined,'a'),null);
 db.close();
});
