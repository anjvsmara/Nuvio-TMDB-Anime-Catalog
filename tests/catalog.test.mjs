import test from 'node:test';import assert from 'node:assert/strict';import {meta,seasons,seasonal,airing} from '../scripts/build.mjs';
test('TMDB metadata',()=>assert.equal(meta({id:123,name:'Anime'},'series').id,'tmdb:123'));
test('season continuation',()=>assert.equal(seasonal({seasons:[{season_number:2,air_date:'2026-10-01'}]},seasons(2026)[0]),true));
test('special excluded',()=>assert.equal(seasonal({seasons:[{season_number:0,air_date:'2026-10-01'}]},seasons(2026)[0]),false));
test('airing date and exclusions',()=>{const x={id:1,status:'Returning Series',last_episode_to_air:{air_date:'2026-12-01'}};assert.equal(airing(x,'2026-12-02'),true);assert.equal(airing(x,'2026-12-02',[1]),false);assert.equal(airing(x,'2026-11-30'),false)});

import {rankAiring} from '../scripts/build.mjs';
const now=Date.parse('2026-12-02T12:00:00Z');
const row=(id,popularity=1)=>({id,name:'Anime '+id,popularity,last_episode_to_air:{air_date:'2026-12-02',season_number:2,episode_number:13}});
const mapping=(id,a)=>({anilist_id:a,themoviedb_id:{tv:id},season:{tmdb:2},episode_offset:{tmdb:12}});
const event=(a,episode,time)=>({mediaId:a,episode,airingAt:Date.parse(time)/1000});
test('exact schedule beats popularity',()=>{const r=rankAiring([row(1,999),row(2)],[mapping(1,10),mapping(2,20)],[event(10,1,'2026-12-02T09:00:00Z'),event(20,1,'2026-12-02T11:00:00Z')],now);assert.deepEqual(r.rows.map(x=>x.id),[2,1]);assert.equal(r.report[0].source,'anilist')});
test('future episode and missing mapping are not promoted',()=>{const r=rankAiring([row(1),row(2),row(3)],[mapping(1,10),mapping(2,20)],[event(10,1,'2026-12-02T13:00:00Z'),event(20,1,'2026-12-02T11:00:00Z')],now);assert.equal(r.rows[0].id,2);assert.equal(r.report.find(x=>x.id===1).sortTime,null);assert.equal(r.report.find(x=>x.id===3).sortTime,null)});
test('wrong season or episode cannot supply exact time',()=>{const m=mapping(1,10);m.season.tmdb=1;const r=rankAiring([row(1),row(2)],[m,mapping(2,20)],[event(10,1,'2026-12-02T09:00:00Z'),event(20,2,'2026-12-02T11:00:00Z')],now);assert.ok(r.report.every(x=>x.source!=='anilist'))});
