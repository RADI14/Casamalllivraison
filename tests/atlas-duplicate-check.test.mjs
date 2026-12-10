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
test('incomplete Atlas response fails closed',async()=>{
 await assert.rejects(atlasDuplicate('test',candidate,undefined,async()=>Response.json({success:true,data:[]})));
});
test('cancelled, refused, returned and postponed are blocked; only delivered releases',async()=>{
 for(const stateName of ['Annulée','Refusée','Retournée','Reportée','En cours']){
  assert.equal(await atlasDuplicate('test',candidate,undefined,async()=>Response.json({success:true,totalPages:1,data:[{...candidate,code:'old',stateName,cancelled:stateName==='Annulée'}]})),'old');
 }
 assert.equal(await atlasDuplicate('test',candidate,undefined,async()=>Response.json({success:true,totalPages:1,data:[{...candidate,code:'old',stateId:17}]})),null);
});
