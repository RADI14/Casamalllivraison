import {sameOrigin} from '../../../../server/request-origin';
import {getSqlite} from '../../../../server/sqlite';
import {cookies} from 'next/headers';
import {NextResponse} from 'next/server';
import {cookieName,deleteSession,sessionEmail} from '../../../../server/sessions';

export async function POST(req:Request){
  if(!sameOrigin(req)) return NextResponse.json({error:'Origine refusée'},{status:403});
  const token=(await cookies()).get(cookieName)?.value;
  if(new URL(req.url).searchParams.get('scope')==='all'){
    const email=sessionEmail(token);
    if(!email) return NextResponse.json({error:'Session expirée'},{status:401});
    getSqlite().connection.prepare('DELETE FROM app_sessions WHERE email=?').run(email);
  }else{
    deleteSession(token);
  }
  const response=NextResponse.json({ok:true},{headers:{'Cache-Control':'no-store'}});
  response.cookies.set(cookieName,'',{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/',maxAge:0});
  return response;
}
