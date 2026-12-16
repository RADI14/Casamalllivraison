'use client';
import {useEffect,useRef,useState} from 'react';
import {RefreshCw,Truck,Package,Wallet,Users,TrendingUp,Plus} from 'lucide-react';
import {useI18n} from './i18n';
import AtlasReceivable from './atlas-receivable';
import DashboardAtlasMetrics from './dashboard-atlas-metrics';
import type {productDeliveryRates} from './product-delivery-rates';
import OrderCommissionPayment from './order-commission-payment';
import {allTimePayableOrders} from './monthly-commission-payment';
import MemberPresence from './team-presence';
import {moroccoDay} from './team-statistics';
import DashboardPeriodPicker from './dashboard-period-picker';
import {rangePreset,shiftDay,shiftMonth} from './date-range-rules';
import './simple-workspace.css';
import './admin-dashboard.css';
const DAILY_AGENT_TARGET = 8;
const DAILY_DELIVERY_TARGET = 4;
export default function AdminDashboard({connected,onSync,onFinance,onPaymentSaved}:{onPaymentSaved:()=>Promise<void>;onFinance:(section?:'profit'|'costs'|'ads'|'transport',entry?:{memberEmail:string;date:string})=>void;connected:boolean;onSync:()=>Promise<void>;onOpenAgent:(email:string)=>void;onTeam:()=>void}){
 const {language,locale,money}=useI18n(),L=(fr:string,en:string,ar:string)=>language==='ar'?ar:language==='en'?en:fr;
 const [preset,setPreset]=useState('custom'),[from,setFrom]=useState(()=>moroccoDay(new Date()).slice(0,7)+'-01'),[to,setTo]=useState(()=>shiftDay(shiftMonth(moroccoDay(new Date()).slice(0,7),1)+'-01',-1)),[data,setData]=useState<any>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[syncing,setSyncing]=useState(false),[refresh,setRefresh]=useState(0),[paying,setPaying]=useState(''),[paymentRows,setPaymentRows]=useState<any[]|null>(null);const sequence=useRef(0);
 useEffect(()=>{const token=++sequence.current,controller=new AbortController();async function load(){if(document.visibilityState==='hidden')return;if(!from||!to||from>to){setData(null);setError(L('Choisissez une période valide.','Choose a valid date range.','اختار فترة صحيحة.'));return}setLoading(true);try{const r=await fetch('/api/simple-dashboard?'+new URLSearchParams({from,to}),{cache:'no-store',signal:controller.signal}),j:any=await r.json();if(!r.ok)throw Error(j.error);if(sequence.current===token){setData(j);setError('')}}catch(e){if(!controller.signal.aborted&&sequence.current===token){setData(null);setError((e as Error).message)}}finally{if(sequence.current===token)setLoading(false)}}void load();const timer=setInterval(load,60000);return()=>{controller.abort();clearInterval(timer)}},[from,to,refresh]);
 async function sync(){setSyncing(true);try{await onSync();setRefresh(v=>v+1)}finally{setSyncing(false)}}
 async function previewPayment(email:string){
  setPaying(email);setError('');
  try{const response=await fetch('/api/orders',{cache:'no-store'}),result:any=await response.json();if(!response.ok)throw Error(result.error);const rows=allTimePayableOrders(result.orders,email);setRefresh(v=>v+1);if(!rows.length)throw Error(L('Aucune commission restante à payer.','No outstanding commission.','ما بقات حتى عمولة مستحقة.'));if(rows.length>500)throw Error(L('Plus de 500 commandes : utilisez le paiement par lots dans Commissions.','More than 500 orders: use batch payments in Commissions.','أكثر من 500 طلب: استعمل الأداء بالدفعات فقسم العمولات.'));setPaymentRows(rows);}catch(e){setError((e as Error).message)}finally{setPaying('')}
 }
 useEffect(()=>{if(!paymentRows)return;const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous}},[paymentRows]);
 const amount=(n:number|null|undefined)=>n==null?'—':money(n/100),count=(n:number|undefined)=>n??'—';
 const rates:ReturnType<typeof productDeliveryRates>=data?.deliveryRates??[];
 const rateFormat=new Intl.NumberFormat(locale,{style:'percent',maximumFractionDigits:1});
 const cards=[
 {title:L('Saisies aujourd’hui','Entered today','المسجلة اليوم'),value:count(data?.todayOrders),note:data?.today,icon:Package},
 {title:L('Saisies hier','Entered yesterday','المسجلة البارح'),value:count(data?.yesterdayOrders),note:data?.yesterday,icon:Package},
 {title:L('Saisies de la période','Entries in period','المسجلة فالفترة'),value:count(data?.periodOrders),note:from+' → '+to,icon:Package},
 {title:L('Chiffre d’affaires','Revenue','رقم المعاملات'),value:amount(data?.revenue),note:L('Ventes livrées pendant la période','Sales delivered during the period','مبيعات الطلبات اللي تسلّمو فالفترة'),icon:TrendingUp},
 {title:L('Profit de la période','Period profit','ربح الفترة'),value:amount(data?.profit),note:L('Charges générales incluses uniquement pour les mois complets','General costs included only for complete months','المصاريف العامة كتخصم غير للشهور الكاملة'),icon:Wallet},
 {title:L('Charges de la période','Period costs','مصاريف الفترة'),value:amount(data?.charges),note:L('Achat + livraison + ads + commissions + autres','Goods + shipping + ads + commissions + other','الشراء + الشحن + الإعلانات + العمولات + باقي المصاريف'),icon:Wallet},
 {title:L('Charges générales du mois','Monthly general costs','المصاريف العامة ديال الشهر'),value:amount(data?.monthlyOverheads),note:data?.tableMonth,icon:Wallet},
 {title:L('Profit net du mois','Monthly net profit','الربح الصافي ديال الشهر'),value:amount(data?.monthlyProfit),note:(data?.tableMonth??'')+' · '+L('Après les charges générales','After general costs','من بعد المصاريف العامة'),icon:TrendingUp},
 {title:L('Commissions restant à payer','Commissions remaining to pay','عمولات البنات اللي باقين يتخلصو'),value:amount(data?.allTimeCommissionDue),note:L('Toutes périodes · hors filtre calendrier','All time · independent of the calendar','جميع الفترات · بلا فلتر التقويم'),icon:Users}
 ];
 function deliveryRing(rate:number|null){
  if(rate==null)return null;
  const label=rate.toFixed(1)+'%';
  return <span className="overview-ring" role="img" aria-label={L('Taux de livraison ','Delivery rate ','نسبة التسليم ')+label}>
   <span className="overview-ring-track" aria-hidden="true" style={{background:`conic-gradient(var(--overview-teal) ${rate}%, var(--line) 0)`}}><span>{label}</span></span>
  </span>;
 }
 const renderCard=({title,value,note,icon:Icon}:typeof cards[number])=><article className="overview-kpi" key={title}>
  <div className="overview-kpi-label"><span>{title}</span><Icon size={17} aria-hidden="true"/></div>
  <strong>{loading&&!data?'…':value}</strong>
  <small>{note}</small>
 </article>;
 return <div className="team-dashboard admin-overview">{paymentRows&&<OrderCommissionPayment rows={paymentRows} onClose={()=>setPaymentRows(null)} onSaved={async()=>{setRefresh(v=>v+1);await onPaymentSaved()}}/>}<div className="dashboard-toolbar simple-dashboard-toolbar"><div><b>{L('Dashboard','Dashboard','لوحة القيادة')}</b></div><DashboardPeriodPicker preset={preset} from={from} to={to} allowAll={false} onPreset={value=>{const range=rangePreset(value,moroccoDay(new Date()));setPreset(value);setFrom(range.from);setTo(range.to);setData(null)}} onDates={(start,end)=>{setPreset('custom');setFrom(start);setTo(end);setData(null)}}/><div className="dashboard-actions simple-dashboard-actions"><button disabled={loading||syncing} onClick={()=>setRefresh(v=>v+1)} aria-label={L('Actualiser','Refresh','تحديث')}><RefreshCw size={16}/></button><button disabled={!connected||syncing} onClick={sync}><Truck size={16}/>{L('Synchroniser Atlas','Sync Atlas','مزامنة Atlas')}</button></div></div>
 {error&&<div role="alert" className="alert danger">{error}</div>}
 <section className="overview-section">
  <h2>{L('Commandes','Orders','الطلبات')}</h2>
  <div className="overview-kpis" aria-busy={loading}>{cards.slice(0,3).map(renderCard)}</div>
 </section>
 <section className="overview-section">
  <h2>{L('Atlas et stock','Atlas and inventory','Atlas والستوك')}</h2>
  <div className="dashboard-atlas-summary"><AtlasReceivable/><DashboardAtlasMetrics carrier="Atlas" data={data?.atlas??null}/></div>
  <details className="overview-product-rates">
   <summary>{L('Delivery % par produit','Delivery rate by product','نسبة التوصيل حسب المنتج')}{data?.tableMonth&&<> · {data.tableMonth}</>}</summary>
   {rates.length?<div className="overview-product-rates-scroll" tabIndex={0}
    role="region" aria-label={L('Delivery % par produit','Delivery rate by product','نسبة التوصيل حسب المنتج')}>
    <table>
     <caption>{L('Livrées ÷ saisies · mois de saisie','Delivered ÷ entered · by entry month','الطلبات المسلّمة ÷ الطلبات المسجّلة · حسب شهر التسجيل')}</caption>
     <thead><tr>
      <th scope="col">{L('Produit','Product','المنتج')}</th>
      <th scope="col">{L('Saisies','Entered','المسجّلة')}</th>
      <th scope="col">{L('Livrées','Delivered','تسلّمو')}</th>
      <th scope="col">{L('Échecs','Failed','ما تسلّموش')}</th>
      <th scope="col">{L('En cours','In progress','فالتوصيل')}</th>
      <th scope="col">Delivery %</th>
     </tr></thead>
     <tbody>{rates.map(row=>{
      return <tr key={row.id}>
       <th scope="row" dir="auto">{row.name||L('Produit inconnu','Unknown product','منتج غير معروف')}</th>
       <td>{row.entered}</td><td>{row.delivered}</td><td>{row.failed}</td><td>{row.pending}</td>
       <td><strong>{row.entered?rateFormat.format(row.delivered/row.entered):'—'}</strong></td>
      </tr>;
     })}</tbody>
    </table>
   </div>:<p>{loading?L('Chargement…','Loading…','جاري التحميل…'):
    L('Aucune saisie ce mois.','No entries this month.','ما كاين حتى طلب مسجّل فهاد الشهر.')}</p>}
  </details>
 </section>
 <section className="overview-section">
  <h2>{L('Finances','Finances','المالية')}</h2>
  <div className="overview-kpis" aria-busy={loading}>{cards.slice(3).map(renderCard)}</div>
 </section>
 {data&&(data.missingCost>0||data.missingTransport>0)&&<div role="status" className="alert danger">{L('Calcul incomplet : ','Incomplete calculation: ','الحساب ناقص: ')}{data.missingCost} {L('coûts d’achat manquants','missing purchase costs','ثمن شراء ناقص')} · {data.missingTransport} {L('frais de livraison manquants','missing shipping costs','مصاريف شحن ناقصة')}. <button onClick={()=>onFinance('costs')}>{L('Compléter les coûts','Complete costs','كمّل المصاريف')}</button></div>}
 {data?.wa&&<WhatsAppGoals data={data}/>}
 <section className="simple-agent-section" aria-label={L('Statistiques par fille','Team statistics','إحصائيات كل بنت')}><h2>{L('Statistiques par fille','Team statistics','إحصائيات كل بنت')}</h2><p className="analytics-method">{L('Jour : ','Day: ','النهار: ')}{data?.tableDay??'—'} · {L('Mois : ','Month: ','الشهر: ')}{data?.tableMonth??'—'}</p><div className="individual-agent-tables">{data?.members?.map((m:any)=>{
 const delivered = m.daily?.find((day:{date:string})=>day.date===data.tableDay)?.delivered ?? 0;
 return <article className="individual-agent-panel" key={m.email}><header><div className="individual-agent-heading"><h3>{m.name}</h3><MemberPresence email={m.email}/></div><div className="agent-month-ads" title={data.tableMonth}><small>{L('Ads du mois','Month ad spend','إعلانات الشهر')}</small><strong>{amount(m.monthAds)}</strong></div><div className="agent-header-actions"><button type="button" className="agent-ads-button" onClick={()=>onFinance('ads',{memberEmail:m.email,date:data.tableDay})} aria-label={L('Saisir Ads spend pour ','Enter ad spend for ','دخل مصروف الإعلانات ديال ')+m.name+' · '+data.tableDay}><Plus size={14}/>{L('Ads spend','Ads spend','مصاريف الإعلانات')}</button>{!m.active&&<span>{L('Inactive','Inactive','غير نشطة')}</span>}</div></header><table className="simple-agent-table individual-agent-table"><caption>{m.name} · {data.tableMonth}</caption><tbody><tr><th scope="row">{L('Saisies du jour','Day entries','سايسيات النهار')}<small>{data.tableDay}</small></th><td>
  <strong dir="ltr">{m.dayOrders} / {DAILY_AGENT_TARGET}</strong>
  <small style={{display:'block',fontSize:12,color:m.dayOrders>=DAILY_AGENT_TARGET?'#047857':'#a34b08'}}>
    {m.dayOrders>=DAILY_AGENT_TARGET
      ? L('Objectif atteint','Target reached','وصلات للهدف')
      : L('Reste à saisir','Remaining','باقي')+' '+(DAILY_AGENT_TARGET-m.dayOrders)}
  </small>
</td></tr>
<tr><th scope="row">{L('Livrées du jour','Daily deliveries','تسليمات النهار')}<small>{data.tableDay}</small></th>
<td>
  <strong dir="ltr">{delivered} / {DAILY_DELIVERY_TARGET}</strong>
  <small style={{display:'block',fontSize:12,color:delivered>=DAILY_DELIVERY_TARGET?'#047857':'#a34b08'}}>
    {delivered>=DAILY_DELIVERY_TARGET
      ? L('Objectif atteint','Target reached','وصلات للهدف')
      : L('Reste à livrer','Left to deliver','باقي للتسليم')+' '+(DAILY_DELIVERY_TARGET-delivered)}
  </small>
</td></tr><tr><th scope="row">{L('Saisies du mois','Month entries','سايسيات الشهر')}</th><td>{m.monthOrders}</td></tr><tr><th scope="row">{L('Livrées du mois','Month deliveries','تسليمات الشهر')}</th><td>{m.monthDelivered}</td></tr><tr><th scope="row">{L('Delivery %','Delivery %','نسبة التسليم')}</th><td>{m.monthDeliveryRate==null?'—':deliveryRing(m.monthDeliveryRate)}</td></tr></tbody><tfoot><tr className="agent-profit-row"><td colSpan={2}><div className="agent-profit-heading"><span><Wallet size={17}/>{L('Profit net du mois','Monthly net profit','الربح الصافي ديال الشهر')}</span><small>{data.tableMonth}</small></div><div className="agent-profit-values"><div><strong className={m.monthProfit==null?'agent-profit-pending':m.monthProfit<0?'agent-profit-negative':'agent-profit-positive'}>{amount(m.monthProfit)}</strong></div><div className="agent-month-commission"><span>{L('Commission à payer','Commission to pay','العمولة الباقية')}</span><div className="agent-commission-pay-row"><strong>{amount(m.allTimeCommissionDue)}</strong><button type="button" className="agent-pay-button" disabled={loading||!!paying||!(m.allTimeCommissionDue>0)} aria-label={L('Payer la commission de ','Pay commission for ','أداء عمولة ')+m.name+' · '+L('Toutes périodes','All time','جميع الفترات')} onClick={()=>previewPayment(m.email)}><Wallet size={14}/>{paying===m.email?L('Chargement…','Loading…','جاري التحميل…'):L('Payer','Pay','خلص')}</button></div><small>{L('Toutes périodes · ','All time · ','جميع الفترات · ')}{m.unpaidCommissionOrders} {L('commandes non soldées','unsettled orders','طلب باقي ما تخلصش')}</small><small>{L('Acquise ce mois : ','Earned this month: ','مجموع عمولات الشهر: ')}{amount(m.monthCommission)}</small></div></div></td></tr></tfoot></table></article>})}</div>{!data&&loading&&<p role="status">{L('Chargement…','Loading…','جاري التحميل…')}</p>}{data&&data.members?.length===0&&<p>{L('Aucun membre dans l’équipe.','No team members.','ما كاين حتى عضو فالفريق.')}</p>}<p className="analytics-method">{L('Le calendrier définit le jour affiché (la fin de période, ou aujourd’hui si la période contient aujourd’hui) et son mois complet. Livrées : date réelle de livraison Atlas. Delivery % : parmi les commandes saisies ce mois, celles actuellement livrées. Profit : après les charges attribuées à chaque fille ; les charges communes restent dans le total général.','The calendar sets the displayed day (range end, or today if included) and its full month. Deliveries use actual Atlas delivery dates. Delivery % is the share of entries from that month currently delivered. Profit deducts each agent’s assigned costs; shared costs remain in the overall total.','التقويم كيحدّد النهار المعروض (آخر نهار فالفترة، أو اليوم إلا كان داخلها) والشهر ديالو كامل. التسليمات حسب تاريخ Atlas الفعلي. النسبة كتحسب الطلبات المسجلة فداك الشهر واللي حالياً مسلّمة. الربح بعد المصاريف المنسوبة لكل بنت؛ المصاريف المشتركة كتبقى فالمجموع العام.')}</p></section>
 <p className="analytics-method">{L('Saisies selon la date de création, heure du Maroc. CA et commissions selon la date réelle de livraison Atlas. Les charges incluent les frais Atlas des colis livrés et les dépenses datées de la période. Le profit déduit les commissions acquises, même déjà payées.','Entries use Morocco creation dates. Revenue and commissions use actual Atlas delivery dates. Costs include Atlas shipping for delivered parcels and expenses dated in the period. Profit deducts earned commissions, including those already paid.','السايسيات حسب نهار التسجيل بتوقيت المغرب. رقم المعاملات والعمولات حسب نهار التسليم الفعلي فـAtlas. المصاريف كتضم مصاريف Atlas ديال الطلبات اللي تسلّمو، والمصاريف المسجلة فيه. الربح كينقص العمولات المستحقة حتى اللي تخلصات.')}</p></div>;
}

