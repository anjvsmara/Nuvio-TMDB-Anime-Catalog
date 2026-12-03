import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {watchdog} from '../worker/index.js';

test('failed Airing check does not prevent a due seasonal dispatch', async t => {
  const calls=[];
  t.mock.method(globalThis,'fetch',async (input,options)=>{
    const path=new URL(input).pathname;
    calls.push([options?.method??'GET',path.split('/').at(-2)]);
    if(path.includes('/build-preview.yml/'))return new Response('',{status:503});
    if(path.endsWith('/runs'))return Response.json({workflow_runs:[]});
    assert.deepEqual(JSON.parse(options.body),{ref:'testing'});
    return new Response(null,{status:204});
  });
  await watchdog({WATCHDOG_ENABLED:'true',GITHUB_TOKEN:'fixture-only',CATALOG_BRANCH:'testing'},Date.parse('2026-12-06T19:45:00Z'));
  assert.deepEqual(calls,[['GET','build-preview.yml'],['GET','build-seasonal-preview.yml'],['POST','build-seasonal-preview.yml']]);
});

test('all failed checks remain visible and all due jobs are attempted', async t=>{
  const calls=[];
  t.mock.method(globalThis,'fetch',async input=>{
    calls.push(new URL(input).pathname.split('/').at(-2));
    return new Response('',{status:503});
  });
  await assert.rejects(watchdog({WATCHDOG_ENABLED:'true',GITHUB_TOKEN:'fixture-only',CATALOG_BRANCH:'testing'},Date.parse('2026-12-06T19:45:00Z')),AggregateError);
  assert.equal(calls.length,4);
});

test('upstream errors are JSON and never cached',async t=>{
  const cases=['network','body','invalid','http'];
  t.mock.method(globalThis,'fetch',async ()=>{
    const kind=cases.shift();
    if(kind==='network')throw new TypeError('fixture network');
    if(kind==='body')return new Response(new ReadableStream({start(c){c.error(new Error('fixture body'))}}));
    if(kind==='invalid')return new Response('invalid json');
    return new Response('',{status:503});
  });
  const original=globalThis.caches;
  globalThis.caches={default:{match:async()=>undefined}};
  t.after(()=>{if(original===undefined)delete globalThis.caches;else globalThis.caches=original});
  for(const status of [502,502,502,503]){
    const r=await worker.fetch(new Request('https://catalog.example.invalid/manifest.json'),{CATALOG_BRANCH:'testing'},{waitUntil(){assert.fail('must not cache errors')}});
    assert.equal(r.status,status);
    assert.equal(r.headers.get('Cache-Control'),'no-store');
    assert.deepEqual(await r.json(),{});
  }
});
