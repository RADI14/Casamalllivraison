import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {activePhoneOrder,reconcileWebsiteDuplicates} from '../server/phone-orders.ts';
function setup(){process.env.YOUCAN_STORE_ID='test-store';const db=new DatabaseSync(':memory:');for(const file of ['0027_youcan.sql','0028_youcan_workflow.sql','0029_youcan_phone_duplicates.sql','0031_youcan_order_trash.sql'])db.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));db.exec('CREATE TABLE orders(id TEXT PRIMARY KEY,payload TEXT,status TEXT,atlas_state INTEGER,atlas_state_name TEXT)');return db;}
function incoming(db,id,phone,patch={}){db.prepare('INSERT INTO youcan_orders(id,store_id,remote_id,reference,payload,source_updated_at,received_at,review_status,hydrated) VALUES(?,?,?,?,?,?,?,?,1)').run(id,'test-store',id,id,JSON.stringify({phone,product:"Chopper",...patch}),id,id,'new');}
test('different source orders using local/international phone formats expose only the first; invalid and empty numbers are not merged',()=>{const db=setup();incoming(db,'1','06 12 34 56 78');incoming(db,'2','+212612345678');incoming(db,'3','00212 (0)612345678');incoming(db,'4','');incoming(db,'5','');incoming(db,'6','0612345679');assert.equal(reconcileWebsiteDuplicates(db,'test-store'),2);assert.deepEqual(db.prepare('SELECT id FROM youcan_orders WHERE duplicate_of IS NULL ORDER BY id').all().map(o=>o.id),['1','4','5','6']);assert.equal(activePhoneOrder(db,{phone:'212612345678',product:'Chopper'}).id,'1');assert.equal(activePhoneOrder(db,{phone:'0612345678',product:'Chopper'},'1'),null);assert.equal(reconcileWebsiteDuplicates(db,'test-store'),0);db.close()});
test('active WhatsApp parcels reserve both phones; suppressed website repeats stay hidden after delivery, while a new purchase can enter',()=>{const db=setup();db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run('parcel',JSON.stringify({phone:'0612345678',phone2:'0712345678',product:'Chopper'}),'sent',1,'En cours');incoming(db,'1','+212712345678');assert.equal(reconcileWebsiteDuplicates(db,'test-store'),1);assert.equal(db.prepare('SELECT duplicate_of FROM youcan_orders').get().duplicate_of,'order:parcel');assert.equal(activePhoneOrder(db,{phone:'0612345678',product:'Chopper'}).kind,'order');db.exec("UPDATE orders SET atlas_state=17,atlas_state_name='Livré'");incoming(db,'2','0712345678');reconcileWebsiteDuplicates(db,'test-store');assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='1'").get().duplicate_of,'order:parcel');assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='2'").get().duplicate_of,null);db.close()});
test('cancelled website orders reserve the same phone and product',()=>{const db=setup();incoming(db,'1','0612345678');db.exec("UPDATE youcan_orders SET review_status='cancelled'");incoming(db,'2','0612345678');incoming(db,'3','0612345678',{product:'Knife'});reconcileWebsiteDuplicates(db,'test-store');assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='2'").get().duplicate_of,'website:1');assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='3'").get().duplicate_of,null);db.close()});

