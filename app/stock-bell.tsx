'use client';
import {Bell,X} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {useI18n} from './i18n';
type Item={id:number;name:string;sku:string;carrier:string;observed:number;gain:number};
type Alerts={read:number;count:number;rows:Item[]};
export default function StockBell(){
 const {language,locale}=useI18n();
 const L=(fr:string,en:string,ar:string)=>language==='ar'?ar:language==='en'?en:fr;
 const [data,set]=useState<Alerts>(),[open,toggle]=useState(false),[error,fail]=useState(false);
 const [hidden,hide]=useState(0);
 useEffect(()=>{const timer=setTimeout(()=>hide(data?.rows[0]?.id??0),9000);return ()=>clearTimeout(timer)},[data?.rows[0]?.id]);
 const seq=useRef(0),root=useRef<HTMLDivElement>(null);
 async function refresh(id?:number){
  const n=++seq.current;
  try{
   const r=await fetch('/api/stock-alerts',id?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})}:{cache:'no-store'});
   if(!r.ok)throw Error();
   const next=await r.json() as Alerts;
   if(n===seq.current){set(next);fail(false)}
  }catch{if(n===seq.current)fail(true)}
 }
 useEffect(()=>{
  function sync(){if(!document.hidden)void refresh()}
  function close(e:PointerEvent){if(!root.current?.contains(e.target as Node))toggle(false)}
  function key(e:KeyboardEvent){if(e.key==='Escape')toggle(false)}
  sync();const timer=setInterval(sync,20000);
  document.addEventListener('visibilitychange',sync);window.addEventListener('stock-saved',sync);
  document.addEventListener('pointerdown',close);document.addEventListener('keydown',key);
  return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',sync);window.removeEventListener('stock-saved',sync);document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',key)}
 },[]);
 const title=L('Notifications de stock','Stock notifications','إشعارات المخزون'),latest=data?.rows[0];
 const panel={position:'fixed' as const,top:68,insetInlineEnd:12,zIndex:1000,width:'min(380px,calc(100vw - 24px))',background:'var(--panel,#ffffff)',color:'var(--text,#172235)',border:'1px solid #8796ad66',borderRadius:15,boxShadow:'0 12px 40px #07182733',padding:14,whiteSpace:'normal' as const,textAlign:'start' as const};
 const green='#078552';
 return <div ref={root} style={{position:'relative',flexShrink:0}}>
 <button className="theme-button" title={title} aria-label={title} aria-expanded={open} onClick={()=>{toggle(!open);void refresh()}}><Bell size={19}/>
 {!!data?.count&&<span style={{position:'absolute',right:-5,top:-5,background:green,color:'white',borderRadius:20,fontSize:11,padding:'2px 5px'}}>{data.count}</span>}</button>
 {open?<div style={{...panel,maxHeight:'70vh',overflowY:'auto'}}>
 <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><b>{title}</b><button aria-label="Fermer" onClick={()=>toggle(false)}><X size={16}/></button></div>
 {error&&<p role="alert">Actualisation indisponible</p>}
 {data&&!data.rows.length&&<p>{L('Aucune augmentation enregistrée.','No increases recorded.','ما تسجلات حتى زيادة دابا.')}</p>}
 {!!data?.count&&<button onClick={()=>refresh(latest?.id)} style={{color:green,paddingBlock:10}}>{L('Tout marquer comme lu','Mark all as read','تحديد الكل كمقروء')}</button>}
 {data?.rows.map(r=><div key={r.id} style={{paddingBlock:10,borderTop:'1px solid #8796ad44',overflowWrap:'anywhere'}}>
 <strong style={{color:green}}>{r.id>data.read?'● ':''}+{r.gain}</strong> · <b dir="auto">{r.name}</b><br/>
 <small>{r.carrier} · {r.sku} · {new Date(r.observed).toLocaleString(locale,{timeZone:'Africa/Casablanca'})}</small></div>)}
 </div>:!!data?.count&&latest&&latest.id>hidden&&<div role="status" style={{...panel,borderInlineStart:'4px solid '+green,display:'flex',gap:10,alignItems:'center',justifyContent:'space-between'}}>
 <button style={{textAlign:'start',whiteSpace:'normal',overflowWrap:'anywhere',minWidth:0}} onClick={()=>toggle(true)}><b style={{color:green}}>{L('Stock augmenté','Stock increased','تزاد الستوك')} · {latest.carrier} · +{latest.gain}</b><br/><span dir="auto">{latest.name}</span></button>
 <button aria-label="Masquer" onClick={()=>hide(latest.id)}><X size={17}/></button></div>}
 </div>
}