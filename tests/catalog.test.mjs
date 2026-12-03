import test from 'node:test';import assert from 'node:assert/strict';import {meta,seasons,seasonal,airing} from '../scripts/build.mjs';
test('TMDB metadata',()=>assert.equal(meta({id:123,name:'Anime'},'series').id,'tmdb:123'));
test('season continuation',()=>assert.equal(seasonal({seasons:[{season_number:2,air_date:'2026-10-01'}]},seasons(2026)[0]),true));
test('special excluded',()=>assert.equal(seasonal({seasons:[{season_number:0,air_date:'2026-10-01'}]},seasons(2026)[0]),false));
test('airing date and exclusions',()=>{const x={id:1,status:'Returning Series',last_episode_to_air:{air_date:'2026-12-01'}};assert.equal(airing(x,'2026-12-02'),true);assert.equal(airing(x,'2026-12-02',[1]),false);assert.equal(airing(x,'2026-11-30'),false)});

import {plan} from '../scripts/build-airing.mjs';
test('AniList schedule independent of TMDB dates; dedup and exclusions',()=>{const a=[1,2,3,4,5].map(id=>({id}));const m=[[1,10],[2,10],[3,20],[4,30],[5,40],[5,41]].map(([anilist_id,tv])=>({anilist_id,themoviedb_id:{tv}}));const e=[{mediaId:1,episode:1,airingAt:50},{mediaId:2,episode:2,airingAt:90},{mediaId:3,episode:1,airingAt:110},{mediaId:4,episode:1,airingAt:99}];const p=plan(a,m,e,[30],100);assert.deepEqual(p.rows.map(x=>[x.id,x.airingAt]),[[10,90],[20,0]]);assert.equal(p.ambiguous.length,1)});
test('cache preserves previous episode',()=>{const p=plan([{id:1}],[{anilist_id:1,themoviedb_id:{tv:10}}],[],[],100,{1:{episode:2,airingAt:80}});assert.equal(p.rows[0].airingAt,80)});

test('manual mapping overrides conflicting upstream and AniList exclusions precede mapping',()=>{const p=plan([{id:1},{id:2},{id:3}],[{anilist_id:1,themoviedb_id:{tv:10}},{anilist_id:1,themoviedb_id:{tv:11}}],[],[],100,{}, {overrides:{1:20},excludedAniList:[2]});assert.deepEqual(p.rows.map(x=>x.id),[20]);assert.deepEqual(p.skippedAniList,[2]);assert.deepEqual(p.missing.map(x=>x.anilistId),[3]);assert.equal(p.ambiguous.length,0)});

import {rankPopular} from '../scripts/build-popular.mjs';
test('popular uses AniList counts, deduplicates TMDB series and skips ambiguous mapping',()=>{const media=[{id:1,popularity:100},{id:2,popularity:500},{id:3,popularity:300},{id:4,popularity:400},{id:5,popularity:200}];const mappings=[[1,10],[2,20],[3,20],[4,30],[4,31]].map(([anilist_id,tv])=>({anilist_id,themoviedb_id:{tv}}));const p=rankPopular(media,mappings,{},3);assert.deepEqual(p.rows.map(x=>x.id),[20,10]);assert.equal(p.ambiguous.length,1);assert.equal(p.missing.length,1);assert.deepEqual(rankPopular(media,mappings,{4:30},2).rows.map(x=>x.id),[20,30])});

import {rankRated} from '../scripts/build-rated.mjs';
test('rated sorts score then votes, filters small samples and separates movie IDs',()=>{const a=(id,averageScore,votes)=>({id,averageScore,popularity:100,stats:{scoreDistribution:[{score:90,amount:votes}]}});const media=[a(1,90,500),a(2,95,100),a(3,90,900),a(4,89,700),a(5,88,800)];const m=[{anilist_id:1,themovedb_id:{tv:1},themoviedb_id:{tv:10,movie:100}},{anilist_id:2,themoviedb_id:{tv:20,movie:200}},{anilist_id:3,themoviedb_id:{tv:10,movie:300}},{anilist_id:4,themoviedb_id:{tv:40}},{anilist_id:5,themoviedb_id:{movie:500}}];assert.deepEqual(rankRated(media,m,'tv').rows.map(x=>x.id),[10,40]);assert.equal(rankRated(media,m,'tv').rows[0].anilistId,3);assert.deepEqual(rankRated(media,m,'movie',{3:999}).rows.map(x=>x.id),[300,100,500])});

import {rankSeasonal} from '../scripts/build-seasonal.mjs';
test('seasonal retains membership, ranks matched popularity and keeps unmatched order',()=>{const existing=[10,20,30,40].map(id=>({id:'tmdb:'+id,name:String(id)}));const media=[{id:1,popularity:100},{id:2,popularity:900},{id:3,popularity:9999}];const m=[[1,10],[2,30],[3,99]].map(([anilist_id,tv])=>({anilist_id,themoviedb_id:{tv}}));const p=rankSeasonal(existing,media,m);assert.deepEqual(p.metas.map(x=>x.id),['tmdb:30','tmdb:10','tmdb:20','tmdb:40']);assert.equal(p.matched,2)});