test('distinct products are allowed in both directions, including the previously suppressed order',()=>{
 const db=setup(),phone='0612345678';
 incoming(db,'website-first',phone,{lines:[{name:'Kitchen knife',sku:'K1'}]});
 assert.equal(activePhoneOrder(db,{phone,product:'Wooden press'}),null);
 assert.equal(activePhoneOrder(db,{phone,atlasSku:'K1',product:'Knife'}).id,'website-first');
 db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run('whatsapp-first',JSON.stringify({phone,product:'Chopper',atlasSku:'CH'}),'sent',1,'En cours');
 incoming(db,'website-second','+212612345678',{lines:[{name:'Herb grinder',sku:'HG'}]});
 db.exec("UPDATE youcan_orders SET duplicate_of='website:website-first' WHERE id='website-second'");
 incoming(db,'website-third',phone,{lines:[{name:'Chopper',sku:'CH'}]});
 assert.equal(reconcileWebsiteDuplicates(db,'test-store'),1);
 assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='website-second'").get().duplicate_of,null);
 assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='website-third'").get().duplicate_of,'order:whatsapp-first');
 assert.equal(activePhoneOrder(db,{phone,stockItems:[{stockId:'x',sku:'HG'}]}).id,'website-second');
 assert.equal(reconcileWebsiteDuplicates(db,'test-store'),0);
 db.close();
});
test('same YouCan product ID with changed title and offer SKU is still blocked',()=>{
 const db=setup();incoming(db,'1','0612345678',{lines:[{productId:'P1',name:'Old title',sku:'O1'}]});
 incoming(db,'2','+212612345678',{lines:[{productId:'P1',name:'New title',sku:'O2'}]});
 incoming(db,'3','0612345678',{lines:[{productId:'P2',name:'Different',sku:'O3'}]});
 assert.equal(reconcileWebsiteDuplicates(db,'test-store'),1);
 assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='2'").get().duplicate_of,'website:1');
 assert.equal(db.prepare("SELECT duplicate_of FROM youcan_orders WHERE id='3'").get().duplicate_of,null);
 db.close();
});
test('converted Website product IDs survive a different warehouse name and SKU, phones and Arabic diacritics normalize',()=>{
 const db=setup(),phone='0612345678';
 incoming(db,'source',phone,{lines:[{productId:'stable',name:'فرّامة الخضر',sku:'OFFER1'}]});
 db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run('parcel',JSON.stringify({phone:612345678,product:'Warehouse chopper',atlasSku:'WAREHOUSE'}),'sent',1,'Nouveau');
 db.exec("UPDATE youcan_orders SET local_order_id='parcel' WHERE id='source'");
 incoming(db,'retry','٠٦١٢٣٤٥٦٧٨',{lines:[{productId:'stable',name:'New offer',sku:'OFFER2'}]});
 assert.equal(reconcileWebsiteDuplicates(db,'test-store'),1);
 assert.equal(activePhoneOrder(db,{phone,product:'فرامة الخضر'}).id,'parcel');
 assert.equal(activePhoneOrder(db,{phone,product:'Knife'}),null);
 db.close();
});
test('prepared form keeps original product ID and selected warehouse stock',()=>{
 const db=setup();incoming(db,'source','0612345678',{lines:[{productId:'stable',name:'Shop name',sku:'OFFER'}]});
 db.prepare('UPDATE youcan_orders SET prepared_payload=? WHERE id=?').run(JSON.stringify({phone:'0612345678',product:'Warehouse name',items:[{stockId:'stock-x',quantity:2}]}),'source');
 assert.equal(activePhoneOrder(db,{phone:'0612345678',stockItems:[{stockId:'stock-x'}]}).id,'source');
 assert.equal(activePhoneOrder(db,{phone:'0612345678',lines:[{productId:'stable',sku:'changed'}]}).id,'source');
 db.close();
});

test('explicit quantity suffix is a product alias for both website and stock names, not a plain model number',()=>{
 const db=setup(),phone='0612345678';
 for(const [i,suffix] of [' X2',' x 2',' ×٢',' (X۳)'].entries()) {
  incoming(db,'offer-'+i,phone,{lines:[{name:'قواعد تثبيت الغسالة'+suffix,sku:''}]});
  assert.equal(activePhoneOrder(db,{phone,stockItems:[{name:'قواعد تثبيت الغسالة'}]}).kind,'website');
  db.exec('DELETE FROM youcan_orders');
 }
 incoming(db,'model',phone,{lines:[{name:'Mixer 300'}]});
 assert.equal(activePhoneOrder(db,{phone,product:'Mixer 500'}),null);
 assert.equal(activePhoneOrder(db,{phone,product:'Mixer'}),null);
 db.close();
});
test('unknown or partial website import holds same phone without suppressing it; hydration releases distinct product',()=>{
 const db=setup(),phone='0612345678',candidate={phone,product:'Chopper'};
 incoming(db,'pending',phone,{product:'',lines:[{productId:'source-only',sku:'',name:''}]});
 db.exec("UPDATE youcan_orders SET hydrated=0");
 assert.equal(activePhoneOrder(db,candidate).kind,'website_pending');
 assert.equal(activePhoneOrder(db,{...candidate,phone:'0612345679'}),null);
 assert.equal(activePhoneOrder(db,candidate,'pending'),null);
 assert.equal(reconcileWebsiteDuplicates(db,'test-store'),0);
 assert.equal(db.prepare('SELECT duplicate_of FROM youcan_orders').get().duplicate_of,null);
 db.prepare('UPDATE youcan_orders SET hydrated=1,payload=?').run(JSON.stringify({phone,lines:[{name:'Knife',sku:'K'}]}));
 assert.equal(activePhoneOrder(db,candidate),null);
 assert.equal(activePhoneOrder(db,{phone,product:'Knife'}).kind,'website');
 db.prepare('UPDATE youcan_orders SET hydrated=1,payload=?').run(JSON.stringify({phone,lines:[{name:'Knife',sku:'K'},{productId:'unknown'}]}));
 assert.equal(activePhoneOrder(db,candidate).kind,'website_pending');
 db.exec("UPDATE youcan_orders SET review_status='cancelled'");
 assert.equal(activePhoneOrder(db,candidate),null);
 db.close();
});
