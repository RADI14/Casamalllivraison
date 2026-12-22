import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {initialPage,normalizeConfig,checkoutFields,publicConfig,NATIVE_STORE,mediaUrl} from '../app/ecommerce-model.ts';
import {activePhoneOrder,reconcileWebsiteDuplicates} from '../server/phone-orders.ts';
import {assignWebsiteOrders} from '../server/website-assignment.ts';
import {enqueueWebsiteDispatch,claimDispatch} from '../server/website-dispatch-store.ts';
const config={...structuredClone(initialPage),title:'Test',productName:'Produit',sku:'P1',stockId:'stock1'};
const request={requestId:'62d11d94-e9c9-4074-8a3b-25ff6cc46c82',fullname:'Test Client',phone:'0612345678',address:'10 Rue de test',cityId:'c',quantity:2,price:1};
function setup(){
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE members(email TEXT PRIMARY KEY, active INTEGER, deleted_at TEXT); CREATE TABLE orders(id TEXT PRIMARY KEY,payload TEXT,status TEXT,atlas_state INTEGER,atlas_state_name TEXT); CREATE TABLE member_products(member_email TEXT,stock_id TEXT);');
 for(const f of ['0027_youcan.sql','0028_youcan_workflow.sql','0029_youcan_phone_duplicates.sql','0031_youcan_order_trash.sql','0034_member_channel.sql','0035_ecommerce.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 return db;
}
test('published offers are the sole source of quantity and COD price; Moroccan local phone only',()=>{
 const c=normalizeConfig(config,true),f=checkoutFields(request,c);
 assert.equal(f.price,199);assert.equal(f.quantity,2);
 for(const changes of [{phone:'+212612345678'},{phone:'0512345678'},{quantity:3},{address:'short'},{website:'robot'},{cityId:''}])assert.throws(()=>checkoutFields({...request,...changes},c));
});
test('validation rejects unsafe media and invalid slugs, duplicate quantities and missing form',()=>{
 assert.throws(()=>mediaUrl('javascript:alert(1)'));assert.throws(()=>mediaUrl('http://insecure.com'));
 assert.throws(()=>normalizeConfig({...config,slug:'foo/bar'}));
 assert.throws(()=>normalizeConfig({...config,offers:[{quantity:1,price:99},{quantity:1,price:199}]}));
 assert.throws(()=>normalizeConfig({...config,blocks:[]}));
 assert.throws(()=>normalizeConfig({...config,stockId:''},true));
 const result=publicConfig({...config,metaTokenCipher:'SECRET',tiktokTokenCipher:'SECRET'});assert.equal(result.metaTokenCipher,undefined);assert.equal(result.tiktokTokenCipher,undefined);
});
test('native checkout is visible to duplicate check and external YouCan reconciliation',()=>{
 const db=setup();process.env.YOUCAN_STORE_ID='external';
 const add=(id,store,time,phone='0612345678',sku='P1')=>{const payload=JSON.stringify({phone,lines:[{sku,name:'Produit '+sku}]});db.prepare('INSERT INTO youcan_orders(id,store_id,remote_id,reference,payload,source_updated_at,received_at,hydrated) VALUES(?,?,?,?,?,?,?,1)').run(id,store,id,id,payload,time,time);};
 add('native',NATIVE_STORE,'2026-01-01');add('external','external','2026-01-02');add('other','external','2026-01-03','0612345678','P2');
 assert.equal(activePhoneOrder(db,{phone:'0612345678',atlasSku:'P1'}).id,'native');
 assert.equal(reconcileWebsiteDuplicates(db,'external'),1);
 assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='external'").get().duplicate_of,'website:native');
 assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='other'").get().duplicate_of,null);db.close();
});
test('native assignment respects product permissions; queue uses existing website infrastructure',()=>{
 const db=setup();for(const email of ['a','b'])db.prepare("INSERT INTO members(email,active,work_channel) VALUES(?,1,'website')").run(email);
 db.prepare('INSERT INTO member_products VALUES(?,?)').run('b','stock1');
 const payload=JSON.stringify({currency:'MAD',blocked:false}),prepared=JSON.stringify({atlasStockId:'stock1'});
 db.prepare('INSERT INTO youcan_orders(id,store_id,remote_id,reference,payload,prepared_payload,source_updated_at,received_at,hydrated) VALUES(?,?,?,?,?,?,?,?,1)').run('native',NATIVE_STORE,'native','FL-test',payload,prepared,'now','now');
 assert.equal(assignWebsiteOrders(db,NATIVE_STORE),1);assert.equal(db.prepare('SELECT assigned_email FROM youcan_orders').get().assigned_email,'b');
 db.exec("UPDATE youcan_orders SET review_status='confirmed'");const row=db.prepare('SELECT * FROM youcan_orders').get();
 enqueueWebsiteDispatch(db,row,{email:'b'});assert.equal(claimDispatch(db).id,'native');db.close();
});
