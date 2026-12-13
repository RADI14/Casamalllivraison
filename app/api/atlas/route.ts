import {refreshedAtlasStocks} from '../../../server/atlas-stock-refresh';
import {visibleStocks} from '../../../server/member-products';
import {env} from '../../../server/runtime';
import {getActor} from '../../access';
import {atlasRead} from '../../atlas-stock';
// Only cache the city directory. Stores, permissions and inventory remain live.
let directory:{key:string;until:number;request:Promise<any>}|undefined;
function cities(key:string){
 if(directory&&directory.key===key&&Date.now()<directory.until)return directory.request;
 const request=atlasRead(key,'/cities');
 directory={key,until:Date.now()+300000,request};
 request.catch(()=>{if(directory?.request===request)directory=undefined});
 return request;
}
export async function GET(req:Request){
 const actor=await getActor();if(!actor)return Response.json({error:'Connexion requise'},{status:401});
 const key=(env as unknown as Record<string,string>).ATLAS_API_KEY;
 if(!key)return Response.json({configured:false,cities:[],stores:[],stocks:[],stockReady:false});
 if(new URL(req.url).searchParams.get('stocksOnly')==='1'){
  try{const snapshot=await refreshedAtlasStocks(key);return Response.json({configured:true,stocks:visibleStocks(actor,snapshot.stocks),stockAsOf:new Date(snapshot.updatedAt).toISOString(),stockReady:true,stockStale:!!snapshot.stale},{headers:{'Cache-Control':'private, no-store'}})}
  catch{return Response.json({configured:true,stockReady:false,stockError:'Atlas stock is unavailable. Refresh the connection before creating an order.'},{status:502,headers:{'Cache-Control':'private, no-store'}})}
 }
 const rs=await Promise.allSettled([cities(key),atlasRead(key,'/stores'),refreshedAtlasStocks(key)]);
 const value=(i:number)=>rs[i].status==='fulfilled'?(rs[i] as PromiseFulfilledResult<any>).value:[];
 const failures=rs.filter(r=>r.status==='rejected').map(r=>(r as PromiseRejectedResult).reason?.message??'Atlas request failed.');
 return Response.json({configured:true,cities:value(0),stores:value(1),stocks:visibleStocks(actor,value(2)?.stocks??[]),...(rs[2].status==='fulfilled'?{stockAsOf:new Date(value(2).updatedAt).toISOString()}:{}),stockReady:rs[2].status==='fulfilled',stockStale:!!value(2)?.stale,...(failures.length?{error:failures.join(' ')}:{}),...(rs[2].status==='rejected'?{stockError:'Atlas stock is unavailable. Refresh the connection before creating an order.'}:{})},{headers:{'Cache-Control':'private, no-store'}});
}
