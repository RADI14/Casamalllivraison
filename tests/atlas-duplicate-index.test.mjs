import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAtlasDuplicateIndex} from '../server/atlas-duplicate-index.ts';
const phone='0612345678',candidate={phone,product:'Chopper'};
const make=(code,extra={})=>({code,phone:'0699999999',product:'Knife',stateId:1,...extra});
test('one shared history scan, then only recent page for a new order',async()=>{
 const pages=[[make('a')],[make('b')],[make('c')]];
 const calls=[];const s={};
 const index=createAtlasDuplicateIndex(async url=>{const p=Number(new URL(url).searchParams.get('page'));calls.push(p);return Response.json({success:true,totalPages:pages.length,data:pages[p-1]})},()=>0,()=>s);
 await Promise.all([index.refresh('key'),index.refresh('key')]);assert.deepEqual(calls,[1,2,3]);
 assert.equal(await index.check('key',candidate),null);assert.deepEqual(calls,[1,2,3,1]);
 pages[0].unshift(make('new',{...candidate}));
 assert.equal(await index.check('key',candidate),'new');
});
test('older active matches are verified live and delivered parcels release the rule',async()=>{
 const pages=[[make('a')],[make('old',{...candidate})]];
 let stateId=1;const s={};
 const index=createAtlasDuplicateIndex(async url=>{const u=new URL(url);if(u.pathname.endsWith('/old'))return Response.json({success:true,data:make('old',{...candidate,stateId})});const p=Number(u.searchParams.get('page'));return Response.json({success:true,totalPages:2,data:pages[p-1]})},()=>0,()=>s);
 await index.refresh('key');assert.equal(await index.check('key',candidate),'old');stateId=17;assert.equal(await index.check('key',candidate),null);
});
test('new pages before known anchor are checked and incomplete history fails closed',async()=>{
 const s={};let pages=[[make('a')],[make('b')]];
 const index=createAtlasDuplicateIndex(async url=>{const p=Number(new URL(url).searchParams.get('page'));return Response.json({success:true,totalPages:pages.length,data:pages[p-1]})},()=>0,()=>s);
 await index.refresh('key');pages=[[make('new1')],[make('new2',{...candidate})],...pages];
 assert.equal(await index.check('key',candidate),'new2');
 const bad=createAtlasDuplicateIndex(async()=>Response.json({success:true,totalPages:3,data:[]}),()=>0,()=>({}));
 await assert.rejects(bad.refresh('key'));
});
test('recovers immutable reference, never a mere telephone match or duplicate reference',async()=>{
 const s={};let rows=[make('own',{...candidate,importRef:'own-id'}),make('other',{...candidate})];
 const index=createAtlasDuplicateIndex(async url=>{const u=new URL(url);return u.pathname.endsWith('/own')?Response.json({success:true,data:rows[0]}):Response.json({success:true,totalPages:1,data:rows})},()=>0,()=>s);
 assert.equal((await index.findReference('key','own-id')).code,'own');
 assert.equal(await index.findReference('key','missing'),null);
 rows.push(make('second',{importRef:'own-id'}));
 assert.equal(await index.findReference('key','own-id'),null);
});
