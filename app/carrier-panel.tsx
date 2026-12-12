'use client';
import {useState,useEffect,type ReactNode} from 'react';
import AtlasReceivable,{WithYouBalance} from './atlas-receivable';
type Mode='invoice'|'stock';
type Row={kind?:Mode;ref:string;name?:string;units:number;issued:string;paid:string;updated:string;count?:number;amount?:string;status?:string;date?:string};
const money=(c:number)=>(c/100).toLocaleString('fr-MA',{minimumFractionDigits:2,maximumFractionDigits:2})+' DH';
const day=(s?:string)=>s?s.slice(0,10):'—';
export default function CarrierPanel({mode,children}:{mode:Mode;children?:ReactNode}){
 const [wy,setWy]=useState(false);
 return <><div style={{display:'flex',gap:8,marginBottom:16,flexWrap:'wrap'}}>{['Atlas','WithYou'].map((name,i)=><button key={name} className={wy===!!i?'primary':'secondary'} style={{padding:'10px 18px',borderRadius:10}} aria-pressed={wy===!!i} onClick={()=>setWy(!!i)}>{mode==='stock'?'Stock':'Factures'} {name}</button>)}</div>
 {mode==='stock'&&<StockGains key={wy?'wy':'at'} wy={wy}/>}
 {!wy&&mode==='stock'?children:<Records key={String(wy)} wy={wy} mode={mode}/>}</>
}
function Records({wy,mode}:{wy:boolean;mode:Mode}){
 const stock=mode==='stock',url=wy?'/api/withyou-records':'/api/atlas-receivable?view=invoices';
 const [rows,setRows]=useState<Row[]>([]),[edit,setEdit]=useState<Row|null>(null),[busy,setBusy]=useState(true),[error,setError]=useState(''),[search,setSearch]=useState(''),[loaded,setLoaded]=useState(false);
 async function load(form?:FormData){
  setBusy(true);setError('');
  try{
   const r=await fetch(url,form?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...Object.fromEntries(form),kind:mode,version:edit?.updated||''})}:{cache:'no-store'});
   const data=await r.json() as {rows:Row[];error?:string};
   if(!r.ok||!Array.isArray(data.rows))throw Error(data.error||'Lecture impossible');
   setRows(data.rows.filter(row=>!wy||row.kind===mode));setEdit(null);setLoaded(true);if(form&&stock)window.dispatchEvent(new Event('stock-saved'));
  }catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 useEffect(()=>{void load()},[]);
 const visible=rows.filter(r=>[r.ref,r.name,r.issued,r.date,r.status].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
 const sum=(paid:boolean)=>visible.reduce((n,r)=>n+(!!r.paid===paid?r.units:0),0);
 return <section style={{background:'white',padding:18,borderRadius:16,minWidth:0}}>
 <div className="module-toolbar"><h2>{stock?'Stock':'Factures'} {wy?'WithYou':'Atlas'}</h2><button disabled={busy} onClick={()=>load()}>Actualiser</button></div>
 {wy&&!stock&&<WithYouBalance/>}{wy?<><p>Registre manuel · <a style={{color:'#1557a9',textDecoration:'underline'}} target="_blank" rel="noreferrer" href={'https://app.withyou.ma/'+(stock?'article':'mesfacturevendeur')}>Ouvrir {stock?'Articles':'Mes factures'} sur WithYou ↗</a></p>
 <p>{stock?'Saisissez la quantité réelle à chaque changement. Aucun mouvement automatique ni transfert depuis Atlas.':'Saisissez chaque facture et sa date de versement après règlement.'}</p>
 <button className="primary" disabled={busy} onClick={()=>setEdit({ref:'',units:0,issued:'',paid:'',updated:''})}>{stock?'+ Ajouter un article':'+ Ajouter une facture'}</button>
 {edit&&<form key={edit.ref} style={{display:'flex',flexWrap:'wrap',alignItems:'end',gap:12,paddingBlock:18}} onSubmit={e=>{e.preventDefault();void load(new FormData(e.currentTarget))}}>
 <label>{stock?'SKU':'Code facture'}<br/><input name="ref" required maxLength={120} defaultValue={edit.ref} readOnly={!!edit.ref}/></label>
 {stock?<label>Produit<br/><input required name="name" defaultValue={edit.name}/></label>:<><label>Création<br/><input type="date" name="issued" required defaultValue={edit.issued}/></label><label>Versement (si payé)<br/><input name="paid" type="date" defaultValue={edit.paid}/></label></>}
 <label>{stock?'Quantité réelle':'Montant (DH)'}<br/><input name="amount" type="number" required min={stock?0:undefined} step={stock?1:0.01} defaultValue={edit.ref?edit.units/(stock?1:100):''}/></label>
 <button className="primary" disabled={busy}>Enregistrer</button><button type="button" onClick={()=>setEdit(null)}>Annuler</button></form>}</>:<AtlasReceivable/>}
 <div style={{display:'flex',flexWrap:'wrap',gap:14,alignItems:'center',marginBlock:18}}><input type="search" placeholder={stock?'SKU ou produit':'Code ou date'} value={search} onChange={e=>setSearch(e.target.value)}/>
 {loaded&&<strong>{visible.length} {stock?'articles':'factures'} {wy&&(stock?' · '+sum(false)+' unités':' · Versé '+money(sum(true))+' · En attente '+money(sum(false)))}</strong>}</div>
 {error&&<p role="alert">{error}</p>}{busy&&<p>Chargement…</p>}
 {!busy&&!error&&!visible.length&&<p>{search?'Aucun résultat':wy?'Aucune saisie WithYou pour le moment.':'Aucune facture Atlas.'}</p>}
 {!!visible.length&&<div className="table-wrap" style={{overflowX:'auto'}}><table><thead><tr>{(stock?['SKU','Produit','Quantité réelle','Mis à jour','Action']:wy?['Code','Création','Montant','Versement','Action']:['Facture','Création','Colis','Montant','Statut','Mis à jour']).map(h=><th key={h}>{h}</th>)}</tr></thead>
 <tbody>{visible.map(r=><tr key={r.ref}><td>{r.ref}</td>{stock?<><td dir="auto">{r.name}</td><td>{r.units}</td><td>{day(r.updated)}</td></>:wy?<><td>{r.issued}</td><td>{money(r.units)}</td><td>{r.paid||'En attente'}</td></>:<><td>{day(r.date)}</td><td>{r.count}</td><td>{r.amount&&Number.isFinite(Number(r.amount))?money(Math.round(Number(r.amount)*100)):'—'}</td><td>{r.status||'—'}</td><td>{day(r.updated)}</td></>}{wy&&<td><button onClick={()=>setEdit(r)}>Modifier</button></td>}</tr>)}</tbody></table></div>}
 </section>
}
type Gain={id:number;name:string;sku:string;before_qty:number;after_qty:number;observed:number};
function StockGains({wy}:{wy:boolean}){
 const [q,search]=useState(''),[limit,show]=useState(5),[failed,fail]=useState(false),[data,set]=useState<{count:number;total:number;rows:Gain[]}|null>(null);
 const carrier=wy?'WithYou':'Atlas';
 useEffect(()=>{
  let active=true,seq=0;
  async function load(){
   const n=++seq;
   try{
    const r=await fetch('/api/stock-gains?'+new URLSearchParams({carrier:carrier.toLowerCase(),q,limit:String(limit)}),{cache:'no-store'});
    if(!r.ok)throw Error();
    const result=await r.json() as {count:number;total:number;rows:Gain[]};
    if(active&&n===seq){set(result);fail(false)}
   }catch{if(active&&n===seq)fail(true)}
  }
  const first=setTimeout(load,200),timer=setInterval(load,30000);
  window.addEventListener('stock-saved',load);
  return ()=>{active=false;clearTimeout(first);clearInterval(timer);window.removeEventListener('stock-saved',load)}
 },[carrier,q,limit]);
 return <section className="settings-card" style={{marginBottom:16,minWidth:0,padding:18}} aria-label={'Entrées de stock '+carrier}>
 <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:12,flexWrap:'wrap'}}>
 <h2 style={{fontSize:18,margin:0}}>Entrées de stock · {carrier}</h2>
 <input type="search" aria-label="Filtrer les entrées" placeholder="Produit ou SKU" maxLength={120} value={q} onChange={e=>{search(e.target.value);show(5);set(null)}}/></div>
 <p>{wy?'Hausses enregistrées à chaque saisie manuelle, première quantité comprise.':'Hausses nettes du stock disponible entre deux relevés, retours inclus.'}</p>
 {failed&&<p role="alert">Actualisation indisponible.</p>}
 {!data&&!failed&&<p>Chargement…</p>}
 {data&&(!data.count?<p>{q?'Aucun résultat.':'Aucune hausse enregistrée depuis le début du suivi.'}</p>:<>
 <strong>{data.count} entrée(s) · +{data.total} unités</strong>
 <div style={{maxHeight:350,overflow:'auto',marginBlock:10}}>
 {data.rows.map(r=><div key={r.id} style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:10,paddingBlock:12,borderTop:'1px solid #8796ad40'}}>
 <div style={{minWidth:0,overflowWrap:'anywhere'}}><b dir="auto">{r.name}</b><br/><small>{r.sku} · {new Date(r.observed).toLocaleString('fr-FR',{timeZone:'Africa/Casablanca'})}</small></div>
 <div style={{textAlign:'right',flexShrink:0}}><strong style={{color:'#119968',fontSize:18}}>+{r.after_qty-r.before_qty}</strong><br/><small dir="ltr">{r.before_qty} → {r.after_qty}</small></div>
 </div>)}</div>
 {data.count>limit&&limit<5000&&<button onClick={()=>show(n=>Math.min(5000,n+50))}>Voir plus</button>}
 {limit>5&&<button onClick={()=>show(5)}>Réduire</button>}</>)}
 </section>
}
