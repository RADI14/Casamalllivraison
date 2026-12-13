'use client';
import {useState,useEffect} from 'react';
import AtlasReceivable from './atlas-receivable';
type Row={ref:string;count?:number;amount?:string;status?:string;date?:string;updated:string};
const day=(s?:string)=>s?s.slice(0,10):'—';
export function AtlasInvoices(){
 const [rows,set]=useState<Row[]>([]),[search,query]=useState(''),[busy,start]=useState(true),[error,fail]=useState(false);
 async function load(){
  start(true);fail(false);
  try{const r=await fetch('/api/atlas-receivable?view=invoices',{cache:'no-store'});const j=await r.json();if(!r.ok||!Array.isArray(j.rows))throw Error();set(j.rows)}catch{fail(true)}finally{start(false)}
 }
 useEffect(()=>{void load()},[]);
 const visible=rows.filter(r=>[r.ref,r.date,r.status].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
 return <><AtlasReceivable/><section className="settings-card">
 <div className="module-toolbar"><h2>Factures Atlas</h2><button disabled={busy} onClick={()=>load()}>Actualiser</button></div>
 <input aria-label="Rechercher une facture" placeholder="Référence, date ou statut" value={search} onChange={e=>query(e.target.value)}/>
 {busy?<p>Chargement…</p>:error?<p>Lecture impossible</p>:!visible.length?<p>Aucun résultat</p>:<div className="table-wrap" style={{overflowX:'auto'}}><table><thead><tr>{['Facture','Création','Colis','Montant','Statut','Mise à jour'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{visible.map(r=><tr key={r.ref}><td>{r.ref}</td><td>{day(r.date)}</td><td>{r.count}</td><td>{r.amount&&Number.isFinite(Number(r.amount))?Number(r.amount).toFixed(2)+' DH':'—'}</td><td>{r.status||'—'}</td><td>{day(r.updated)}</td></tr>)}</tbody></table></div>}
 </section></>
}
type Gain={id:number;name:string;sku:string;before_qty:number;after_qty:number;observed:number};
export function StockGains(){
 const [q,search]=useState(''),[limit,show]=useState(5),[failed,fail]=useState(false),[data,set]=useState<{count:number;total:number;rows:Gain[]}|null>(null);
 const carrier='Atlas';
 useEffect(()=>{
  let active=true,seq=0;
  async function load(){
   const n=++seq;
   try{
    const r=await fetch('/api/stock-gains?'+new URLSearchParams({q,limit:String(limit)}),{cache:'no-store'});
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
 <p>{'Hausses nettes du stock disponible entre deux relevés, retours inclus.'}</p>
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
