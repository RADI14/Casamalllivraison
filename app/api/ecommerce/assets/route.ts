import {getActor} from '../../../access';
import {sameOrigin} from '../../../../server/request-origin';
import {db} from '../../../../server/ecommerce';
export async function POST(req:Request){
 if((await getActor())?.role!=='admin'||!sameOrigin(req))return Response.json({error:'Accès refusé'},{status:403});
 if(Number(req.headers.get('content-length'))>3200000)return Response.json({error:'Image : maximum 3 Mo'},{status:413});
 try{
  const form=await req.formData(),file=form.get('image');
  if(!(file instanceof File)||file.size<12||file.size>3000000)throw Error('Image JPG, PNG ou WebP de 3 Mo maximum.');
  const data=new Uint8Array(await file.arrayBuffer());
  const png=data.slice(0,8).join(',')==='137,80,78,71,13,10,26,10',jpg=data[0]===255&&data[1]===216&&data[2]===255,webp=String.fromCharCode(...data.slice(0,4))==='RIFF'&&String.fromCharCode(...data.slice(8,12))==='WEBP',mime=png?'image/png':jpg?'image/jpeg':webp?'image/webp':'';
  if(!mime||file.type!==mime)throw Error('Format image invalide.');
  const id=crypto.randomUUID();db().prepare('INSERT INTO ecommerce_assets VALUES(?,?,?,?)').run(id,mime,data,new Date().toISOString());
  return Response.json({url:'/api/ecommerce/assets/'+id});
 }catch(e){return Response.json({error:(e as Error).message},{status:400});}
}
