'use client';
import type {PageConfig} from './ecommerce-model';
type PixelWindow=Window&{fbq?:any;_fbq?:any;ttq?:any;TiktokAnalyticsObject?:string};
export function initPixels(c:PageConfig){
 const w=window as PixelWindow;
 if(c.metaPixel&&!w.fbq){
  const n:any=function(...args:any[]){n.callMethod?n.callMethod.apply(n,args):n.queue.push(args);};
  n.queue=[];n.loaded=true;n.version='2.0';n.push=n;w.fbq=n;w._fbq=n;
  const script=document.createElement('script');script.async=true;script.src='https://connect.facebook.net/en_US/fbevents.js';document.head.appendChild(script);
  n('init',c.metaPixel);n('track','PageView');
 }
 if(c.tiktokPixel&&!w.ttq){
  const q:any=[];w.TiktokAnalyticsObject='ttq';w.ttq=q;
  q.methods=['page','track','identify','instances','debug','on','off','once','ready','alias','group','enableCookie','disableCookie','holdConsent','revokeConsent','grantConsent'];
  q.setAndDefer=(target:any,name:string)=>{target[name]=(...args:any[])=>target.push([name,...args]);};
  q.methods.forEach((name:string)=>q.setAndDefer(q,name));q.instance=(id:string)=>{const i=q._i[id]??[];q.methods.forEach((m:string)=>q.setAndDefer(i,m));return i;};
  q.load=(id:string)=>{const src='https://analytics.tiktok.com/i18n/pixel/events.js';q._i=q._i||{};q._i[id]=[];q._i[id]._u=src;q._t=q._t||{};q._t[id]=+new Date();q._o=q._o||{};q._o[id]={};const script=document.createElement('script');script.type='text/javascript';script.async=true;script.src=src+'?sdkid='+encodeURIComponent(id)+'&lib=ttq';document.head.appendChild(script);};
  q.load(c.tiktokPixel);q.page();
 }
}
export function pixelEvent(c:PageConfig,event:string,quantity:number,price:number,eventId?:string){
 const w=window as PixelWindow;
 if(c.metaPixel)w.fbq?.('trackSingle',c.metaPixel,event,{content_ids:[c.sku],content_type:'product',currency:'MAD',value:price,num_items:quantity},...(eventId?[{eventID:eventId}]:[]));
 if(c.tiktokPixel)w.ttq?.track(event,{currency:'MAD',value:price,content_type:'product',contents:[{content_id:c.sku,quantity,price:price/quantity}]},...(eventId?[{event_id:eventId}]:[]));
}
export function trackerCookies(){
 const c=(name:string)=>document.cookie.split('; ').find(v=>v.startsWith(name+'='))?.slice(name.length+1);
 return {fbp:c('_fbp'),fbc:c('_fbc'),ttp:c('_ttp'),ttclid:new URL(location.href).searchParams.get('ttclid')??undefined};
}
