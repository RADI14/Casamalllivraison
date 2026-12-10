import {test} from 'node:test';
import assert from 'node:assert/strict';
import {atlasDuplicate} from '../server/atlas-duplicate-check.ts';
const candidate={phone:'0612345678',product:'Chopper',atlasSku:'CH'};
test('carrier checks all pages and ignores different products and delivered parcels',async()=>{
 const pages=[
 [{code:'different',phone:candidate.phone,product:'Knife',stateId:1},{code:'delivered',phone:candidate.phone,product:'Chopper',stateId:17}],
 [{code:'match',phone:'+212612345678',product:'Chopper',stateId:2}]
 ];
 const fetcher=async url=>Response.json({success:true,totalPages:2,data:pages[Number(new URL(url).searchParams.get('page'))-1]});
 assert.equal(await atlasDuplicate('test',candidate,undefined,fetcher),'match');
});
test('successful empty page without pagination permits a new order',async()=>{
 assert.equal(await atlasDuplicate('test',candidate,undefined,async()=>Response.json({success:true,data:[]})),null);
});
test('incomplete nonempty Atlas response and failed HTTP remain blocked',async()=>{
 await assert.rejects(atlasDuplicate('test',candidate,undefined,async()=>Response.json({success:true,data:[{code:'other'}]})));
 await assert.rejects(atlasDuplicate('test',candidate,undefined,async()=>Response.json({success:false,data:[]},{status:429})));
});
test('numeric pagination and delivered state strings are supported',async()=>{
 assert.equal(await atlasDuplicate('test',candidate,undefined,async()=>Response.json({success:true,pagination:{totalPages:'1'},data:[{...candidate,stateId:'17'}]})),null);
});
test('cancelled, refused, returned and postponed are blocked; only delivered releases',async()=>{
 for(const stateName of ['Annulée','Refusée','Retournée','Reportée','En cours']){
  assert.equal(await atlasDuplicate('test',candidate,undefined,async()=>Response.json({success:true,totalPages:1,data:[{...candidate,code:'old',stateName,cancelled:stateName==='Annulée'}]})),'old');
 }
 assert.equal(await atlasDuplicate('test',candidate,undefined,async()=>Response.json({success:true,totalPages:1,data:[{...candidate,code:'old',stateId:17}]})),null);
});
