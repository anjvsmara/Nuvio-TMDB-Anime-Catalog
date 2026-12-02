import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
export const date = d => d.toISOString().slice(0,10);
export const shift = (d,n) => date(new Date(Date.parse(d)+n*86400000));
export const seasons = year => [['fall',10,12],['summer',7,9],['spring',4,6],['winter',1,3]].map(([name,a,b])=>({id:name+'-'+year,name:name[0].toUpperCase()+name.slice(1)+' '+year,start:date(new Date(Date.UTC(year,a-1,1))),end:date(new Date(Date.UTC(year,b,0)))}));
export function meta(x,type){return {id:'tmdb:'+x.id,type,name:x.name||x.title,posterShape:'poster',...(x.poster_path?{poster:'https://image.tmdb.org/t/p/w500'+x.poster_path}:{}),...(x.backdrop_path?{background:'https://image.tmdb.org/t/p/w1280'+x.backdrop_path}:{}),description:x.overview||'',releaseInfo:(x.first_air_date||x.release_date||'').slice(0,4)}}
export function airing(x,today,excluded=[]){const last=x.last_episode_to_air?.air_date;return !excluded.includes(x.id)&&['Returning Series','In Production'].includes(x.status)&&x.type!=='Miniseries' ? !!last&&last<=today&&last>=shift(today,-14):!excluded.includes(x.id)&&x.status==='Returning Series'&&!!last&&last<=today&&last>=shift(today,-14)}
export function seasonal(x,s){return (x.seasons||[]).some(v=>v.season_number>0&&v.air_date>=s.start&&v.air_date<=s.end)}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function api(path,params={}){const key=process.env.TMDB_API_KEY,token=process.env.TMDB_READ_TOKEN;if(!key&&!token)throw Error('Set TMDB_API_KEY or TMDB_READ_TOKEN');const url=new URL('https://api.themoviedb.org/3/'+path);for(const [k,v] of Object.entries({...params,...(token?{}:{api_key:key})}))url.searchParams.set(k,v);for(let i=0;i<4;i++){const r=await fetch(url,{headers:token?{Authorization:'Bearer '+token}:{},signal:AbortSignal.timeout(30000)});if(r.ok)return r.json();if(r.status!==429&&r.status<500)throw Error('TMDB '+r.status+' '+path);await pause(1000*2**i)}throw Error('TMDB retries exhausted: '+path)}
async function discover(kind,params,limit=500){const query={with_genres:16,with_original_language:'ja',with_origin_country:'JP',include_adult:false,language:'en-US',...params};const first=await api('discover/'+kind,{...query,page:1});if(!Array.isArray(first.results)||!Number.isInteger(first.total_pages))throw Error('Invalid discovery response');if(first.total_pages>500&&limit===500)throw Error('Discovery exceeds TMDB pagination limit');let rows=[...first.results];for(let p=2;p<=Math.min(first.total_pages,limit);p++){const next=await api('discover/'+kind,{...query,page:p});if(!Array.isArray(next.results)||!next.results.length)throw Error('Incomplete discovery page '+p);rows.push(...next.results)}return [...new Map(rows.map(x=>[x.id,x])).values()]}
async function details(rows){const out=[];for(let i=0;i<rows.length;i+=5)out.push(...await Promise.all(rows.slice(i,i+5).map(x=>api('tv/'+x.id,{language:'en-US'}))));return out}

