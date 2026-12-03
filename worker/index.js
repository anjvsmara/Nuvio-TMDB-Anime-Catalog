const REPO='anjvsmara/Nuvio-TMDB-Anime-Catalog';
const JOBS=[
 {name:'airing',file:'build-preview.yml',hours:3},
 {name:'seasonal',file:'build-seasonal-preview.yml',weeklyHour:18,weeklyMinute:0},
 {name:'popular',file:'build-popular-preview.yml',weeklyHour:18,weeklyMinute:30},
 {name:'rated',file:'build-rated-preview.yml',weeklyHour:19,weeklyMinute:0}
];
const MIN=60000,HOUR=60*MIN,DAY=24*HOUR;
export function dueSlot(job,now){
 if(job.hours){const offset=2*HOUR,period=job.hours*HOUR;return Math.floor((now-offset)/period)*period+offset}
 const d=new Date(now);let slot=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-d.getUTCDay(),job.weeklyHour,job.weeklyMinute);
 if(slot>now)slot-=7*DAY;return slot;
}
export function shouldDispatch(runs,slot,now){
 if(now<slot+15*MIN)return false;
 if(runs.some(r=>r.status!=='completed'))return false;
 if(runs.some(r=>r.conclusion==='success'&&Date.parse(r.created_at)>=slot))return false;
 if(runs.some(r=>Date.parse(r.created_at)>=slot&&now-Date.parse(r.updated_at||r.created_at)<30*MIN))return false;
 return true;
}
function branchOf(env){const b=env.CATALOG_BRANCH||'testing';if(!['testing','main'].includes(b))throw Error('Invalid CATALOG_BRANCH');return b}
async function github(env,path,options={}){
 const r=await fetch('https://api.github.com/repos/'+REPO+path,{...options,headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+env.GITHUB_TOKEN,'User-Agent':'catalog-tmdb-watchdog','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('GitHub '+r.status+' '+path.split('?')[0]);return r;
}
export async function watchdog(env,now=Date.now()){
 if(env.WATCHDOG_ENABLED!=='true'){console.log('Watchdog disabled');return}
 if(!env.GITHUB_TOKEN)throw Error('Missing GITHUB_TOKEN secret');
 const branch=branchOf(env);
 const failures=[];
 for(const job of JOBS){
  const slot=dueSlot(job,now);if(now<slot+15*MIN)continue;
  const path='/actions/workflows/'+job.file;
  try {
   const r=await github(env,path+'/runs?branch='+branch+'&per_page=20');
   const data=await r.json();if(!Array.isArray(data.workflow_runs))throw Error('Invalid workflow runs');
   if(!shouldDispatch(data.workflow_runs,slot,now))continue;
   await github(env,path+'/dispatches',{method:'POST',body:JSON.stringify({ref:branch})});
   console.log(JSON.stringify({action:'dispatched',job:job.name,branch,slot:new Date(slot).toISOString()}));return;
  } catch(error){
   console.error('Watchdog failed for '+job.name+' on '+branch,error);
   failures.push(error);
  }
 }
 if(failures.length)throw new AggregateError(failures,'Watchdog did not complete all workflow checks');
 console.log(JSON.stringify({action:'skip',reason:'up to date or active',branch}));
}
export default {
 async scheduled(controller,env,ctx){ctx.waitUntil(watchdog(env))},
 async fetch(request,env,ctx){
  const url=new URL(request.url),branch=branchOf(env);
  const headers={'Access-Control-Allow-Origin':'*','Content-Type':'application/json','Cache-Control':'no-cache, must-revalidate','X-Catalog-Source-Branch':branch};
  if(request.method==='OPTIONS')return new Response(null,{headers:{...headers,'Access-Control-Allow-Methods':'GET, OPTIONS'}});
  if(request.method!=='GET')return new Response(null,{status:405,headers});
  if(!/^\/(manifest\.json|catalog\/(series|movie)\/[a-z0-9-]+\.json)$/.test(url.pathname))return new Response('{}',{status:404,headers});
  const key=new Request(url.origin+url.pathname+'?branch='+branch+'&cache=v3'),cache=caches.default,hit=await cache.match(key);
  if(hit)return new Response(hit.body,{headers:{...headers,'X-Catalog-Cache':'HIT'}});
  const upstream=new URL('https://raw.githubusercontent.com/'+REPO+'/'+branch+url.pathname);
  upstream.searchParams.set('t',String(Date.now()));
  let body;
  try{
   const r=await fetch(upstream.toString(),{cf:{cacheTtl:0}});
   if(!r.ok)return new Response('{}',{status:r.status,headers:{...headers,'Cache-Control':'no-store'}});
   body=await r.text();
   JSON.parse(body);
  }catch{
   return new Response('{}',{status:502,headers:{...headers,'Cache-Control':'no-store'}});
  }
  ctx.waitUntil(cache.put(key,new Response(body,{headers:{...headers,'Cache-Control':'public, max-age='+(url.pathname==='/manifest.json'?60:600)}})));
  return new Response(body,{headers:{...headers,'X-Catalog-Cache':'MISS'}});
 }
};
