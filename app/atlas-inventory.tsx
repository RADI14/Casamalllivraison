'use client';
import ProductPhoto from './product-photo';
import {useEffect,useRef,useState} from 'react';
import {Package,RefreshCw,Search,LayoutGrid,List} from 'lucide-react';
import {startStockRefresh} from './stock-refresh';
import {useI18n} from './i18n';
import type {AtlasStock} from './atlas-stock';
import {atlasInventoryTotals,filterAtlasInventory,stockStatus} from './atlas-inventory-rules';
export default function AtlasInventory(){
 const [view,setView]=useState<'grid'|'list'>('grid');
 const {t,locale}=useI18n();const [stocks,setStocks]=useState<AtlasStock[]>([]),[query,setQuery]=useState(''),[filter,setFilter]=useState('all'),[loading,setLoading]=useState(true),[error,setError]=useState(''),[checkedAt,setCheckedAt]=useState('');const fetching=useRef(false);
 async function load(){if(fetching.current)return;fetching.current=true;setLoading(true);setError('');try{const r=await fetch('/api/atlas?stocksOnly=1',{cache:'no-store'});const j:any=await r.json();if(!r.ok)throw Error(j.error??'Unable to load Atlas inventory.');if(!j.configured)throw Error('Connect Atlas to load your stock.');if(!j.stockReady||!Array.isArray(j.stocks))throw Error(j.stockError??'Unable to load Atlas inventory.');setStocks(j.stocks);setCheckedAt(j.stockAsOf??new Date().toISOString())}catch(e){setError((e as Error).message)}finally{setLoading(false);fetching.current=false}}
 useEffect(()=>startStockRefresh(load),[]);
 const [cfg,setCfg]=useState<{ready:boolean;skus:string[]}|null>(null),[saving,setSaving]=useState(false),[notice,setNotice]=useState('');
 async function update(body?:object){
  setSaving(true);setNotice('');
  try{
   const r=await fetch('/api/carriers',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
   if(!r.ok)throw Error();
   setCfg(await r.json());if(body)setNotice('Enregistré');
  }catch{setNotice('Impossible de charger ou enregistrer les transporteurs.')}
  finally{setSaving(false)}
 }
 useEffect(()=>{void update()},[]);
 function picker(s:AtlasStock){
  const sku=String(s.sku||'').trim();
  const atlas={background:'#ffda36',color:'#241e08',borderColor:'#dcaf00'},withyou={background:'#ce2029',color:'#fff',borderColor:'#ad1520'};
  const theme=!cfg?{background:'#fff',color:'#173550',borderColor:'#ccd5df'}:cfg.skus.includes(sku)?withyou:atlas;
  return <label style={{display:'grid',gap:4,marginBlock:10}}>Société de livraison<select style={{padding:8,borderRadius:8,border:'1px solid',fontWeight:700,...theme}} disabled={!cfg||saving||!sku} value={!cfg?'':cfg.skus.includes(sku)?'withyou':'atlas'} onChange={e=>update({sku,carrier:e.target.value})}>
  {!cfg&&<option value="">—</option>}<option style={atlas} value="atlas">Atlas</option><option style={withyou} value="withyou" disabled={!cfg?.ready}>WithYou</option></select></label>
 }
 const totals=atlasInventoryTotals(stocks),visible=filterAtlasInventory(stocks,query,filter),number=(n:number)=>n.toLocaleString(locale);
 return <><div style={{background:'white',borderRadius:14,padding:16,marginBottom:16}}>
 <strong>Transporteur par SKU · nouvelles commandes</strong>
 <p>Quantités fournies par Atlas. Changer de transporteur ne transfère pas le stock. Les commandes restent soumises au contrôle du stock Atlas.</p>
 {cfg&&<details open={!cfg.ready}><summary>WithYou · {cfg.ready?'Accès enregistrés':'Configurer les accès API'}</summary>
 <form autoComplete="off" style={{display:'flex',gap:10,flexWrap:'wrap',paddingTop:10}} onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const data=new FormData(form);void update({action:'connect',key:data.get('key'),token:data.get('token')});form.reset()}}>
 <input type="password" name="key" placeholder="KEY WithYou" required/><input type="password" name="token" placeholder="TOKEN WithYou" required/><button type="submit" disabled={saving}>Enregistrer les accès</button></form></details>}
 <span role="status">{notice}</span></div><div className="module-toolbar"><div><h2>{t('Atlas stock')}</h2><p>{t('All products returned by Atlas, including out-of-stock and frozen items. Read-only: no changes to your Atlas stock.')}</p></div><button className="primary" disabled={loading} onClick={load}><RefreshCw size={16}/>{loading?t('Actualisation…'):t('Refresh')}</button></div>
 {error&&<div className="alert danger" role="alert">{t(error)}{checkedAt&&<p>{t('Showing the last successful stock snapshot.')}</p>}</div>}
 <div className="stats stock-metrics">{[[t('Atlas products'),totals.products],[t('Available units'),totals.units],[t('Out of stock'),totals.empty],[t('Frozen stock'),totals.frozen]].map(([label,value])=><div className="stat" key={label}><div className="stat-top"><span>{label}</span><Package size={18}/></div><strong>{checkedAt?number(Number(value)):'—'}</strong></div>)}</div>
 <section className="orders-card"><div className="card-top"><h2>{t('Full Atlas catalogue')} <span>{number(totals.products)}</span></h2><small>{checkedAt?t('Last refresh')+': '+new Date(checkedAt).toLocaleString(locale):t('Not loaded yet')}</small></div><div className="filters"><label>{t('Stock status')} <select aria-label={t('Stock status')} value={filter} onChange={e=>setFilter(e.target.value)}>{[['all',t('Toutes')],['available',t('In stock')],['empty',t('Out of stock')],['frozen',t('Frozen stock')]].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label className="search"><Search size={17}/><input aria-label={t('Search Atlas stock')} placeholder={t('Product, SKU…')} value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="stock-view-switch" role="group" aria-label={t('Atlas stock')}><button className={view==='grid'?'selected':''} aria-label={t('Grid view')} aria-pressed={view==='grid'} onClick={()=>setView('grid')}><LayoutGrid size={16}/></button><button className={view==='list'?'selected':''} aria-label={t('List view')} aria-pressed={view==='list'} onClick={()=>setView('list')}><List size={16}/></button></div></div>
 {view==='grid'?<div className="atlas-stock-grid">{visible.map(s=><article className="atlas-stock-card" key={s.stockId}><div className="atlas-stock-art"><ProductPhoto sku={s.sku} name={s.name}/></div><h3 dir="auto">{s.name}</h3><p dir="auto">SKU: <b>{s.sku||'—'}</b></p>{picker(s)}<span className={'status '+(s.frozen?'error':s.available>0?'delivered':'cancelled')}>{s.frozen?t('Frozen stock'):s.available>0?t('In stock'):t('Out of stock')}</span><div className="atlas-stock-card-bottom"><div><small>{t('Available stock')}</small><strong>{number(s.available)}</strong></div><small>{t('Atlas stock ID')}<br/>{s.stockId}</small></div></article>)}</div>:
 <div className="table-wrap"><table><thead><tr><th>{t('Product')}</th><th>{t('SKU')}</th><th>{t('Available stock')}</th><th>{t('Stock status')}</th><th>{t('Atlas stock ID')}</th><th>Transporteur</th></tr></thead><tbody>{visible.map(s=><tr key={s.stockId}><td><ProductPhoto sku={s.sku} name={s.name}/><b dir="auto">{s.name}</b></td><td dir="auto">{s.sku||'—'}</td><td><span className={'stock-pill '+(s.available<5?'low':'')}>{number(s.available)}</span></td><td><span className={'status '+(stockStatus(s)==='available'?'sent':'draft')}>{s.frozen?t('Frozen stock'):s.available>0?t('In stock'):t('Out of stock')}</span></td><td><small dir="auto">{s.stockId}</small></td><td>{picker(s)}</td></tr>)}</tbody></table></div>}
 {!visible.length&&<div className="empty"><Package size={32}/><h3>{loading?t('Chargement…'):error&&!checkedAt?t('Unable to load Atlas inventory.'):query||filter!=='all'?t('No matching products.'):t('Atlas returned no stock products.')}</h3></div>}
 <div className="table-footer"><span>{number(visible.length)} / {number(stocks.length)} {t('Atlas products')}</span><span>{t('Refreshes every 30 seconds while this page is open.')}</span></div></section></>;
}
