"""Native ecommerce integration using a scratch database and mocked Atlas/advertising APIs."""
import os, subprocess, tempfile, time, urllib.request, urllib.error, json, secrets, sqlite3, uuid, hashlib
from pathlib import Path
root=Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory() as tmp:
 password=secrets.token_urlsafe(24); base='http://127.0.0.1:3198'; dbfile=tmp+'/db.sqlite'
 mock=Path(tmp)/'mock.mjs'
 mock.write_text("""const old=globalThis.fetch;globalThis.fetch=async(url,opt={})=>{const u=String(url);
 if(u.startsWith('https://api.atlaslivraison.com/')) {
 if(u.endsWith('/cities'))return Response.json({success:true,data:[{id:'c',name:'Kenitra'}]});
 if(u.endsWith('/stocks'))return Response.json({success:true,data:[{stockId:'s',sku:'SKU1',name:'Test product',available:10}]});
 if(u.endsWith('/stores'))return Response.json({success:true,data:[{id:'store',name:'Casamall'}]});
 if(u.endsWith('/colis')&&opt.method==='POST'){const b=JSON.parse(opt.body);if(b.price!==199||b.quantity!==2||!['0612345678','0623456789'].includes(b.phone))return Response.json({success:false,message:'Invalid simulated parcel'},{status:400});return Response.json({success:true,data:{code:b.phone==='0612345678'?'TEST-NATIVE':'TEST-AUTO',cfees:30}});}
 return Response.json({success:true,data:[]});}
 if(u.startsWith('https://graph.facebook.com/'))return Response.json({events_received:1});
 if(u.startsWith('https://business-api.tiktok.com/'))return Response.json({code:0});
 return old(url,opt);
 };""")
 env={**os.environ,'SQLITE_PATH':dbfile,'OWNER_EMAIL':'owner@test.com','ADMIN_PASSWORD':password,'ATLAS_AUTO_SYNC':'false','ATLAS_API_KEY':'simulated','PORT':'3198','HOSTNAME':'127.0.0.1','NODE_ENV':'production','APP_URL':base,'YOUCAN_STORE_ID':'external','YOUCAN_CLIENT_SECRET':'','YOUCAN_COD_BACKFILL_AUTO':'false'}
 log=open('/tmp/ecommerce-http.log','w');p=subprocess.Popen(['node','--import',str(mock),'.next/standalone/server.js'],cwd=root,env=env,stdout=log,stderr=log)
 def req(path,body=None,cookie='',origin=base):
  headers={'Origin':origin,'Content-Type':'application/json','Cookie':cookie}
  try:r=urllib.request.urlopen(urllib.request.Request(base+path,data=json.dumps(body).encode() if body is not None else None,headers=headers),timeout=20)
  except urllib.error.HTTPError as e:r=e
  data=r.read().decode();return r.status,r.headers,json.loads(data) if r.headers.get('Content-Type','').startswith('application/json') else data
 try:
  for _ in range(100):
   try:
    if req('/api/health')[0]==200:break
   except Exception:pass
   if p.poll() is not None:raise RuntimeError('server exited')
   time.sleep(.2)
  else:raise RuntimeError('health timed out')
  status,h,_=req('/api/auth/login',{'email':'owner@test.com','password':password});assert status==200
  owner=h['Set-Cookie'].split(';')[0]
  assert req('/api/ecommerce')[0]==403
  assert req('/api/ecommerce',{'action':'save'},owner,origin='https://evil.example')[0]==403
  config={'shop':'casamall','slug':'test','title':'Test product','domain':'','language':'ar','accent':'#157347','stockId':'s','sku':'SKU1','productName':'Test product','atlasStoreId':'store','offers':[{'quantity':2,'price':199,'label':''}],'blocks':[{'type':'text','value':'Test landing page','alt':''},{'type':'form','value':'','alt':''}],'metaPixel':'123456789','metaToken':'test-meta-token','tiktokPixel':'C123456','tiktokToken':'test-tiktok-token','autoDispatch':False,'freeDelivery':True}
  status,_,saved=req('/api/ecommerce',{'action':'save','config':config},owner);assert status==200,saved
  pageid=saved['page']['id'];assert 'metaTokenCipher' not in saved['page']['config'];assert req('/shop/casamall/test')[0]==404
  status,_,published=req('/api/ecommerce',{'action':'publish','id':pageid,'config':config},owner);assert status==200,published
  status,_,html=req('/shop/casamall/test');assert status==200 and 'Test product' in html and 'test-meta-token' not in html and 'test-tiktok-token' not in html
  status,_,catalog=req('/api/ecommerce/catalog?shop=casamall&slug=test');assert status==200 and catalog['cities'][0]['name']=='Kenitra' and catalog['available']==9,catalog
  sql=sqlite3.connect(dbfile);version=hashlib.sha256(sql.execute('SELECT published FROM ecommerce_pages WHERE id=?',(pageid,)).fetchone()[0].encode()).hexdigest()
  order={'shop':'casamall','slug':'test','version':version,'requestId':str(uuid.uuid4()),'fullname':'Test Client','phone':'0612345678','address':'10 Rue de test, Kenitra','cityId':'c','quantity':2,'expectedPrice':199,'consent':False}
  assert req('/api/ecommerce/checkout',{**order,'expectedPrice':1})[0]==409
  assert req('/api/ecommerce/checkout',{**order,'phone':'+212612345678'})[0]==400
  assert req('/api/ecommerce/checkout',{**order,'cityId':'fake'})[0]==400
  status,_,created=req('/api/ecommerce/checkout',order);assert status==201,created
  assert created['price']==199
  assert req('/api/ecommerce/catalog?shop=casamall&slug=test')[2]['available']==8
  assert req('/api/ecommerce/checkout',order)[0]==200
  assert req('/api/ecommerce/checkout',{**order,'requestId':str(uuid.uuid4())})[0]==409
  assert sql.execute('SELECT count(*) FROM ecommerce_events').fetchone()[0]==0
  status,_,inbox=req('/api/youcan',cookie=owner);assert status==200,inbox
  assert len(inbox['orders'])==1 and inbox['orders'][0]['store_id']=='fastlivraison-native' and inbox['orders'][0]['payload']['price']==199
  saved_order=inbox['orders'][0]
  assert req('/api/youcan',{'action':'status','id':saved_order['id'],'status':'confirmed','sourceUpdatedAt':saved_order['source_updated_at']},owner)[0]==200
  assert req('/api/youcan',{'action':'send','id':saved_order['id']},owner)[0]==202
  for _ in range(70):
   _,_,orders=req('/api/orders',cookie=owner)
   if any(o['tracking']=='TEST-NATIVE' for o in orders['orders']):break
   time.sleep(.3)
  else:raise AssertionError(orders)
  assert orders['orders'][0]['source']=='website'
  # A second customer's consent queues both encrypted server-side conversions.
  order2={**order,'requestId':str(uuid.uuid4()),'phone':'0712345678','consent':True}
  status,_,created2=req('/api/ecommerce/checkout',order2);assert status==201,created2
  assert sql.execute('SELECT count(*) FROM ecommerce_events').fetchone()[0]==2
  assert all('0712345678' not in row[0] for row in sql.execute('SELECT payload FROM ecommerce_events'))
  status,_,auto=req('/api/ecommerce',{'action':'publish','id':pageid,'config':{**config,'autoDispatch':True}},owner);assert status==200,auto
  version=hashlib.sha256(sql.execute('SELECT published FROM ecommerce_pages WHERE id=?',(pageid,)).fetchone()[0].encode()).hexdigest()
  order3={**order,'requestId':str(uuid.uuid4()),'phone':'0623456789','version':version}
  status,_,created3=req('/api/ecommerce/checkout',order3);assert status==201,created3
  for _ in range(70):
   _,_,orders=req('/api/orders',cookie=owner)
   if any(o['tracking']=='TEST-AUTO' for o in orders['orders']):break
   time.sleep(.3)
  else:raise AssertionError(orders)
  assert req('/api/ecommerce',{'action':'unpublish','id':pageid},owner)[0]==200
  assert req('/shop/casamall/test')[0]==404
  assert sql.execute('SELECT count(*) FROM ecommerce_orders').fetchone()[0]==3
  sql.close()
  print('PASS: draft/publish, public checkout, exact COD amount, validation, idempotency, existing Website inbox and simulated Atlas dispatch, consent, unpublish.')
 finally:
  p.terminate();p.wait(timeout=20);log.close()
