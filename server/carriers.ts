import type {DatabaseSync} from 'node:sqlite';
import {readFileSync,writeFileSync,renameSync} from 'node:fs';
const file=()=>process.env.SQLITE_PATH+'.withyou';
export function keys(){
 if(process.env.WITHYOU_KEY&&process.env.WITHYOU_TOKEN)return {key:process.env.WITHYOU_KEY,token:process.env.WITHYOU_TOKEN};
 try{const {key,token}=JSON.parse(readFileSync(file(),'utf8'));if(key&&token)return {key,token}}catch{}
 return null;
}
export function configure(key:string,token:string){
 if(!process.env.SQLITE_PATH)throw Error('Volume requis');
 const temp=file()+'.'+crypto.randomUUID();
 writeFileSync(temp,JSON.stringify({key,token}),{mode:0o600,flag:'wx'});
 renameSync(temp,file());
}
export function setup(db:DatabaseSync){
 db.exec("CREATE TABLE IF NOT EXISTS withyou_products(sku TEXT PRIMARY KEY)");
}
export function carrier(db:DatabaseSync,items:{sku:string}[]){
 setup(db);
 const q=db.prepare('SELECT 1 FROM withyou_products WHERE sku=?');
 const picks=new Set(items.map(i=>q.get(String(i.sku||'').trim())?'withyou':'atlas'));
 if(picks.size>1)throw Error('Transporteurs différents. Séparez les produits en deux commandes.');
 if(!picks.has('withyou'))return 'atlas';
 if(!keys())throw Error('Configurez WithYou avant l’envoi.');
 return 'withyou';
}
export function parcel(p:any,id:string){
 return {villedest:p.cityName.trim(),nomdest:p.fullname.trim(),teldest:p.phone,adressedest:p.address.trim(),prixcolis:Number(p.price).toFixed(2),refcolis:id,observation:[p.stockItems.map((s:any)=>s.name+' × '+s.quantity).join(' + '),p.note,p.phone2,p.openpackage?'Ouverture autorisée':'',p.allowtry?'Essayage autorisé':''].filter(Boolean).join(' | ')};
}
export async function ship(p:any,id:string){
 const auth=keys();
 if(!auth)throw Error();
 const r=await fetch('https://app.withyou.ma/api-rest/savecolis',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({...auth,data:[parcel(p,id)]}),signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error();
 const body:any=await r.json();
 const row=Array.isArray(body.data)?body.data[0]:body.data??body;
 const code=row?.codecolis??row?.tracking??row?.code_colis;
 if(body.success===false||body.error||row?.error||row?.success===false||row?.refcolis&&row.refcolis!==id||!(/^[a-zA-Z0-9_-]{4,80}$/.test(String(code??''))))throw Error();
 return String(code);
}