function WhatsAppGoals({data}:{data:any}){
 const {language,locale,money}=useI18n();
 const L=(fr:string,en:string,ar:string)=>language==='ar'?ar:language==='en'?en:fr;
 const [limit,setLimit]=useState('24');
 useEffect(()=>{try{setLimit(localStorage.getItem('wa.cpd.limit')||'24')}catch{}},[]);
 const w=data.wa,day=data.tableDay,month=data.tableMonth;
 const end=shiftDay(shiftMonth(month,1)+'-01',-1);
 const left=Math.max(0,Math.min(+end.slice(-2),Math.round((Date.parse(end)-Date.parse(data.today))/86400000)+1));
 const fmt=(n:number)=>n.toLocaleString(locale,{maximumFractionDigits:1});
 const pct=(n:number)=>fmt(n*100)+'%';
 const cpd=w.delivered&&w.adEntries?w.ads/100/w.delivered:null;
 const cap=Number(limit),valid=cap>0&&Number.isFinite(cap);
 function meter(n:number,color:string){
  return <div className="wa-meter" aria-hidden="true"><span style={{width:Math.min(100,Math.max(0,n*100))+'%',background:color}}/></div>
 }
 function volume(title:string,n:number,goal:number,today:number,target:number,color:string){
  const rest=Math.max(0,goal-n);
  return <article className="wa-card">
   <header><b>{title}</b><strong style={{color}}>{pct(n/goal)}</strong></header>
   <div dir="ltr"><strong className="wa-value">{fmt(n)}</strong> / {fmt(goal)}</div>
   {meter(n/goal,color)}
   <small>{rest?L('Reste','Left','باقي')+' '+fmt(rest)+(left?' · '+Math.ceil(rest/left)+L(' / jour requis',' / day needed',' فالنهار'):''):L('Objectif atteint','Goal reached','تحقق الهدف')}</small>
   <footer><span>{day.slice(8)+'/'+day.slice(5,7)}</span><b dir="ltr">{today} / {target}</b><span>{pct(today/target)}</span></footer>
  </article>
 }
 const ratio=cpd!=null&&valid?cpd/cap:null;
 const color=ratio==null?'var(--muted)':ratio<=1?'#16b981':'#ef7958';
 return <section className="wa-panel">
 <header><h2>{L('Objectifs WhatsApp','WhatsApp goals','أهداف واتساب')}</h2><span>{month}</span></header>
 <div className="wa-grid">
 {volume(L('Saisies','Entries','الطلبات المسجلة'),w.entered,2000,w.dayEntered,80,'#ed922f')}
 {volume(L('Livrées','Delivered','الطلبات المسلّمة'),w.delivered,1000,w.dayDelivered,40,'#16b981')}
 <article className="wa-card">
 <header><b>{L('Coût par livraison','Cost per delivery','تكلفة الإشهار لكل تسليم')}</b><strong style={{color}}>{ratio==null?'—':pct(ratio)}</strong></header>
 <div><strong className="wa-value">{cpd==null?'—':money(cpd)}</strong></div>
 {meter(ratio??0,color)}
 <small>{ratio==null?L('Données insuffisantes','Insufficient data','معطيات غير كافية'):L('Du plafond','Of limit','من السقف')+' · '+(ratio>1?L('Dépassement','Over','تجاوز'):L('Marge','Remaining','باقي'))+' '+money(Math.abs(cap-cpd!))}</small>
 <footer><label>{L('Plafond','Limit','السقف')} <input type="number" min="0.01" step="0.01" value={limit} onChange={e=>{const value=e.target.value;setLimit(value);if(Number(value)>0)try{localStorage.setItem('wa.cpd.limit',value)}catch{}}}/> DH</label><span>{w.adEntries?money(w.ads/100):'—'} Ads</span></footer>
 </article></div>
 <small>{L('Mois complet · Livrées à la date Atlas · Ads des agents WhatsApp uniquement, hors dépenses communes et mixtes. Plafond enregistré sur ce navigateur.','Full month · Atlas delivery date · WhatsApp agent ads only, excluding shared and mixed costs. Limit saved in this browser.','الشهر كامل · التسليم بتاريخ أطلس · غير إشهار فريق واتساب بلا المصاريف المشتركة والمختلطة. السقف محفوظ فهاد المتصفح.')}{left?' '+L('Jours calendaires restants, aujourd’hui inclus','Days left including today','الأيام الباقية مع اليوم')+' '+left:''}</small>
 </section>
}