// Public schedule experiment. No title guessing or changes to TMDB metadata.
export function rankAiring(rows,mapping,schedules,now=Date.now()){
 const byMedia=new Map();
 for(const m of mapping){
  const a=Number(m.anilist_id), t=Number(m.themoviedb_id?.tv);
  if(!a||!t)continue;
  if(!byMedia.has(a))byMedia.set(a,new Map());
  const key=JSON.stringify([t,m.season?.tmdb??null,m.episode_offset?.tmdb??0]);
  byMedia.get(a).set(key,{t,season:m.season?.tmdb,offset:Number(m.episode_offset?.tmdb??0)});
 }
 const byTv=new Map(), ambiguous=new Set();
 for(const [a,entries] of byMedia){
  if(entries.size!==1){for(const v of entries.values())ambiguous.add(v.t);continue;}
  const v=entries.values().next().value;
  if(!byTv.has(v.t))byTv.set(v.t,[]);
  byTv.get(v.t).push({...v,a});
 }
 const events=new Map();
 for(const s of schedules){
  if(!Number.isFinite(s.airingAt)||!Number.isInteger(s.episode))continue;
  if(!events.has(s.mediaId))events.set(s.mediaId,[]);
  events.get(s.mediaId).push(s);
 }
 const dayJst=ms=>new Date(ms+9*3600000).toISOString().slice(0,10);
 const ranked=rows.map(x=>{
  const ep=x.last_episode_to_air, day=ep.air_date;
  const fallback=Date.parse(day+'T00:00:00+09:00');
  const candidates=[];
  for(const m of byTv.get(x.id)||[]){
   // Require matching date and episode; known season must match too.
   if(m.season!=null&&Number(m.season)!==ep.season_number)continue;
   for(const s of events.get(m.a)||[]){
    if(dayJst(s.airingAt*1000)!==day||s.episode+m.offset!==ep.episode_number)continue;
    candidates.push(s);
   }
  }
  const unique=[...new Map(candidates.map(s=>[s.mediaId+':'+s.episode+':'+s.airingAt,s])).values()];
  let time=fallback,source='tmdb-date',reason=ambiguous.has(x.id)?'ambiguous-mapping':byTv.has(x.id)?'no-exact-episode-match':'unmapped';
  if(unique.length===1){
   const s=unique[0];
   if(s.airingAt*1000<=now){time=s.airingAt*1000;source='anilist';reason='exact-episode-date';}
   else{
    // Today's listed episode is still in the future; use only prior scheduled episodes.
    const prior=(events.get(s.mediaId)||[]).filter(e=>e.episode<s.episode&&e.airingAt*1000<=now).sort((a,b)=>b.airingAt-a.airingAt)[0];
    time=prior?prior.airingAt*1000:0;source=prior?'anilist':'unconfirmed';reason='future-episode';
   }
  }else if(unique.length>1)reason='ambiguous-episode';
  // No exact time for today's episode: do not promote it above confirmed aired episodes.
  if(source==='tmdb-date'&&day===dayJst(now)){time=0;reason+='-today-unconfirmed';}
  return {x,time,source,reason};
 }).sort((a,b)=>b.time-a.time||(b.x.popularity||0)-(a.x.popularity||0)||a.x.id-b.x.id);
 return {rows:ranked.map(v=>v.x),report:ranked.map(v=>({id:v.x.id,name:v.x.name,source:v.source,reason:v.reason,sortTime:v.time?new Date(v.time).toISOString():null,tmdbDate:v.x.last_episode_to_air.air_date}))};
}
async function scheduleData(){
 const response=await fetch('https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json',{signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw Error('Fribb HTTP '+response.status);
 const mapping=await response.json();if(!Array.isArray(mapping)||!mapping.length)throw Error('Invalid Fribb mapping');
 const now=Math.floor(Date.now()/1000), schedules=[];
 for(let page=1;page<=100;page++){
  const query='query($page:Int,$from:Int,$to:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} airingSchedules(airingAt_greater:$from,airingAt_lesser:$to,sort:TIME){mediaId episode airingAt}}}';
  let body;
  for(let attempt=0;attempt<4;attempt++){
   const res=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query,variables:{page,from:now-21*86400,to:now+2*86400}}),signal:AbortSignal.timeout(30000)});
   if(res.status===429||res.status>=500){await pause(Math.max(2000,Number(res.headers.get('Retry-After'))*1000||0));continue;}
   if(!res.ok)throw Error('AniList HTTP '+res.status);
   body=await res.json();break;
  }
  const p=body?.data?.Page;if(body?.errors||!Array.isArray(p?.airingSchedules)||typeof p.pageInfo?.hasNextPage!=='boolean')throw Error('Invalid AniList page '+page);
  schedules.push(...p.airingSchedules);if(!p.pageInfo.hasNextPage)return {mapping,schedules};await pause(2100);
 }
 throw Error('AniList pagination limit exceeded');
}

export async function build(){const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const year=Number(today.slice(0,4));const excluded=JSON.parse(await readFile('data/airing-exclude.json','utf8'));const outputs={};const catalogs=[];function add(type,id,name,rows){catalogs.push({type,id,name,extra:[]});outputs['catalog/'+type+'/'+id+'.json']={metas:rows.map(x=>meta(x,type))}}
const recent=await details(await discover('tv',{'air_date.gte':shift(today,-14),'air_date.lte':today}));const eligible=recent.filter(x=>airing(x,today,excluded));let sourceData;try{sourceData=await scheduleData()}catch(e){console.warn('Schedule experiment fallback:',e.message);sourceData={mapping:[],schedules:[]}}const ranked=rankAiring(eligible,sourceData.mapping,sourceData.schedules);console.log('AIRING SCHEDULE REPORT',JSON.stringify(ranked.report,null,2));console.log('AniList coverage:',ranked.report.filter(x=>x.source==='anilist').length+'/'+eligible.length);add('series','currently-airing','Airing Now',ranked.rows);
for(const s of seasons(year)){const rows=await details(await discover('tv',{'air_date.gte':s.start,'air_date.lte':s.end}));add('series',s.id,s.name,rows.filter(x=>seasonal(x,s)).sort((a,b)=>b.popularity-a.popularity))}
for(const [kind,type,id,name] of [['tv','series','top-rated','Top Rated Anime'],['movie','movie','top-rated-movies','Top Rated Anime Movies']])add(type,id,name,await discover(kind,{'sort_by':'vote_average.desc','vote_count.gte':50},10));
add('series','upcoming','Upcoming Anime',await discover('tv',{'first_air_date.gte':shift(today,1),'first_air_date.lte':shift(today,180),sort_by:'first_air_date.asc'}));
add('series','popular','Popular Anime',await discover('tv',{sort_by:'popularity.desc'},10));
outputs['manifest.json']={id:'com.anjvsmara.nuvio.tmdb.anime.preview',version:'0.1.0',name:'TMDB Anime Catalog (Preview)',description:'Anime discovery powered by TMDB. Metadata resolved by configured addons.',types:['series','movie'],resources:['catalog'],catalogs};
for(const [path,value] of Object.entries(outputs)){if(value.metas&&(!value.metas.length&& !path.includes('upcoming')))throw Error('Unexpected empty catalog '+path);if(value.metas?.some(x=>!x.name||!/^tmdb:\d+$/.test(x.id)))throw Error('Invalid meta '+path)}
for(const [path,value] of Object.entries(outputs)){if(path.includes('/'))await mkdir(path.slice(0,path.lastIndexOf('/')),{recursive:true});await writeFile(path,JSON.stringify(value,null,2)+'\n')}}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await build();
