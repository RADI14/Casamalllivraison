import {createHash} from 'node:crypto';
import {notFound} from 'next/navigation';
import {getPublished} from '../../../../server/ecommerce';
import {publicConfig} from '../../../ecommerce-model';
import EcommerceLanding from '../../../ecommerce-landing';
export const dynamic='force-dynamic';
export async function generateMetadata({params}:{params:Promise<{shop:string;slug:string}>}){
 const {shop,slug}=await params,row=getPublished(shop,slug),config=row?.published?publicConfig(JSON.parse(row.published)):null;
 return {title:config?.title??'Produit indisponible',description:config?.title??'',robots:{index:false,follow:false}};
}
export default async function Page({params}:{params:Promise<{shop:string;slug:string}>}){
 const {shop,slug}=await params,row=getPublished(shop,slug);
 if(!row?.published)notFound();
 const c=publicConfig(JSON.parse(row.published)),version=createHash('sha256').update(row.published).digest('hex');
 return <EcommerceLanding config={c} version={version}/>;
}
