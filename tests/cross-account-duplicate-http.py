import os,subprocess,tempfile,time,urllib.request,urllib.error,json,secrets,sqlite3,uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
root=Path.cwd()
with tempfile.TemporaryDirectory() as tmp:
 base='http://127.0.0.1:3198';f=tmp+'/db.sqlite';pw=secrets.token_urlsafe(24);preload=Path(tmp)/'mock.mjs';calls=Path(tmp)/'posts.jsonl'
 preload.write_text('''import {appendFileSync} from 'node:fs';
 const previous=globalThis.fetch,parcels=new Map();
 globalThis.fetch=async(url,opt={})=>{
 if(!String(url).startsWith('https://api.atlaslivraison.com/')){if(String(url).startsWith('http://127.0.0.1:3198/'))return previous(url,opt);throw Error('External network disabled in duplicate regression test');}
 const u=new URL(url);
 if(u.pathname.endsWith('/stocks'))return Response.json({success:true,data:[{stockId:'stock-x',sku:'SKU-X',name:'قواعد تثبيت الغسالة',available:999},{stockId:'stock-y',sku:'SKU-Y',name:'Autre produit',available:999}]});
 if(u.pathname.endsWith('/cities'))return Response.json({success:true,data:[{id:'test',name:'Test city'}]});
 if(u.pathname.endsWith('/stores'))return Response.json({success:true,data:[]});
 if(u.pathname.endsWith('/colis')&&opt.method==='POST'){
  const p=JSON.parse(opt.body),code='TEST-'+p.importRef,r={...p,code,stateId:1,stateName:'Nouveau',cfees:35};
  parcels.set(code,r);appendFileSync(process.env.MOCK_CALLS,JSON.stringify(r)+'\\n');return Response.json({success:true,data:r},{status:201});
 }
 if(u.pathname.endsWith('/colis'))return Response.json({success:true,totalPages:1,data:[...parcels.values()]});
 if(u.pathname.includes('/colis/')){const r=parcels.get(u.pathname.split('/').at(-1));return Response.json({success:!!r,data:r});}
 return Response.json({success:true,data:[]});
 };''')
 env={**{k:os.environ[k] for k in ['PATH','HOME','TMPDIR','LANG','LC_ALL'] if k in os.environ},'SQLITE_PATH':f,'OWNER_EMAIL':'owner@test.invalid','ADMIN_PASSWORD':pw,'ATLAS_API_KEY':'mock-key','PORT':'3198','HOSTNAME':'127.0.0.1','NODE_ENV':'production','APP_URL':base,'ATLAS_AUTO_SYNC':'false','YOUCAN_STORE_ID':'test-store','YOUCAN_COD_BACKFILL_AUTO':'false','MOCK_CALLS':str(calls)}
 log=open(Path(tmp)/'server.log','w');proc=subprocess.Popen(['node','--import',str(preload),'.next/standalone/server.js'],cwd=root,env=env,stdout=log,stderr=log)
 def req(path,b=None,cookie=''):
  headers={'Origin':base,'Content-Type':'application/json','Cookie':cookie}
  request=urllib.request.Request(base+path,headers=headers,data=json.dumps(b).encode() if b is not None else None)
  try:r=urllib.request.urlopen(request,timeout=40)
  except urllib.error.HTTPError as e:r=e
  return r.status,r.headers,json.loads(r.read())
 def login(email,pwd):
  st,h,r=req('/api/auth/login',{'email':email,'password':pwd});assert st==200,r
  return h['Set-Cookie'].split(';')[0]
 def report(label,response,expected,code=None):
  st,_,b=response;print(label,st,b.get('code',''),flush=True);assert st==expected,(label,st,b);assert not code or b.get('code')==code,(label,b)
 def submit(cookie,phone,quantity=1,stock='stock-x',city='Test city',**extra):
  return req('/api/orders',{'action':'create','requestId':str(uuid.uuid4()),'payload':{'fullname':'Fictional test customer','phone':phone,'phone2':'','address':'Fake test address 123','cityId':'test','cityName':city,'storeId':'','product':'قواعد تثبيت الغسالة' if stock=='stock-x' else 'Autre produit','quantity':quantity,'price':100 if quantity==1 else 150,'note':'','atlasStockId':stock,**extra}},cookie)
 def website(phone,store='test-store',name='قواعد تثبيت الغسالة',sku='SKU-X',hydrated=1,prepared=None):
  id=str(uuid.uuid4()); payload={'fullname':'Fictional test customer','phone':phone,'phone2':'','address':'Fake test address 123','cityName':'Test city','price':100,'currency':'MAD','blocked':False,'lines':[{'productId':'source-id','name':name,'sku':sku,'quantity':1}] if name else []}
  with sqlite3.connect(f) as db:
   db.execute('INSERT INTO youcan_orders(id,store_id,remote_id,reference,payload,source_updated_at,received_at,hydrated,assigned_email,prepared_payload) VALUES(?,?,?,?,?,?,?,?,?,?)',(id,store,id,id,json.dumps(payload),'2026-12-26T10:00:00Z','2026-12-26T10:00:00Z',hydrated,'web@test.invalid',json.dumps(prepared) if prepared else None))
  return id
 try:
  for i in range(100):
   try:
    if req('/api/health')[0]==200:break
   except Exception:pass
   if proc.poll() is not None:raise RuntimeError('server exited')
   time.sleep(.2)
  owner=login('owner@test.invalid',pw);agents={}
  for nm in ['a','b','web']:
   email=nm+'@test.invalid';p=secrets.token_urlsafe(24)
   assert req('/api/team',{'action':'create','name':nm,'email':email,'password':p},owner)[0]==200
   if nm=='web':assert req('/api/team',{'action':'channel','email':email,'workChannel':'website'},owner)[0]==200
   assert req('/api/team-products',{'email':email,'stockIds':['stock-x','stock-y']},owner)[0]==200
   agents[nm]=login(email,p)
  a,b,web=map(agents.get,['a','b','web'])
  report('A creates new order',submit(a,'0611111111'),201)
  assert req('/api/orders',cookie=b)[2]['orders']==[]
  report('B same phone+product qty 2 changed city',submit(b,'+212611111111',2,city='Different city'),409,'active_phone_order')
  report('B same phone other product',submit(b,'0611111111',stock='stock-y'),201)
  for store,phone in [('test-store','0611111112'),('storeep:393811504580795084','0611111113')]:
   website(phone,store)
   report('Pending '+store+' assigned to website account: B same phone+product',submit(b,phone,2),409,'active_phone_order')
  siteid=website('0611111111')
  report('Website entry after WhatsApp from A: confirmation attempt',req('/api/youcan',{'action':'status','id':siteid,'status':'confirmed'},web),409,'active_phone_order')
  with ThreadPoolExecutor(max_workers=2) as pool:
   responses=list(pool.map(lambda c:submit(c,'0611111114'),[a,b]))
  print('Concurrent A and B',sorted(x[0] for x in responses),flush=True);assert sorted(x[0] for x in responses)==[201,409]
  with sqlite3.connect(f) as db:
   rows=db.execute('SELECT created_email,payload,tracking FROM orders').fetchall()
   assert len(rows)==3
  # Quantity aliases and pending import cannot bypass the global guard.
  website('0611111115',name='قواعد تثبيت الغسالة X2',sku='')
  report('Website title suffix X2 and absent SKU',submit(b,'0611111115'),409,'active_phone_order')
  pending=website('0611111116',name=None,sku='',hydrated=0)
  report('Website unhydrated and product unknown',submit(b,'0611111116'),409,'website_product_pending')
  with sqlite3.connect(f) as db:
   payload=json.loads(db.execute('SELECT payload FROM youcan_orders WHERE id=?',(pending,)).fetchone()[0])
   assert db.execute('SELECT duplicate_of FROM youcan_orders WHERE id=?',(pending,)).fetchone()[0] is None
   payload['lines']=[{'productId':'other-source','name':'Autre produit','sku':'SKU-Y','quantity':1}]
   db.execute('UPDATE youcan_orders SET hydrated=1,payload=? WHERE id=?',(json.dumps(payload),pending))
  report('Hydration completed, same phone different product',submit(b,'0611111116'),201)
  report('Hydration completed, same phone same product',submit(b,'0611111116',stock='stock-y'),409,'active_phone_order')
  website('0611111117',name=None,sku='',hydrated=0)
  site=website('0611111117')
  report('Website confirmation held until other import settles',req('/api/youcan',{'action':'status','id':site,'status':'confirmed'},web),409,'website_product_pending')
  assert len(calls.read_text().splitlines())==4
  print('Atlas mock post count: 4 allowed orders only',flush=True)
 finally:
  proc.terminate();proc.wait(timeout=10);log.close()
