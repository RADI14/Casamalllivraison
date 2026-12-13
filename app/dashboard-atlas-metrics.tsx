'use client';

import {useState} from 'react';
import {useI18n} from './i18n';

type Value = {cents:number;missing:number};
type Metrics = {
 dailyDeliveries:{date:string;count:number;entered:number}[];
 undated:number;
 unknown?:number;
 parcels?:{id:string;ref:string;created:string;state:string;date:string}[];
 inventory:{stock:Value|null;stockAsOf?:number;transit:Value};
};

export default function DashboardAtlasMetrics({data,carrier,onSaved}:{data:Metrics|null;carrier:string;onSaved?:()=>void}){
 const {language,money,locale}=useI18n();
 const L=(fr:string,en:string,ar:string)=>language==='ar'?ar:language==='en'?en:fr;
 const deliveredLabel=L('Livrées','Delivered','تسلّمو');
 const enteredLabel=L('Saisies','Entered','تسجلو');
 const [metric,setMetric]=useState<'count'|'entered'>('entered');
 const wy=carrier==='WithYou';
 const [id,select]=useState(''),[busy,setBusy]=useState(false),[note,setNote]=useState('');
 const parcel=data?.parcels?.find(x=>x.id===id)??data?.parcels?.[0];
 const label=metric==='count'?deliveredLabel:enteredLabel;
 const color=metric==='count'?'var(--overview-delivered)':'var(--overview-entered)';
 const days=data?.dailyDeliveries.slice(0,10);
 const average=days?.length===10?days.reduce((sum,row)=>sum+row[metric],0)/10:null;
 const atlasEnteredGoal=200, atlasDeliveryGoal=120;
 const dailyGoal=wy ? (metric==='entered'?100:60) : (metric==='entered'?atlasEnteredGoal:atlasDeliveryGoal);
 const stock=data?.inventory.stock,transit=data?.inventory.transit;
 const value=(row:Value|null|undefined)=>row?money(row.cents/100)+(row.missing?' *':''):'—';
 const total=stock&&transit&&!data?.unknown?{cents:stock.cents+transit.cents,missing:stock.missing+transit.missing}:null;
 const stockShare=total&&total.cents>0&&!total.missing?stock!.cents/total.cents*100:null;
 const shareLabel=stockShare===null?'':L('Stock ','Stock ','الستوك ')+Math.round(stockShare)+'% · '+L('Transit ','Transit ','الترانزيت ')+(100-Math.round(stockShare))+'%';
 return <div className="settings-card dashboard-atlas-metrics" role="region" aria-label={carrier}>
  <section>
   <h2><span style={{color:wy?"#24be95":"#619ef9"}}>{carrier}</span> · {L('Commandes · 10 derniers jours','Orders · Last 10 days','الطلبات · آخر 10 أيام')}</h2>
   <div className="overview-week-legend" style={{flexWrap:"wrap",alignItems:"center"}} role="group" aria-label={L('Afficher','Show','عرض')}>
    <button type="button" className="overview-entered-key" aria-pressed={metric==='entered'} onClick={()=>setMetric('entered')}>{enteredLabel}</button>
    <button type="button" className="overview-delivered-key" aria-pressed={metric==='count'} onClick={()=>setMetric('count')}>{deliveredLabel}</button>
    <span aria-live="polite" style={{marginInlineStart:"auto",whiteSpace:"nowrap",fontSize:13,fontWeight:600}}>
     {L('Moy. / jour','Avg. / day','المعدل اليومي')}{' '}
     <strong style={{color,fontSize:16,fontVariantNumeric:'tabular-nums'}}>{average===null?'—':average.toLocaleString(locale,{maximumFractionDigits:1})}</strong>
    </span>
   </div>
   <ul className="overview-week">
    {data?.dailyDeliveries.map(row=><li key={row.date}>
      <time dateTime={row.date}>{row.date.slice(8)}/{row.date.slice(5,7)}</time>
      <span className="overview-ring-track" style={{background:`conic-gradient(${color} ${Math.min(row[metric]/dailyGoal*100,100)}%, var(--line) 0)`}}>
       <span aria-label={label+' '+row[metric]+' / '+dailyGoal}>{row[metric]}<small className="overview-ring-goal">/ {dailyGoal}</small></span>
      </span>
    </li>)}
   </ul>
   {!data&&<p>—</p>}
   {metric==='count'&&!!data?.undated&&<small>{data.undated} {L('livraisons sans date Atlas','deliveries without an Atlas date','تسليمات بلا تاريخ Atlas')}</small>}
  </section>
  <section>
   <h2>{L('Valeur au coût d’achat','Value at purchase cost','القيمة بثمن الشراء')}</h2>
   {stockShare!==null&&<div className="overview-inventory-share">
    <span className="overview-ring-track" aria-hidden="true" style={{background:`conic-gradient(var(--overview-violet) ${stockShare}%, var(--overview-amber) 0)`}}><span/></span>
    <small>{shareLabel}</small>
   </div>}
   <dl>
    <div><dt>{L('Stock '+carrier+' disponible','Available '+carrier+' stock','الستوك المتوفر فـ '+carrier)}</dt><dd>{value(stock)}</dd></div>
    <div><dt>{L('Colis en transit','Parcels in transit','الكوليات فطريق التوصيل')}</dt><dd>{data?.unknown&&!transit?.cents&&!transit?.missing?'—':value(transit)+(data?.unknown?' *':'')}</dd></div>
    <div><dt>{L('Total stock + transit','Total stock + transit','مجموع الستوك والترانزيت')}</dt><dd>{value(total)}</dd></div>
   </dl>
   {!!(stock?.missing||transit?.missing)&&<small>* {L('Valeur partielle. Coûts manquants','Partial value. Missing costs','قيمة جزئية. أثمان الشراء ناقصة')} ({stock?.missing??0} stock · {transit?.missing??0} transit)</small>}
   {data?.inventory.stockAsOf&&<small>{carrier} · {new Date(data.inventory.stockAsOf).toLocaleString(locale,{timeZone:'Africa/Casablanca'})}</small>}
   {wy&&data&&<>
    <small>{data.inventory.stock?'Stock saisi manuellement':'Stock non renseigné'} · Statuts manuels</small>
    {!!data.unknown&&<small>* {data.unknown} colis à vérifier. Livraisons et transit incomplets.</small>}
    {parcel&&<details style={{marginTop:10}}>
     <summary style={{cursor:'pointer'}}>Renseigner le suivi WithYou</summary>
     <select style={{maxWidth:'100%',marginBlock:8}} aria-label="Colis WithYou" value={parcel.id} onChange={e=>{select(e.target.value);setNote('')}}>{data.parcels?.map(x=><option key={x.id} value={x.id}>{x.state?'':'• '}{x.ref} · {x.created}</option>)}</select>
     <form key={parcel.id+parcel.state+parcel.date} style={{display:'grid',gap:6}} onSubmit={async e=>{
      e.preventDefault();const fields=new FormData(e.currentTarget);setBusy(true);setNote('');
      try{const r=await fetch('/api/simple-dashboard',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:parcel.id,state:fields.get('state'),date:fields.get('date')})});
       if(!r.ok)throw Error();setNote('Suivi enregistré pour le tableau de bord.');onSaved?.()
      }catch{setNote('Vérifiez le statut et la date de livraison.')}finally{setBusy(false)}
     }}>
      <select name="state" aria-label="Statut WithYou" defaultValue={parcel.state}><option value="">À vérifier</option><option value="transit">En transit</option><option value="delivered">Livré</option><option value="closed">Annulé / retourné / hors transit</option></select>
      <label>Date de livraison <input type="date" min={parcel.created} max={data.dailyDeliveries[0]?.date} name="date" defaultValue={parcel.date}/></label>
      <button disabled={busy} className="primary">Enregistrer</button><small role="status">{note}</small>
     </form>
    </details>}
   </>}
  </section>
 </div>;
}
