import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {api,meta} from './build.mjs';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
export const voteCount=a=>(a.stats?.scoreDistribution||[]).reduce((n,x)=>n+(Number.isInteger(x.amount)&&x.amount>0?x.amount:0),0);
export function rankRated(media,mapping,kind,overrides={},limit=200,minVotes=500){
 const index=new Map();
 for(const m of mapping){const a=Number(m.anilist_id),t=Number(m.themoviedb_id?.[kind]);if(!Number.isSafeInteger(a)||a<=0||!Number.isSafeInteger(t)||t<=0)continue;if(!index.has(a))index.set(a,new Set());index.get(a).add(t)}
 if(kind==='tv')for(const [a,t] of Object.entries(overrides)){if(!Number.isSafeInteger(t)||t<=0)throw Error('Invalid override');index.set(Number(a),new Set([t]))}
 const seen=new Set(),rows=[],missing=[],ambiguous=[];
 const eligible=media.filter(a=>Number.isFinite(a.averageScore)&&a.averageScore>0&&voteCount(a)>=minVotes);
 for(const a of eligible.sort((a,b)=>b.averageScore-a.averageScore||voteCount(b)-voteCount(a)||b.popularity-a.popularity||a.id-b.id)){
  const ids=index.get(a.id),title=a.title?.english||a.title?.romaji||String(a.id);
  if(!ids?.size){missing.push({anilistId:a.id,title});continue}
  if(ids.size!==1){ambiguous.push({anilistId:a.id,title,tmdbIds:[...ids]});continue}
  const id=[...ids][0];if(seen.has(id))continue;seen.add(id);
  rows.push({id,anilistId:a.id,title,score:a.averageScore,votes:voteCount(a),popularity:a.popularity});
  if(rows.length===limit)break;
 }
 return {rows,missing,ambiguous};
}
async function page(n,format){
 const query='query($page:Int,$format:MediaFormat){Page(page:$page,perPage:50){pageInfo{hasNextPage} media(type:ANIME,format:$format,isAdult:false,status_in:[FINISHED,RELEASING],sort:[SCORE_DESC,ID]){id title{english romaji} averageScore popularity stats{scoreDistribution{score amount}}}}}';
 for(let attempt=0;attempt<5;attempt++){
  const r=await fetch('https://graphql.anilist.co',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({query,variables:{page:n,format}}),signal:AbortSignal.timeout(30000)});
  if(r.status===429||r.status>=500){await pause(Math.max(3000,Number(r.headers.get('Retry-After'))*1000||0));continue}
  if(!r.ok)throw Error('AniList HTTP '+r.status);
  const j=await r.json(),p=j.data?.Page;
  if(j.errors||!Array.isArray(p?.media)||!p.media.length||typeof p.pageInfo?.hasNextPage!=='boolean'||p.media.some(x=>!Number.isInteger(x.id)))throw Error('Invalid AniList page '+n);
  await pause(2100);return p;
 }
 throw Error('AniList retries exhausted');
}
export async function buildRated(){
 const res=await fetch('https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json',{signal:AbortSignal.timeout(30000)});
 if(!res.ok)throw Error('Fribb HTTP '+res.status);
 const mapping=await res.json();if(!Array.isArray(mapping)||!mapping.length)throw Error('Invalid mapping');
 const overrides=JSON.parse(await readFile('data/airing-mapping-overrides.json','utf8'));
 const outputs=[];
 for(const [kind,format,type,id] of [['tv','TV','series','top-rated'],['movie','MOVIE','movie','top-rated-movies']]){
  const media=[];let planned;
  for(let n=1;n<=40;n++){
   const p=await page(n,format);media.push(...p.media);
   if(new Set(media.map(a=>a.id)).size!==media.length)throw Error('Duplicate AniList results');
   planned=rankRated(media,mapping,kind,overrides);
   if(!p.pageInfo.hasNextPage|| (planned.rows.length===200&&p.media.at(-1).averageScore<planned.rows.at(-1).score))break;
  }
  if(planned.rows.length!==200)throw Error('Insufficient unique mapped '+kind+' titles; preserve previous catalogs');
  const metas=[];
  for(let i=0;i<planned.rows.length;i+=5){
   metas.push(...await Promise.all(planned.rows.slice(i,i+5).map(async row=>{
    const x=await api(kind+'/'+row.id,{language:'en-US'});
    if(x.id!==row.id||!(x.name||x.title)||!x.genres?.some(g=>g.id===16))throw Error('Invalid TMDB animation '+kind+'/'+row.id);
    return meta(x,type);
   })));
  }
  const report={generatedAt:new Date().toISOString(),source:'AniList averageScore',minimumVotes:500,scanned:media.length,output:metas.length,missing:planned.missing,ambiguous:planned.ambiguous,rows:planned.rows.map((x,i)=>({...x,rank:i+1,tmdbTitle:metas[i].name}))};
  outputs.push(['catalog/'+type+'/'+id+'.json',{metas}],['reports/'+id+'-report.json',report]);
  console.log(JSON.stringify({id,output:report.output,scanned:report.scanned,missing:report.missing.length,ambiguous:report.ambiguous.length,top10:report.rows.slice(0,10)},null,2));
 }
 for(const [path,value] of outputs){await mkdir(path.slice(0,path.lastIndexOf('/')),{recursive:true});await writeFile(path,JSON.stringify(value,null,2)+'\n')}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await buildRated();
