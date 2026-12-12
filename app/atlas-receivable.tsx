'use client';

import {useEffect, useState} from 'react';
import {Wallet} from 'lucide-react';
import {useI18n} from './i18n';

type Receivable = {
 snapshot: {asOf: string; count: number; grossCents: number; feesCents: number; netCents: number} | null;
 refreshing: boolean;
 unavailable: boolean;
};

export default function AtlasReceivable() {
 const {language, money, locale} = useI18n();
 const L = (fr: string, en: string, ar: string) => language === 'ar' ? ar : language === 'en' ? en : fr;
 const [data, setData] = useState<Receivable | null>(null);
 const [networkError, setNetworkError] = useState(false);

 useEffect(() => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  async function load() {
   let delay = 60_000;
   try {
    if (document.visibilityState === 'hidden') return;
    const response = await fetch('/api/atlas-receivable', {cache: 'no-store', signal: controller.signal});
    if (!response.ok) throw new Error('Atlas receivable unavailable');
    const next: Receivable = await response.json();
    setData(next);
    setNetworkError(false);
    if (next.refreshing) delay = 5_000;
   } catch {
    if (!controller.signal.aborted) setNetworkError(true);
   } finally {
    if (!controller.signal.aborted) timer = setTimeout(load, delay);
   }
  }
  void load();
  return () => { controller.abort(); clearTimeout(timer); };
 }, []);

 const balance = data?.snapshot;
 const unavailable = networkError || data?.unavailable;
 const title = L('Solde à facturer par Atlas', 'Atlas unbilled balance', 'الرصيد اللي باقي يفوترو Atlas');
 return <section className="settings-card atlas-receivable" aria-label={title}>
  <div className="card-top"><h2><Wallet size={20}/> {title}</h2></div>
  <strong className="atlas-receivable-amount">{balance ? money(balance.netCents / 100) : '—'}</strong>
  <p>{L('Colis livrés et non facturés, toutes périodes.', 'Delivered, unbilled parcels across all dates.', 'الكوليات المسلّمة اللي مازال ما تفوتروش، جميع الفترات.')}</p>
  {balance && <>
   <p>{L('Colis : ', 'Parcels: ', 'الكوليات: ')}<b>{balance.count}</b> · COD <b>{money(balance.grossCents / 100)}</b> · {L('Frais : ', 'Fees: ', 'المصاريف: ')}<b>{money(balance.feesCents / 100)}</b></p>
   <small>{L('Dernier calcul : ', 'Last calculated: ', 'آخر حساب: ')}{new Date(balance.asOf).toLocaleString(locale, {timeZone: 'Africa/Casablanca'})}</small>
  </>}
  {unavailable
   ? <p role="status">{L('Actualisation Atlas indisponible. Nouvelle tentative automatique.', 'Atlas refresh unavailable. Retrying automatically.', 'تحديث Atlas ما خدامش دابا. غادي نعاودو تلقائياً.')}</p>
   : (!data || data.refreshing) && <p role="status">{L('Calcul Atlas en cours…', 'Calculating Atlas receivables…', 'الحساب ديال Atlas كيتوجد…')}</p>}
 </section>;
}

type Balance={kind:string;units:number;updated:string;name:string};
export function WithYouBalance(){
 const {money,locale}=useI18n();
 const [row,setRow]=useState<Balance>(),[busy,setBusy]=useState(true),[error,setError]=useState(''),[edit,setEdit]=useState(false);
 async function load(form?:FormData){
  setBusy(true);setError('');
  try{
   const res=await fetch('/api/withyou-records',form?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'balance',ref:'UNBILLED',amount:form.get('amount'),name:form.get('count'),version:row?.updated||''})}:{cache:'no-store'});
   if(!res.ok)throw Error();
   const data=await res.json() as {rows:Balance[]};
   setRow(data.rows.find(x=>x.kind==='balance'));setEdit(false);
  }catch{setError('Solde indisponible ou modifié. Rechargez la page.')}finally{setBusy(false)}
 }
 useEffect(()=>{void load()},[]);
 return <section className="settings-card atlas-receivable" aria-label="Solde à facturer par WithYou">
 <div className="card-top"><h2><Wallet size={20}/> Solde à facturer par WithYou</h2></div>
 <strong className="atlas-receivable-amount">{row?money(row.units/100):'—'}</strong>
 <p>Colis livrés et non facturés · {row?.name??'—'} colis</p>
 <small>Relevé manuel {row&&' · '+new Date(row.updated).toLocaleString(locale,{timeZone:'Africa/Casablanca'})}</small>
 <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:12,marginTop:10}}>
 <a href="https://app.withyou.ma/statistiques" target="_blank" rel="noreferrer" style={{textDecoration:'underline'}}>Vérifier sur WithYou ↗</a>
 <button type="button" disabled={busy} onClick={()=>setEdit(!edit)}>{edit?'Annuler':'Saisir le solde'}</button></div>
 {edit&&<form style={{display:'flex',flexWrap:'wrap',gap:8,marginTop:12,alignItems:'end'}} onSubmit={e=>{e.preventDefault();void load(new FormData(e.currentTarget))}}>
 <label>Colis non facturés<br/><input name="count" type="number" required min="0" step="1" style={{width:130}}/></label>
 <label>Solde net (DH)<br/><input name="amount" type="number" required step="0.01" style={{width:130}}/></label>
 <button className="primary" disabled={busy}>Enregistrer</button></form>}
 {error&&<p role="alert">{error}</p>}</section>
}