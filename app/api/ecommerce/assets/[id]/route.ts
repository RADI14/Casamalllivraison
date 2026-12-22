import {db} from '../../../../../server/ecommerce';
import {uuidPattern} from '../../../../ecommerce-model';
export async function GET(_req:Request,{params}:{params:Promise<{id:string}>}){
 const {id}=await params;if(!uuidPattern.test(id))return new Response(null,{status:404});
 const r=db().prepare('SELECT mime,data FROM ecommerce_assets WHERE id=?').get(id) as {mime:string;data:Uint8Array}|undefined;
 return r?new Response(new Uint8Array(r.data),{headers:{'Content-Type':r.mime,'Cache-Control':'public, max-age=31536000, immutable','X-Content-Type-Options':'nosniff'}}):new Response(null,{status:404});
}
