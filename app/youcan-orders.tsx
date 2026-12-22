'use client';
import {useEffect,useState} from 'react';
import {useI18n} from './i18n';
import {youcanOrderItems} from './youcan-order-items';
import {websiteStatuses} from './youcan-workflow';
import './youcan-orders.css';
export default function YoucanOrders({catalog,onPrepare,onSent,refreshKey}:{catalog?:any[]|null;onPrepare:(row:any)=>void;onSent:()=>void;refreshKey?:number}){
 const {language,money}=useI18n(),L=(fr:string,ar:string)=>language==='ar'?ar:fr;
 const [trash,setTrash]=useState(false),[data,setData]=useState<any>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[filter,setFilter]=useState('all'),[selected,setSelected]=useState<string[]>([]),[failures,setFailures]=useState<Record<string,string>>({}),[progress,setProgress]=useState('');
 const [query,setQuery]=useState('');
 async function load(){try{const r=await fetch('/api/youcan'+(trash?'?view=trash':''),{cache:'no-store'}),j:any=await r.json();if(!r.ok)throw Error(j.error);setData(j)}catch(e){setError((e as Error).message)}}
 const sending=Boolean(data?.orders?.some((r:any)=>r.dispatch_state==='queued'||r.dispatch_state==='running'));
 useEffect(()=>{void load();const timer=setInterval(()=>{if(document.visibilityState==='visible')void load()},sending?2500:10000);return()=>clearInterval(timer)},[refreshKey,trash,sending]);
 async function request(b:any){const r=await fetch('/api/youcan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}),j:any=await r.json();if(!r.ok)throw Error(j.error??L('Envoi impossible','تعذّر الإرسال'));return j}
 async function action(b:any){setBusy(true);setError('');setNotice('');try{await request(b);if(b.action==='status')setSelected(ids=>ids.filter(id=>id!==b.id));await load()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function prepare(row:any){setBusy(true);setError('');try{const result=await request({action:'details',id:row.id});onPrepare(result.order);await load()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function removeOrRestore(ids:string[]){if(!ids.length||busy)return;setBusy(true);setError('');setNotice('');try{const result=await request({action:trash?'restore':'delete',ids});setSelected([]);setNotice(result.changed+' '+(trash?L('commande(s) restaurée(s).','طلبات ترجعات.'):L('commande(s) déplacée(s) dans la corbeille.','طلبات تمشاو لسلة المحذوفات.')));await load()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 const pending=(data?.orders??[]).filter((r:any)=>!r.tracking);
 const search=query.trim().toLowerCase();
 const matching=pending.filter((row:any)=>{
  if(!search)return true;
  const {prepared,payload}=row;
  const products=prepared?[prepared.product]:payload.lines.map((line:{name:string;variant?:string})=>[line.name,line.variant].filter(Boolean).join(' '));
  return [row.reference,prepared?.fullname||payload.fullname,prepared?.phone||payload.phone,...products]
   .some(value=>String(value??'').toLowerCase().includes(search));
 });
 const visible=matching.filter((row:any)=>filter==='all'||(row.review_status??'new')===filter);
 const products=(catalog??[]).map(p=>({...p,stockId:p.id}));
 function stockIssue(r:any){
  if(trash)return '';if(r.local_order_id&&!r.prepared)return '';
  if(!catalog)return L('Vérification du stock…','كنراجعو الستوك…');
  try{
   const items=r.prepared?(r.prepared.items??[{stockId:r.prepared.atlasStockId,quantity:r.prepared.quantity}]):youcanOrderItems(r.payload.lines,products);
   if(!items.length||items.some((i:any)=>!products.some(p=>p.id===i.stockId)))throw Error();
   if(items.some((i:any)=>{const p=products.find(p=>p.id===i.stockId);return p.frozen||i.quantity>(p.stock??(p.inStock?9:0))}))return L('Stock insuffisant · envoi bloqué','الستوك ناقص · الإرسال موقوف');
  }catch{return L('Produit à associer · envoi bloqué','خاص ربط المنتوج · الإرسال موقوف')}
  return '';
 }
 const eligible=(r:any)=>!trash&&!stockIssue(r)&&r.review_status==='confirmed'&&r.hydrated&&!r.payload.blocked&&r.payload.currency==='MAD'&&r.order_status!=='sending';
 const deletable=(r:any)=>!!data?.isAdmin&&!r.local_order_id&&r.review_status!=='confirmed';
 const selectable=(r:any)=>trash?deletable(r):eligible(r)||deletable(r);
 const available=visible.filter(selectable).map((r:any)=>r.id),selectedIds=selected.filter(id=>visible.some((r:any)=>r.id===id&&selectable(r))),sendIds=selectedIds.filter(id=>pending.some((r:any)=>r.id===id&&eligible(r))),deleteIds=selectedIds.filter(id=>pending.some((r:any)=>r.id===id&&deletable(r))),allSelected=available.length>0&&available.every((id:string)=>selectedIds.includes(id));
 async function sendSelected(){const ids=[...sendIds];if(!ids.length||busy)return;setBusy(true);setError('');setNotice('');const errors:Record<string,string>={};let sent=0,queued=0;
  try{for(let i=0;i<ids.length;i++){setProgress((i+1)+' / '+ids.length);try{const result=await request({action:'send',id:ids[i]});if(result.queued){queued++;continue}if(!result.tracking)throw Error(result.error??L('Envoi Atlas à réessayer','عاود محاولة الإرسال'));sent++}catch(e){errors[ids[i]]=(e as Error).message}}setFailures(errors);setSelected(Object.keys(errors));setNotice(queued+' '+L('commande(s) en file d’envoi Atlas','طلبات تسجلو للإرسال لـAtlas')+(sent?' · '+sent+' '+L('envoyée(s)','تصيفطو'):'')+(Object.keys(errors).length?' · '+Object.keys(errors).length+' '+L('à vérifier','خاصهم مراجعة'):''));await load();onSent()}finally{setProgress('');setBusy(false)}
 }
 const label=(r:any)=>websiteStatuses.find(([key])=>key===r.review_status)?.[language==='ar'?2:1]??'New';
 return <section className="orders-card website-workflow"><div className="card-top"><h2>{trash?L('Corbeille Website','سلة محذوفات الموقع'):L('Commandes Website','طلبات الموقع')} <span>{visible.length}</span></h2>{data?.isAdmin&&<button disabled={busy} onClick={()=>{setSelected([]);setFilter('all');setQuery('');setTrash(v=>!v);setData(null);setNotice('');setError('')}}>{trash?L('Retour aux commandes','رجوع للطلبات'):L('Corbeille','المحذوفات')}</button>}<button disabled={busy} onClick={load}>{L('Actualiser','تحديث')}</button></div>
 {data?.isAdmin&&!trash&&<label className="website-auto-dispatch">
  <input type="checkbox" checked={!!data.autoDispatch} disabled={busy} onChange={e=>void action({action:'auto_dispatch',enabled:e.target.checked})}/>
  {L('Confirmer et envoyer automatiquement les nouvelles commandes complètes','أكد وصيفط أوتوماتيكياً الطلبات الجديدة اللي معلوماتها كاملة')}
 </label>}
 <div className="tracking-filters website-toolbar">
 <input className="website-search" type="search" dir="auto" value={query} disabled={busy}
  aria-label={L('Rechercher une commande Website','قلب على طلب من الموقع')}
  placeholder={L('Produit, client, téléphone ou référence','المنتج، الزبون، الهاتف أو المرجع')}
  onChange={e=>{setQuery(e.target.value);setSelected([])}}/>
 <select className="website-status-filter" data-status={filter} aria-label={L('Filtrer par statut','فلتر الحالة')} value={filter} disabled={busy} onChange={e=>{setFilter(e.target.value);setSelected([])}}><option value="all">{L('Tous les statuts','جميع الحالات')}</option>{websiteStatuses.map(([key,fr,ar])=><option key={key} value={key}>{language==='ar'?ar:fr} · {matching.filter((r:any)=>(r.review_status??'new')===key).length}</option>)}</select>{!trash&&<button className="primary website-send" disabled={busy||!sendIds.length} onClick={sendSelected}>{busy&&progress?progress:L('Envoyer à Atlas','إرسال لـAtlas')} · {sendIds.length}</button>}{data?.isAdmin&&<button className="website-delete" data-restore={trash} disabled={busy||!deleteIds.length} onClick={()=>removeOrRestore(deleteIds)}>{trash?L('Restaurer la sélection','رجّع الطلبات المحددة'):L('Supprimer la sélection','حيد الطلبات المحددة')} · {deleteIds.length}</button>}</div>
 {!trash&&<p style={{padding:'0 20px'}}> {L('Choisissez Confirmer, sélectionnez les commandes, puis cliquez sur Envoyer à Atlas. Le bouton Informations permet de corriger les produits, quantités et coordonnées.','اختار مؤكد، علّم على الطلبات، ومن بعد صيفطهم لـAtlas. زر المعلومات باش تراجع المنتجات والكمية ومعلومات الزبون.')}</p>}
 {data?.storeepConfigured&&<div className="alert" role="status">Storeep · Kitchenstore — {L('réception configurée','الاستقبال مهيّأ')}</div>}
 {data&&!data.connected&&<div className="alert danger" role="status">{L('Connexion YouCan en attente.','ربط YouCan مازال ما تفعّلش.')}</div>}
 {!trash&&data?.isAdmin&&data.connected&&<details style={{padding:'0 20px 16px'}}><summary>{L('Connexion YouCan','ربط YouCan')}</summary><div className="row-actions"><button disabled={busy} onClick={()=>action({action:'subscribe'})}>{L('Réactiver la réception','تفعيل الاستقبال')}</button><button disabled={busy} onClick={()=>action({action:'refresh'})}>{L('Compléter les imports en attente','كمّل الطلبات اللي باقي كيتحمّلو')}</button></div></details>}
 {notice&&<p role="status" className="website-notice">{notice}</p>}{error&&<div className="alert danger" role="alert">{error}</div>}
 <div className="table-wrap"><table><thead><tr><th><input type="checkbox" aria-label={L('Sélectionner les commandes affichées','اختار الطلبات الظاهرة')} checked={allSelected} disabled={busy||!available.length} onChange={e=>setSelected(ids=>e.target.checked?[...new Set([...ids,...available])]:ids.filter(id=>!available.includes(id)))}/></th>{[L('Source','المصدر'),L('Client','الزبون'),L('Produits','المنتجات'),'COD',L('Statut','الحالة'),''].map((x,i)=><th key={i}>{x}</th>)}</tr></thead><tbody>{visible.map((r:any)=><tr key={r.id} data-status={r.review_status??'new'} data-selected={selectedIds.includes(r.id)}><td><input type="checkbox" aria-label={L('Sélectionner','اختار')+' '+r.reference} checked={selectedIds.includes(r.id)} disabled={busy||!selectable(r)} onChange={e=>setSelected(ids=>e.target.checked?[...new Set([...ids,r.id])]:ids.filter(id=>id!==r.id))}/></td><td><b>{r.reference}</b><small>{r.source==='Storeep'?'Storeep · Kitchenstore':'YouCan'}</small><small>{new Date(r.received_at).toLocaleDateString()}</small></td><td><b dir="auto">{r.prepared?.fullname||r.payload.fullname||'—'}</b><small>{r.prepared?.phone||r.payload.phone||'—'}</small><small>{r.prepared?.cityName||r.payload.cityName}</small><small dir="auto" style={{whiteSpace:'normal',maxWidth:260,overflowWrap:'anywhere'}}>{r.prepared?.address||r.payload.address}</small></td><td>{r.prepared?<div dir="auto">{r.prepared.product} × {r.prepared.quantity}</div>:r.payload.lines.map((p:any,i:number)=><div key={i} dir="auto">{p.name}{p.variant?' · '+p.variant:''} × {p.quantity}</div>)}{stockIssue(r)&&<small style={{color:"#dc7814",whiteSpace:"normal"}}>{stockIssue(r)}</small>}</td><td>{money(r.prepared?.price??r.payload.price)}</td><td><select className="website-status" data-status={r.review_status??'new'} aria-label={L('Statut','الحالة')+' '+r.reference} disabled={busy||trash||!!r.local_order_id||r.order_status==='sending'} value={r.review_status??'new'} onChange={e=>action({action:'status',id:r.id,sourceUpdatedAt:r.source_updated_at,status:e.target.value})}>{websiteStatuses.map(([key,fr,ar])=><option key={key} value={key}>{language==='ar'?ar:fr}</option>)}</select><small>{!r.hydrated?L('Import à compléter','التحميل مازال ناقص'):r.order_status==='sending'?L('Envoi en cours','الإرسال جاري'):label(r)}</small>{r.payload.blocked&&<small>{L('Commande fermée sur le site','الطلب تسد فالموقع')}</small>}{(failures[r.id]||r.dispatch_error)&&<small role="alert" style={{color:'#fb7185',maxWidth:260,whiteSpace:'normal'}}>{failures[r.id]||r.dispatch_error}</small>}</td><td><button className="website-information" disabled={busy||trash||!!r.local_order_id||r.order_status==='sending'||!r.hydrated||r.payload.currency!=='MAD'||r.payload.blocked} onClick={()=>prepare(r)}>{L('Informations','المعلومات')}</button>{!trash&&data?.isAdmin&&r.source!=='Storeep'&&!r.local_order_id&&!r.prepared&&<button disabled={busy} onClick={()=>action({action:'refresh',id:r.id})}>{L('Relire YouCan','تحديث من YouCan')}</button>}{deletable(r)&&<button className="website-delete" data-restore={trash} disabled={busy} onClick={()=>removeOrRestore([r.id])}>{trash?L('Restaurer','رجّع الطلب'):L('Supprimer','حيد الطلب')}</button>}</td></tr>)}</tbody></table>{data&&!visible.length&&<div className="empty">{L('Aucune commande ne correspond aux filtres.','ما كاين حتى طلب كيطابق الفلاتر.')}</div>}</div></section>
}
