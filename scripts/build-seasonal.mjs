import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {api,meta,seasons} from './build.mjs';
import {rankPopular} from './build-popular.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export function rankSeasonal(existing,media,mapping,overrides={}){
 const p=rankPopular(media,mapping,overrides,Number.MAX_SAFE_INTEGER);
 const scores=new Map(p.rows.map(x=>[x.id,x]));
 const ranked=existing.map((x,i)=>({x,i,match:scores.get(Number(String(x.id).replace(/^tmdb:/,'')))})).sort((a,b)=>(b.match?.popularity??-1)-(a.match?.popularity??-1)||a.i-b.i);
 return {metas:ranked.map(x=>x.x),matched:ranked.filter(x=>x.match).length,rows:ranked.map((v,i)=>({rank:i+1,id:v.x.id,title:v.x.name,anilistId:v.match?.anilistId??null,popularity:v.match?.popularity??null})),missing:p.missing,ambiguous:p.ambiguous};
}
async function page(n,season,year){
 const query='query($page:Int,$season:MediaSeason,$year:Int){Page(page:$page,perPage:50){pageInfo{hasNextPage} media(type:ANIME,format:TV,season:$season,seasonYear:$year,isAdult:false,sort:[POPULARITY_DESC,ID]){id title{english romaji} popularity}}}';
 for(let attempt=0;attempt<5;attempt++){
  const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query,variables:{page:n,season,year}}),signal:AbortSignal.timeout(30000)});
  if(r.status===429||r.status>=500){await pause(Math.max(3000,Number(r.headers.get('Retry-After'))*1000||0));continue}
  if(!r.ok)throw Error('AniList HTTP '+r.status);
  const j=await r.json(),p=j.data?.Page;
  if(j.errors||!Array.isArray(p?.media)||typeof p.pageInfo?.hasNextPage!=='boolean'||p.media.some(x=>!Number.isInteger(x.id)||!Number.isFinite(x.popularity)))throw Error('Invalid seasonal page '+n);
  await pause(2100);return p;
 }
 throw Error('AniList retries exhausted');
}
export async function buildSeasonal(){
 const year=new Date().getUTCFullYear();
 const res=await fetch('https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json',{signal:AbortSignal.timeout(30000)});
 if(!res.ok)throw Error('Fribb HTTP '+res.status);
 const mapping=await res.json();if(!Array.isArray(mapping)||!mapping.length)throw Error('Invalid mapping');
 const overrides=JSON.parse(await readFile('data/airing-mapping-overrides.json','utf8'));
 const outputs=[];
 for(const s of seasons(year)){
  const path='catalog/series/'+s.id+'.json';
  const existing=JSON.parse(await readFile(path,'utf8')).metas;
  if(!Array.isArray(existing)||!existing.length)throw Error('Missing seasonal catalog '+s.id);
  const media=[];let complete=false;
  for(let n=1;n<=30;n++){
   const p=await page(n,s.id.split('-')[0].toUpperCase(),year);media.push(...p.media);
   if(!p.pageInfo.hasNextPage){complete=true;break}
   if(!p.media.length)throw Error('Incomplete seasonal page');
  }
  if(!complete||!media.length||new Set(media.map(x=>x.id)).size!==media.length)throw Error('Invalid seasonal discovery '+s.id);
  const ranked=rankSeasonal(existing,media,mapping,overrides);
  if(ranked.matched<Math.ceil(existing.length*.5))throw Error('Seasonal mapping coverage below 50%: '+s.id);
  outputs.push([path,{metas:ranked.metas}],['reports/'+s.id+'-report.json',{generatedAt:new Date().toISOString(),source:'AniList season popularity; TMDB membership retained',output:existing.length,matched:ranked.matched,rows:ranked.rows,missing:ranked.missing,ambiguous:ranked.ambiguous}]);
  console.log(s.id,ranked.matched+'/'+existing.length,JSON.stringify(ranked.rows.slice(0,10)));
 }
 for(const [path,value] of outputs){await mkdir(path.slice(0,path.lastIndexOf('/')),{recursive:true});await writeFile(path,JSON.stringify(value,null,2)+'\n')}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await buildSeasonal();
