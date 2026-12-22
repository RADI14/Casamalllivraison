import {cloudflareAuthReady,requireChatGPTUser} from './chatgpt-auth';
import {getActor} from './access';
import AccessDenied from './access-denied';
import Dashboard from './ui';
import SetupRequired from './setup-required';
import {env} from '../server/runtime';
import {headers} from 'next/headers';
import {redirect} from 'next/navigation';
import {db} from '../server/ecommerce';
export const dynamic='force-dynamic';
export default async function Home(){
 if(!cloudflareAuthReady()||!env.DB)return <SetupRequired/>;
 {
  const host=(await headers()).get('host')?.split(':')[0].toLowerCase();
  const adminHosts=[process.env.APP_URL,process.env.RAILWAY_PUBLIC_DOMAIN,...(process.env.APP_ALLOWED_ORIGINS??'').split(',')].filter(Boolean).map(v=>String(v).replace(/^https?:\/\//,'').split('/')[0].split(':')[0].toLowerCase());
  if(host&&!adminHosts.includes(host)){
   const page=db().prepare('SELECT published_shop,published_slug FROM ecommerce_pages WHERE published_domain=? AND published IS NOT NULL ORDER BY created_at LIMIT 1').get(host);
   if(page)redirect('/shop/'+page.published_shop+'/'+page.published_slug);
  }
 }
 await requireChatGPTUser('/');const user=await getActor();if(!user)return <AccessDenied/>;return <Dashboard name={user.displayName} role={user.role} workChannel={user.role==='agent'?user.workChannel:undefined}/>}
