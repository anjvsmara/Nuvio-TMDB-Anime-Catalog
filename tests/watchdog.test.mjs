import test from 'node:test';
import assert from 'node:assert/strict';
import {dueSlot,shouldDispatch} from '../worker/index.js';
test('airing slots align to WIB midnight and every three hours',()=>{assert.equal(new Date(dueSlot({hours:3},Date.parse('2026-12-03T17:16:00Z'))).toISOString(),'2026-12-03T17:00:00.000Z')});
test('weekly slots cross UTC Sunday to WIB Monday',()=>{assert.equal(new Date(dueSlot({weeklyHour:18,weeklyMinute:30},Date.parse('2026-12-06T18:45:00Z'))).toISOString(),'2026-12-06T18:30:00.000Z')});
test('watchdog grace, active, success, cooldown, retry',()=>{const slot=Date.parse('2026-12-03T17:00:00Z'),now=slot+45*60000,run=(status,conclusion,updated=slot)=>({status,conclusion,created_at:new Date(slot).toISOString(),updated_at:new Date(updated).toISOString()});assert.equal(shouldDispatch([],slot,slot+5*60000),false);assert.equal(shouldDispatch([],slot,now),true);assert.equal(shouldDispatch([run('queued',null)],slot,now),false);assert.equal(shouldDispatch([run('completed','success')],slot,now),false);assert.equal(shouldDispatch([run('completed','failure',now-60000)],slot,now),false);assert.equal(shouldDispatch([run('completed','failure')],slot,now),true)});
