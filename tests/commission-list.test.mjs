import {test} from 'node:test';import assert from 'node:assert/strict';
import {deliveredCommissionOrders,filterCommissionList,visibleCommissionMembers} from '../app/commission-list-rules.ts';
const order=(id,more={})=>({id,createdEmail:'a@test.com',createdBy:'Amal',tracking:'AT-'+id,atlasState:17,status:'sent',createdAt:'2026-10-21T23:30:00Z',payload:{fullname:'Client '+id},commissionPaymentStatus:'unpaid',...more});
test('commission list includes only delivered team parcels and isolates the selected agent',()=>{const rows=[order('a'),order('b',{createdEmail:'b@test.com'}),order('owner',{createdEmail:'owner@test.com'}),order('cancel',{status:'cancelled'}),order('draft',{tracking:null}),order('ongoing',{atlasState:12})],members=[{email:'a@test.com'},{email:'b@test.com'}];assert.deepEqual(deliveredCommissionOrders(rows,members).map(r=>r.id),['a','b']);assert.deepEqual(deliveredCommissionOrders(rows,members,' A@Test.com ').map(r=>r.id),['a']);assert.deepEqual(deliveredCommissionOrders(rows,[]),[])});
test('paid status, Morocco creation dates and search compose without modifying original orders',()=>{const rows=[order('a'),order('b',{commissionPaymentStatus:'paid'}),order('c',{createdAt:'2026-10-20T12:00:00Z'})];const filters={payment:'unpaid',from:'2026-10-22',to:'2026-10-22',query:'AT-A'};assert.deepEqual(filterCommissionList(rows,filters).map(r=>r.id),['a']);assert.deepEqual(filterCommissionList(rows,{...filters,payment:'paid',query:''}).map(r=>r.id),['b']);assert.equal(rows.length,3);assert.deepEqual(filterCommissionList(rows,{...filters,from:'2026-10-23'}),[])});

test('commission display hides suspended accounts and their parcels by default, without changing the original data',()=>{
 const members=[{email:'a@test.com',active:1,dueCents:1000},{email:'b@test.com',active:0,dueCents:2000},{email:'c@test.com',active:true,dueCents:3000},{email:'d@test.com',active:false,dueCents:4000}];
 const rows=members.map(m=>order(m.email,{createdEmail:m.email}));
 const visible=visibleCommissionMembers(members);
 assert.equal(visible.reduce((sum,m)=>sum+m.dueCents,0),4000);
 assert.deepEqual(deliveredCommissionOrders(rows,visible).map(r=>r.id),['a@test.com','c@test.com']);
 assert.equal(visibleCommissionMembers(members,true).length,4);
 assert.equal(members.reduce((sum,m)=>sum+m.dueCents,0),10000);
});
