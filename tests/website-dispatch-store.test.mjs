import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {enqueueWebsiteDispatch,claimDispatch} from '../server/website-dispatch-store.ts';
const row={id:'website1',review_status:'confirmed',hydrated:1,payload:JSON.stringify({currency:'MAD'}),source_updated_at:'2026-12-10',prepared_payload:null};
const actor={email:'agent@example.com'};
test('enqueues instantly without a carrier request and deduplicates concurrent clicks',()=>{
 const db=new DatabaseSync(':memory:');
 assert.equal(enqueueWebsiteDispatch(db,row,actor,1).queued,true);
 enqueueWebsiteDispatch(db,row,actor,2);
 const job=claimDispatch(db,3);assert.equal(job.id,row.id);assert.equal(job.state,'running');assert.equal(job.queued_at,1);
 enqueueWebsiteDispatch(db,row,actor,4);assert.equal(claimDispatch(db,5),undefined);db.close();
});
test('failed jobs can be explicitly requeued, and unconfirmed rows never enter queue',()=>{
 const db=new DatabaseSync(':memory:');
 assert.throws(()=>enqueueWebsiteDispatch(db,{...row,review_status:'new'},actor));
 enqueueWebsiteDispatch(db,row,actor,1);claimDispatch(db,2);
 db.exec("UPDATE website_dispatch_queue SET state='error',error='Atlas error'");
 enqueueWebsiteDispatch(db,row,actor,3);const job=claimDispatch(db,4);assert.equal(job.error,null);assert.equal(job.queued_at,3);db.close();
});
test('a restart can reclaim an expired lease without creating another queue entry',()=>{
 const db=new DatabaseSync(':memory:');enqueueWebsiteDispatch(db,row,actor,1);const job=claimDispatch(db,2);assert.equal(claimDispatch(db,3),undefined);assert.equal(claimDispatch(db,job.lease_until+1).id,row.id);db.close();
});
