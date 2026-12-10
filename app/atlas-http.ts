/** One carrier budget for stock, synchronisation and interactive requests.
 * Never retry writes: an uncertain delivery response must not create a duplicate.
 */
export function retryAfterMs(value:string|null,now=Date.now()){
 if(!value)return 0;
 const seconds=Number(value),delay=Number.isFinite(seconds)?seconds*1000:Date.parse(value)-now;
 return Number.isFinite(delay)?Math.max(0,delay):0;
}
export function createAtlasTransport({send=(...args:Parameters<typeof fetch>)=>fetch(...args),now=()=>Date.now(),wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms)),spacing=1500}={}){
 type Job={priority:number;run:()=>Promise<Response>;resolve:(response:Response)=>void;reject:(error:unknown)=>void};
 type Budget={queue:Job[];running:boolean;next:number;until:number;strikes:number};
 const budgets=new Map<string,Budget>(),pending=new Map<string,{promise:Promise<Response>;job:Job}>(),cache=new Map<string,{until:number;response:Response}>();
 return async function request(input:Parameters<typeof fetch>[0],options:RequestInit={},priority=0):Promise<Response>{
  const url=String(input),method=(options.method??'GET').toUpperCase(),key=new Headers(options.headers).get('x-api-key')??'';
  let budget=budgets.get(key);if(!budget){budget={queue:[],running:false,next:0,until:0,strikes:0};budgets.set(key,budget)}
  const b=budget,id=JSON.stringify([key,url]),read=method==='GET';
  // Only stable reference data is cached; stock checks and order edits stay live.
  const ttl=/\/cities$|\/stores$/.test(url)?900000:0;
  const old=read?cache.get(id):undefined;if(old&&old.until>now())return old.response.clone();
  const active=read?pending.get(id):undefined;if(active){active.job.priority=Math.max(active.job.priority,priority);return (await active.promise).clone();}
  const limited=()=>Response.json({success:false,message:'Atlas limite temporairement les requêtes. La synchronisation reprendra automatiquement.'},{status:429,headers:{'Retry-After':String(Math.max(1,Math.ceil((b.until-now())/1000)))}});
  const run=async()=>{
   if(b.until>now())return limited();
   options.signal?.throwIfAborted();b.next=now()+spacing;
   const response=await send(input,options);
   if(response.status===429){b.strikes++;b.until=now()+Math.max(retryAfterMs(response.headers.get('retry-after'),now()),Math.min(900000,120000*2**Math.min(b.strikes-1,3)));}
   else if(response.ok){b.strikes=0;if(read&&ttl){if(cache.size>=100)cache.delete(cache.keys().next().value!);cache.set(id,{until:now()+ttl,response:response.clone()})}}
   return response;
  };
  let job!:Job;
  const promise=new Promise<Response>((resolve,reject)=>{job={priority,run,resolve,reject};b.queue.push(job)});
  if(read)pending.set(id,{promise,job});
  if(!b.running){
   b.running=true;
   void (async()=>{
    try{
     while(b.queue.length){
      if(b.until<=now()&&b.next>now())await wait(b.next-now());
      // Preserve FIFO within the same priority. Never interrupt an in-flight
      // carrier request or bypass the global spacing / 429 cooldown.
      let index=0;
      for(let i=1;i<b.queue.length;i++)if(b.queue[i].priority>b.queue[index].priority)index=i;
      const next=b.queue.splice(index,1)[0];
      try{next.resolve(await next.run())}catch(error){next.reject(error)}
      // Give the just-completed order's next verification or dispatch a turn.
      await Promise.resolve();
      await Promise.resolve();
     }
    }finally{b.running=false}
   })();
  }
  try{return (await promise).clone()}finally{if(read&&pending.get(id)?.promise===promise)pending.delete(id)}
 };
}
const state=globalThis as typeof globalThis & {atlasTransport?:ReturnType<typeof createAtlasTransport>};
export const atlasFetch=state.atlasTransport??(state.atlasTransport=createAtlasTransport());
