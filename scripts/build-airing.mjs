import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {api,meta} from './build.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function get(query,variables){for(let i=0;i<5;i++){const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(30000)});if(r.status===429||r.status>=500){await pause(Math.max(3000,Number(r.headers.get('Retry-After'))*1000||0));continue}if(!r.ok)throw Error('AniList HTTP '+r.status);const j=await r.json();if(j.errors||!j.data?.Page)throw Error('Invalid AniList response');await pause(2100);return j.data.Page}throw Error('AniList retries exhausted')}
async function pages(query,variables,key){const out=[];for(let page=1;page<=100;page++){const p=await get(query,{...variables,page});if(!Array.isArray(p[key])||typeof p.pageInfo?.hasNextPage!=='boolean'||(p.pageInfo.hasNextPage&&!p[key].length))throw Error('Incomplete '+key);out.push(...p[key]);if(!p.pageInfo.hasNextPage)return out}throw Error('Pagination limit')}
export function plan(active,mapping,events,excluded,now,cache={},options={}){
 const index=new Map();for(const m of mapping){const a=Number(m.anilist_id),t=Number(m.themoviedb_id?.tv);if(!Number.isSafeInteger(a)||a<=0||!Number.isSafeInteger(t)||t<=0)continue;if(!index.has(a))index.set(a,new Set());index.get(a).add(t)}
 for(const [a,t] of Object.entries(options.overrides||{})){if(!Number.isSafeInteger(Number(a))||!Number.isSafeInteger(t)||t<=0)throw Error('Invalid manual mapping');index.set(Number(a),new Set([t]))}
 const excludedAniList=new Set(options.excludedAniList||[]), skippedAniList=[];
 const latest=new Map();for(const e of [...Object.entries(cache).map(([id,v])=>({...v,mediaId:Number(id)})),...events]){if(!Number.isInteger(e.airingAt)||e.airingAt<=0||e.airingAt>now||!Number.isInteger(e.episode)||e.episode<=0)continue;if(e.airingAt>(latest.get(e.mediaId)?.airingAt||0))latest.set(e.mediaId,e)}
 const selected=new Map(),missing=[],ambiguous=[],skipped=[],nextCache={};
 for(const a of active){if(excludedAniList.has(a.id)){skippedAniList.push(a.id);continue}const ids=index.get(a.id);const title=a.title?.english||a.title?.romaji||String(a.id);if(!ids?.size){missing.push({anilistId:a.id,title});continue}if(ids.size!==1){ambiguous.push({anilistId:a.id,title,tmdbIds:[...ids]});continue}const id=[...ids][0];if(excluded.includes(id)){skipped.push(id);continue}const e=latest.get(a.id);if(e)nextCache[a.id]={episode:e.episode,airingAt:e.airingAt};const row={id,anilistId:a.id,title,episode:e?.episode??null,airingAt:e?.airingAt??0,popularity:a.popularity||0};const prev=selected.get(id);if(!prev||row.airingAt>prev.airingAt||(row.airingAt===prev.airingAt&&row.anilistId<prev.anilistId))selected.set(id,row)}
 return {rows:[...selected.values()].sort((a,b)=>b.airingAt-a.airingAt||b.popularity-a.popularity||a.id-b.id),missing,ambiguous,skipped,skippedAniList,nextCache};
}
export async function buildAiring(){
 const now=Math.floor(Date.now()/1000),excluded=JSON.parse(await readFile('data/airing-exclude.json','utf8'));
 const overrides=JSON.parse(await readFile('data/airing-mapping-overrides.json','utf8')),excludedAniList=JSON.parse(await readFile('data/airing-exclude-anilist.json','utf8'));
 let cache={};try{cache=JSON.parse(await readFile('reports/airing-cache.json','utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 const active=await pages('query($page:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} media(type:ANIME,format:TV,status:RELEASING,isAdult:false,sort:POPULARITY_DESC){id title{english romaji} popularity}}}',{},'media');
 if(!active.length||new Set(active.map(a=>a.id)).size!==active.length)throw Error('Invalid active list');
 const res=await fetch('https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json',{signal:AbortSignal.timeout(30000)});if(!res.ok)throw Error('Fribb HTTP '+res.status);const mapping=await res.json();if(!Array.isArray(mapping)||!mapping.length)throw Error('Invalid mapping');
 const events=[];for(let i=0;i<active.length;i+=30){const ids=active.slice(i,i+30).map(a=>a.id);events.push(...await pages('query($page:Int,$ids:[Int],$from:Int,$to:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} airingSchedules(mediaId_in:$ids,airingAt_greater:$from,airingAt_lesser:$to,sort:TIME_DESC){mediaId episode airingAt}}}',{ids,from:now-35*86400,to:now},'airingSchedules'))}
 const p=plan(active,mapping,events,excluded,now,cache,{overrides,excludedAniList});
 const metas=[];for(let i=0;i<p.rows.length;i+=5){const chunk=p.rows.slice(i,i+5);const details=await Promise.all(chunk.map(async row=>{const x=await api('tv/'+row.id,{language:'en-US'});if(x.id!==row.id||!x.name||!x.genres?.some(g=>g.id===16))throw Error('Invalid TMDB animation '+row.id);return meta(x,'series')}));metas.push(...details)}
 const report={generatedAt:new Date(now*1000).toISOString(),active:active.length,output:metas.length,scheduled:p.rows.filter(x=>x.airingAt).length,missing:p.missing,ambiguous:p.ambiguous,excluded:p.skipped,excludedAniList:p.skippedAniList,rows:p.rows.map((x,i)=>({...x,tmdbTitle:metas[i].name,rank:i+1}))};
 console.log(JSON.stringify(report,null,2));if(!metas.length||!report.scheduled||p.missing.length+p.ambiguous.length>(active.length-p.skippedAniList.length)*.25)throw Error('Coverage guard failed; keep previous catalog');
 await mkdir('reports',{recursive:true});await mkdir('catalog/series',{recursive:true});await writeFile('reports/airing-report.json',JSON.stringify(report,null,2)+'\n');await writeFile('reports/airing-cache.json',JSON.stringify(p.nextCache,null,2)+'\n');await writeFile('catalog/series/currently-airing.json',JSON.stringify({metas},null,2)+'\n');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await buildAiring();
