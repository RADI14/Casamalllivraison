import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {normalizeStocks,stockSelection,atlasRead} from '../app/atlas-stock.ts';
test('Atlas catalogue retains stock IDs, SKUs, variants and available quantities without copying unrelated fields',()=>{const r=normalizeStocks([{stockId:'s',sku:'P-RED',product:'Press',color:'Red',size:'M',available:'4',frozen:false,internal:'private'}]);assert.deepEqual(r,[{stockId:'s',sku:'P-RED',name:'Press · Red · M',available:4,frozen:false}]);assert.throws(()=>normalizeStocks({data:[]}));});
test('empty or malformed stock values cannot create available inventory',()=>{assert.deepEqual(normalizeStocks([]),[]);assert.equal(normalizeStocks([{stockId:'s',available:'invalid'}])[0].available,0);assert.equal(normalizeStocks([{stockId:'s',available:-1}])[0].available,0);assert.equal(normalizeStocks([{name:'missing id',available:5}]).length,0)});
test('selection enforces the real stock ID, positive integer quantity, available balance and frozen flag',()=>{const stock=normalizeStocks([{stockId:'s',sku:'P',name:'Press',available:3,frozen:false},{stockId:'locked',available:50,frozen:true}]);assert.equal(stockSelection(stock,'s',3).sku,'P');for(const quantity of [0,-1,1.5,4,'2'])assert.throws(()=>stockSelection(stock,'s',quantity));assert.throws(()=>stockSelection(stock,'unknown',1));assert.throws(()=>stockSelection(stock,'locked',1));});
test('Atlas reads enforce success and reject HTTP errors or malformed data',async()=>{const previous=globalThis.fetch;try{let called;globalThis.fetch=async(url,options)=>{called={url,options};return Response.json({success:true,data:[{stockId:'s'}]})};assert.deepEqual(await atlasRead('test-secret','/stocks'),[{stockId:'s'}]);assert.equal(called.url,'https://api.atlaslivraison.com/api/external/stocks');assert.equal(called.options.headers['x-api-key'],'test-secret');globalThis.fetch=async()=>new Response('error code: 1010',{status:403});await assert.rejects(atlasRead('test-secret','/stocks'),/403/);globalThis.fetch=async()=>Response.json({success:false,data:[]});await assert.rejects(atlasRead('test-secret','/stocks'));}finally{globalThis.fetch=previous}});
test('new orders use canonical Atlas stockItems and never execute the former local stock decrement',()=>{
 const src=readFileSync(new URL('../server/create-order.ts',import.meta.url),'utf8');
 assert.match(src,/stockSelection\(available,i.stockId,i.quantity\)/);
 assert.match(src,/p.stockItems=items/);
 assert.match(src,/stock_released\)\s*VALUES\([^)]*,1\)/);
 assert.doesNotMatch(src,/UPDATE products SET stock=stock-/);
 assert.doesNotMatch(src,/raw.stockItems/);
 assert.match(src,/atlasParcelPayload\(p,o.id\)/);
 assert.match(src,/'Idempotency-Key':o.id/);
});
