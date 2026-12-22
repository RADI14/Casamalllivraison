export type Block={type:'image'|'video'|'text'|'form'|'button';value:string;alt:string};
export type Offer={quantity:number;price:number;label:string};
export type PageConfig={
 shop:string;slug:string;title:string;domain:string;language:'ar'|'fr';accent:string;
 stockId:string;sku:string;productName:string;atlasStoreId:string;
 offers:Offer[];blocks:Block[];metaPixel:string;tiktokPixel:string;
 autoDispatch:boolean;freeDelivery:boolean;privacyText:string;contact:string;
};
export type StoredConfig=PageConfig&{metaTokenCipher?:string;tiktokTokenCipher?:string};
export const NATIVE_STORE='fastlivraison-native';
export const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const slugPattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const initialPage:PageConfig={
 shop:'casamall',slug:'nouveau-produit',title:'',domain:'',language:'ar',accent:'#157347',
 stockId:'',sku:'',productName:'',atlasStoreId:'',
 offers:[{quantity:1,price:119,label:''},{quantity:2,price:199,label:''}],
 blocks:[{type:'image',value:'',alt:''},{type:'form',value:'',alt:''},{type:'image',value:'',alt:''},{type:'image',value:'',alt:''}],
 metaPixel:'',tiktokPixel:'',autoDispatch:false,freeDelivery:true,privacyText:'',contact:''
};
export function publicConfig(c:StoredConfig):PageConfig{
 const {metaTokenCipher:_,tiktokTokenCipher:__,...safe}=c;
 return safe;
}
const clean=(v:unknown,max:number)=>typeof v==='string'?v.trim().slice(0,max):'';
export function mediaUrl(v:unknown){
 const s=clean(v,2000);if(!s)return '';
 if(/^\/api\/ecommerce\/assets\/[0-9a-f-]{36}$/i.test(s))return s;
 try{const u=new URL(s);if(u.protocol==='https:'&&!u.username&&!u.password)return u.href}catch{}
 throw Error('URL média HTTPS ou image importée requise.');
}
export function normalizeConfig(input:any,publishing=false):PageConfig{
 if(!input||typeof input!=='object')throw Error('Page invalide.');
 const shop=clean(input.shop,60),slug=clean(input.slug,100),title=clean(input.title,180),domain=clean(input.domain,253).toLowerCase();
 if(!slugPattern.test(shop)||!slugPattern.test(slug))throw Error('Boutique et URL : lettres minuscules, chiffres et tirets.');
 if(domain&&!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))throw Error('Domaine invalide (ex. casamall.shop).');
 const metaPixel=clean(input.metaPixel,35),tiktokPixel=clean(input.tiktokPixel,60);
 if(metaPixel&&!/^\d{5,30}$/.test(metaPixel))throw Error('ID Meta Pixel invalide.');
 if(tiktokPixel&&!/^[A-Za-z0-9]{5,60}$/.test(tiktokPixel))throw Error('ID TikTok Pixel invalide.');
 if(!Array.isArray(input.offers)||input.offers.length<1||input.offers.length>9)throw Error('Ajoutez 1 à 9 offres.');
 const offers:Offer[]=input.offers.map((o:any)=>{if(!Number.isInteger(o.quantity)||o.quantity<1||o.quantity>9||!Number.isInteger(o.price)||o.price<1||o.price>1000000)throw Error('Quantité de 1 à 9 et prix entier en DH requis.');return {quantity:o.quantity,price:o.price,label:clean(o.label,120)}});
 if(new Set(offers.map(o=>o.quantity)).size!==offers.length)throw Error('Une seule offre par quantité.');
 if(!Array.isArray(input.blocks)||input.blocks.length>35)throw Error('Maximum 35 blocs.');
 const blocks:Block[]=input.blocks.map((b:any)=>{if(!['image','video','text','form','button'].includes(b.type))throw Error('Bloc inconnu.');return {type:b.type,value:b.type==='image'||b.type==='video'?mediaUrl(b.value):clean(b.value,2500),alt:clean(b.alt,180)}});
 if(blocks.filter(b=>b.type==='form').length!==1)throw Error('Un seul formulaire de commande par page.');
 const stockId=clean(input.stockId,100),sku=clean(input.sku,100),productName=clean(input.productName,200);
 if(publishing&&(!title||!stockId||!productName||!sku))throw Error('Titre et produit Atlas avec SKU obligatoires pour publier.');
 const accent=/^#[0-9a-f]{6}$/i.test(input.accent)?input.accent:'#157347';
 return {shop,slug,title,domain,language:input.language==='fr'?'fr':'ar',accent,stockId,sku,productName,atlasStoreId:clean(input.atlasStoreId,100),offers,blocks,metaPixel,tiktokPixel,autoDispatch:input.autoDispatch===true,freeDelivery:input.freeDelivery===true,privacyText:clean(input.privacyText,3000),contact:clean(input.contact,200)};
}
export function checkoutFields(b:any,c:PageConfig){
 if(!b||typeof b!=='object'||!uuidPattern.test(b.requestId??'')||b.website)throw Error('Requête invalide.');
 const fullname=clean(b.fullname,120),phone=clean(b.phone,20),address=clean(b.address,300),cityId=clean(b.cityId,100),offer=c.offers.find(o=>o.quantity===b.quantity);
 if(fullname.length<2||!/^0[67]\d{8}$/.test(phone)||address.replace(/\s/g,'').length<10||!cityId||!offer)throw Error('Vérifiez le nom, numéro 06/07, ville, adresse et offre.');
 return {requestId:b.requestId as string,fullname,phone,address,cityId,quantity:offer.quantity,price:offer.price,consent:b.consent===true};
}
