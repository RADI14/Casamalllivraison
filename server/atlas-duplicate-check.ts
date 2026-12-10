import {atlasFetch} from '../app/atlas-http.ts';
import {matches,phones,products} from './phone-orders.ts';
const base='https://api.atlaslivraison.com/api/external/colis';
export function isActiveAtlasParcel(p:any){
 const state=String(p.stateName??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 return Number(p.stateId)!==17&&!['livre','livree','delivered'].includes(state);
}
// Check every page returned by Atlas; never interpret an incomplete response as no duplicate.
export async function atlasDuplicate(key:string,candidate:any,excludeId?:string,fetcher=atlasFetch){
 if(!phones(candidate).length||!products(candidate).size)return null;
 for(const phone of phones(candidate)){
  for(let page=1;page<=1000;page++){
   const query=new URLSearchParams({phone,limit:'100',page:String(page)});
   const response=await fetcher(base+'?'+query,{headers:{'x-api-key':key},cache:'no-store',signal:AbortSignal.timeout(30000)},1);
   const j:any=await response.json().catch(()=>null);
   const failure=()=>Error('Impossible de vérifier les doublons Atlas (HTTP '+response.status+'). Réessayez avant de confirmer.');
   if(!response.ok||j?.success!==true||!Array.isArray(j.data))throw failure();
   const rawTotal=j.totalPages??j.pagination?.totalPages;
   // A successful empty first page is a valid no-match response even when
   // Atlas omits pagination. Never accept a missing page in a nonempty scan.
   if(page===1&&!j.data.length&&rawTotal==null)break;
   const total=typeof rawTotal==='string'&&/^\d+$/.test(rawTotal)?Number(rawTotal):rawTotal;
   if(!Number.isSafeInteger(total)||total<0||total>1000||(page<total&&!j.data.length)||(total===0&&j.data.length))throw failure();
   for(const parcel of j.data){
    if(!isActiveAtlasParcel(parcel)||excludeId&&(parcel.importRef===excludeId||parcel.reference===excludeId))continue;
    if(matches(candidate,parcel))return String(parcel.code||'active');
   }
   if(page>=total)break;
  }
 }
 return null;
}
