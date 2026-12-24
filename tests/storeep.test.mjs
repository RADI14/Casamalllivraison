import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {parseStoreep,receiveStoreep,verifyStoreep} from '../server/storeep.ts';
import {STOREEP_STORE} from '../server/website-stores.ts';
import {activePhoneOrder,reconcileWebsiteDuplicates} from '../server/phone-orders.ts';
const fixture=(q=1,variant='قطّاعة وحدة',price=99)=>({order_id:'393815967693544592',order_number:12,order_total:price,order_cod_amount:price,order_currency:'MAD',order_status:'pending',customer_fullname:'Test',customer_phone:'+212612345678',customer_address1:'Test address',customer_city:'Rabat',order_items:[{product_id:'393815967693544592',product_name:'قطّاعة البصلة والثومة بالضغط',product_price:price,product_quantity:q,product_sku:'QTAAAALBSLAW',product_variants:[{name:'اختار العرض',value:variant}]}]});
const raw=o=>Buffer.from(JSON.stringify(o));
test('signed payload verification and replay resistance',()=>{const key='whsec_test',t='1797955200',body=raw(fixture()),sig=createHmac('sha256',key).update(t+'.').update(body).digest('hex'),header='t='+t+',v1='+sig;
 assert.ok(verifyStoreep(body,header,key,Number(t)*1000,t));assert.ok(!verifyStoreep(body,header,key,Number(t)*1000+301000));assert.ok(!verifyStoreep(raw(fixture(2)),header,key,Number(t)*1000));assert.ok(!verifyStoreep(body,header,'wrong',Number(t)*1000));});
test('all offers preserve physical units, SKU, exact COD, phone, legacy ID and ignore test orders',()=>{for(const [q,label,price,physical] of [[1,'قطّاعة وحدة',99,1],[1,'جوج قطّاعات',149,2],[2,'جوج قطّاعات',149,2],[1,'3 قطّاعات',199,3],[3,'3 قطّاعات',199,3]]){const parsed=parseStoreep(raw(fixture(q,label,price)));assert.equal(parsed.payload.lines[0].quantity,physical);assert.equal(parsed.payload.lines[0].sku,'QTAAAALBSLAW');assert.equal(parsed.payload.price,price);assert.equal(parsed.payload.phone,'0612345678');}
 assert.equal(parseStoreep(Buffer.from(JSON.stringify(fixture()).replace('"393815967693544592"','393815967693544592'))).id,'393815967693544592');
 assert.equal(parseStoreep(raw({...fixture(),order_is_test:true})),null);
 assert.equal(parseStoreep(raw({type:'order-created',store_id:STOREEP_STORE.split(':')[1],data:fixture()})).ref,'12');});
test('retry is idempotent and same phone+product deduplicates across providers',()=>{process.env.YOUCAN_STORE_ID='youcan-test';const db=new DatabaseSync(':memory:');for(const f of ['0027_youcan.sql','0028_youcan_workflow.sql','0029_youcan_phone_duplicates.sql','0031_youcan_order_trash.sql'])db.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));db.exec('CREATE TABLE orders(id TEXT PRIMARY KEY,payload TEXT,status TEXT,atlas_state INTEGER,atlas_state_name TEXT)');const parsed=parseStoreep(raw(fixture()));receiveStoreep(db,parsed,'2026-12-22T00:01:00Z');receiveStoreep(db,parsed,'2026-12-22T00:01:01Z');assert.equal(db.prepare('SELECT count(*) AS n FROM youcan_orders').get().n,1);assert.equal(activePhoneOrder(db,parsed.payload).kind,'website');db.prepare('INSERT INTO youcan_orders(id,store_id,remote_id,reference,payload,source_updated_at,received_at) VALUES(?,?,?,?,?,?,?)').run('old','youcan-test','2','2',JSON.stringify(parsed.payload),'2026-12-22T00:00:00Z','2026-12-22T00:00:00Z');assert.equal(reconcileWebsiteDuplicates(db,STOREEP_STORE),1);assert.equal(db.prepare('SELECT duplicate_of FROM youcan_orders WHERE store_id=?').get(STOREEP_STORE).duplicate_of,'website:old');db.close()});

test('dashboard event_data webhook preserves legacy IDs and safely ignores preview orders',()=>{
 const envelope={event_time:1797955200,event_source:'store',event_type:'order-created',store_name:'Kitchenstore',event_data:{...fixture(2,'جوج قطّاعات',149),order_is_test:false}};
 const parsed=parseStoreep(Buffer.from(JSON.stringify(envelope).replace('"393815967693544592"','393815967693544592')));
 assert.equal(parsed.id,'393815967693544592');assert.equal(parsed.ref,'12');assert.equal(parsed.payload.lines[0].quantity,2);assert.equal(parsed.payload.lines[0].sku,'QTAAAALBSLAW');assert.equal(parsed.payload.price,149);
 assert.equal(parseStoreep(raw({...envelope,event_data:{...envelope.event_data,order_is_test:true}})),null);
 assert.equal(parseStoreep(raw({...envelope,event_data:{...envelope.event_data,order_status:'abandoned'}})),null);
});

test('new products remain importable even before assigning a warehouse SKU',()=>{
 const order={...fixture(),order_items:[{product_id:'394508148494307967',product_name:'قطّاعة الخضر الكهربائية المحمولة',product_quantity:1,product_sku:null,product_variants:[]}],order_total:149,order_cod_amount:149};
 const parsed=parseStoreep(raw({event_data:order}));
 assert.equal(parsed.payload.lines[0].sku,'');assert.equal(parsed.payload.lines[0].name,order.order_items[0].product_name);assert.equal(parsed.payload.price,149);
});
