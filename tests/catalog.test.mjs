import test from 'node:test';import assert from 'node:assert/strict';import {meta,seasons,seasonal,airing} from '../scripts/build.mjs';
test('TMDB metadata',()=>assert.equal(meta({id:123,name:'Anime'},'series').id,'tmdb:123'));
test('season continuation',()=>assert.equal(seasonal({seasons:[{season_number:2,air_date:'2026-10-01'}]},seasons(2026)[0]),true));
test('special excluded',()=>assert.equal(seasonal({seasons:[{season_number:0,air_date:'2026-10-01'}]},seasons(2026)[0]),false));
test('airing date and exclusions',()=>{const x={id:1,status:'Returning Series',last_episode_to_air:{air_date:'2026-12-01'}};assert.equal(airing(x,'2026-12-02'),true);assert.equal(airing(x,'2026-12-02',[1]),false);assert.equal(airing(x,'2026-11-30'),false)});
