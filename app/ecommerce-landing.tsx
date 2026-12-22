'use client';
import {useEffect,useRef,useState,type CSSProperties,type FormEvent} from 'react';
import type {PageConfig} from './ecommerce-model';
import {initPixels,pixelEvent,trackerCookies} from './ecommerce-pixels';
import './ecommerce.css';
type City={id:string;name:string};
export default function EcommerceLanding({config:c,version='',preview=false}:{config:PageConfig;version?:string;preview?:boolean}){
 const ar=c.language==='ar',L=(fr:string,a:string)=>ar?a:fr,first=c.offers[0];
 const [quantity,setQuantity]=useState(first?.quantity??1),offer=c.offers.find(o=>o.quantity===quantity)??first;
 const [cities,setCities]=useState<City[]>([]),[available,setAvailable]=useState(preview?9:0),[catalogError,setCatalogError]=useState(''),[loaded,setLoaded]=useState(preview);
 const [name,setName]=useState(''),[phone,setPhone]=useState(''),[cityId,setCityId]=useState(''),[address,setAddress]=useState(''),[website,setWebsite]=useState(''),[consent,setConsent]=useState(false),[consentSet,setConsentSet]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState<{id:string;price:number}|null>(null);
 const request=useRef(''),checkout=useRef(false),view=useRef(false),fired=useRef(false);
 useEffect(()=>{
  if(preview)return;
  const controller=new AbortController();
  fetch('/api/ecommerce/catalog?shop='+encodeURIComponent(c.shop)+'&slug='+encodeURIComponent(c.slug),{signal:controller.signal,cache:'no-store'}).then(async r=>{const j:any=await r.json();if(!r.ok)throw Error(j.error);setCities(j.cities);setAvailable(j.available);setLoaded(true);}).catch(e=>{if(!controller.signal.aborted)setCatalogError(e.message);});
  return ()=>controller.abort();
 },[preview,c.shop,c.slug]);
 function accept(yes:boolean){
  setConsent(yes);setConsentSet(true);
  if(yes&&!preview){try{initPixels(c);if(!view.current){pixelEvent(c,'ViewContent',offer.quantity,offer.price);view.current=true;}}catch{/* tracking never blocks checkout */}}
 }
 function startCheckout(){
  if(preview||!consent||checkout.current)return;
  checkout.current=true;try{pixelEvent(c,'InitiateCheckout',offer.quantity,offer.price);}catch{}
 }
 function jump(){document.getElementById(preview?'preview-checkout':'cod-checkout')?.scrollIntoView({behavior:'smooth',block:'start'});startCheckout();}
 async function submit(e:FormEvent){
  e.preventDefault();if(preview||busy||success)return;
  setError('');setBusy(true);
  if(!request.current)request.current=crypto.randomUUID();
  try{
   const response=await fetch('/api/ecommerce/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({shop:c.shop,slug:c.slug,version,requestId:request.current,fullname:name,phone,cityId,address,quantity:offer.quantity,expectedPrice:offer.price,website,consent,...(consent?trackerCookies():{})})});
   const j:any=await response.json();
   if(!response.ok){if(response.status<500)request.current='';throw Error(j.error??'Commande indisponible');}
   if(consent&&!fired.current){try{pixelEvent(c,'Purchase',j.quantity,j.price,j.id);fired.current=true;}catch{}}
   setSuccess(j);
  }catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 const checkoutForm=<section id={preview?'preview-checkout':'cod-checkout'} className="ec-checkout">
  {success?<div className="ec-thanks" role="status"><span>✓</span><h2>{L('Merci pour votre commande !','شكراً على طلبك!')}</h2><p>{L('Votre commande a été enregistrée.','تم تسجيل طلبك بنجاح.')}</p><b>{success.price} DH</b><small>FL-{success.id.slice(0,8).toUpperCase()}</small></div>:<>
  <h1>{c.title||L('Votre produit','المنتج')}</h1><p className="ec-payment">{L('Paiement à la livraison','الدفع عند الاستلام')}{c.freeDelivery?' · '+L('Livraison gratuite','التوصيل مجاني'):''}</p>
  <form onSubmit={submit} onFocus={startCheckout}>
   <fieldset><legend>{L('Choisissez votre offre','اختار العرض المناسب')}</legend>{c.offers.map(o=><label key={o.quantity} className={'ec-offer '+(quantity===o.quantity?'chosen':'')}><input type="radio" name={preview?'preview-offer':'offer'} checked={quantity===o.quantity} onChange={()=>setQuantity(o.quantity)} disabled={!preview&&loaded&&o.quantity>available}/><span>{o.label||o.quantity+' '+L(o.quantity===1?'pièce':'pièces','قطعة')}</span><b>{o.price} DH</b></label>)}</fieldset>
   <label>{L('Nom complet','الاسم الكامل')}<input value={name} onChange={e=>setName(e.target.value)} required minLength={2} maxLength={120} autoComplete="name" placeholder={L('Votre nom','الاسم الكامل')}/></label>
   <label>{L('Téléphone','رقم الهاتف')}<input dir="ltr" value={phone} onChange={e=>setPhone(e.target.value.replace(/[^0-9]/g,'').slice(0,10))} required inputMode="tel" pattern="0[67][0-9]{8}" autoComplete="tel-national" placeholder="06XXXXXXXX"/></label>
   <label>{L('Ville','المدينة')}<select required value={cityId} onChange={e=>setCityId(e.target.value)}><option value="">{L('Sélectionnez une ville','اختار المدينة')}</option>{cities.map(city=><option key={city.id} value={city.id}>{city.name}</option>)}</select></label>
   <label>{L('Adresse complète','العنوان الكامل')}<textarea value={address} onChange={e=>setAddress(e.target.value)} required minLength={10} maxLength={300} autoComplete="street-address"/></label>
   <label className="ec-honey" aria-hidden="true">Website<input value={website} onChange={e=>setWebsite(e.target.value)} tabIndex={-1} autoComplete="off"/></label>
   {error&&<p role="alert" className="ec-error">{error}</p>}{catalogError&&<p role="alert" className="ec-error">{catalogError}</p>}
   {!preview&&loaded&&available<offer.quantity&&<p role="status" className="ec-error">{L('Cette offre est momentanément indisponible.','هاد العرض غير متوفر حالياً.')}</p>}
   <button className="ec-cta" disabled={preview||busy||!loaded||available<offer.quantity}>{busy?L('Enregistrement…','كنسجلو الطلب…'):L('Commander maintenant','اطلب الآن')+' · '+(offer?.price??0)+' DH'}</button>
   <small>{L('Vos coordonnées sont utilisées pour traiter et livrer votre commande.','معلوماتك كتستعمل باش نعالجو طلبك ونوصلوه ليك.')}</small>
  </form></>}
 </section>;
 return <div className={'ec-landing '+(preview?'ec-preview':'')} dir={ar?'rtl':'ltr'} style={{'--ec-accent':c.accent} as CSSProperties}>
  <div className="ec-pagebody">
   {c.blocks.map((block,i)=>block.type==='form'?<div key={i}>{checkoutForm}</div>:block.type==='image'&&block.value?<img key={i} src={block.value} alt={block.alt||c.title} loading={i===0?'eager':'lazy'} decoding="async" className="ec-media"/>:block.type==='video'&&block.value?<video key={i} src={block.value} controls playsInline preload="metadata" className="ec-media"/>:block.type==='text'&&block.value?<section key={i} className="ec-copy">{block.value}</section>:block.type==='button'?<button key={i} className="ec-cta ec-jump" onClick={jump}>{block.value||L('Commander maintenant','اطلب الآن')}</button>:null)}
   <footer className="ec-footer"><b>{c.shop}</b>{c.contact&&<p>{c.contact}</p>}<details><summary>{L('Confidentialité','الخصوصية')}</summary><p>{c.privacyText||L('Les données du formulaire permettent de traiter, confirmer et livrer la commande. Avec votre accord, des données techniques et votre numéro haché peuvent être transmis à Meta et TikTok pour la mesure publicitaire. Le refus ne bloque pas la commande.','المعلومات ديال الطلب كتستعمل لتأكيد الطلب وتوصيلو. إلا وافقت على التتبع الإعلاني، ممكن يتشاركو مع Meta وTikTok معلومات تقنية ورقم الهاتف مشفر بطريقة التجزئة لقياس الإعلانات. الرفض ما كيمنعكش تطلب.')}</p></details>{consentSet&&consent&&<button className="ec-link" onClick={()=>{location.reload();}}>{L('Modifier mes préférences publicitaires','تغيير تفضيلات الإعلانات')}</button>}</footer>
  </div>
  {!preview&&!consentSet&&(c.metaPixel||c.tiktokPixel)&&<section className="ec-consent" aria-label={L('Préférences publicitaires','تفضيلات الإعلانات')}><p>{L('Autoriser les cookies et la mesure publicitaire Meta/TikTok ? Vous pouvez commander sans les accepter.','واش كتوافق على تتبع الإعلانات Meta/TikTok؟ تقدر تطلب حتى بلا موافقة.')}</p><div><button onClick={()=>accept(false)}>{L('Refuser','رفض')}</button><button className="ec-cta" onClick={()=>accept(true)}>{L('Accepter','موافقة')}</button></div></section>}
 </div>;
}
