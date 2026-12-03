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
