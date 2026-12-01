import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSessionCache} from '../plugins/zcode-native-meter/lib/session-cache.mjs';
import {periodStart} from '../plugins/zcode-native-meter/lib/usage.mjs';
import {createQuotaReader} from '../plugins/zcode-native-meter/lib/quota.mjs';
import {status} from '../plugins/zcode-native-meter/lib/format.mjs';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('same session and period coalesce, distinct periods do not, forced cache refresh',async()=>{
  let now=100,calls=0;const c=createSessionCache({clock:()=>now,periodStart});c.update(['a']);
  const d=deferred(),load=()=>{calls++;return d.promise;};
  const a=c.read('a','today',load),b=c.read('a','today',load,{force:true});
  assert.equal(a,b);assert.deepEqual(await c.read('a','week',()=>({input:2})),{input:2});d.resolve({input:1});await a;
  assert.deepEqual(await c.read('a','today',()=>{throw Error('cache missed')}),{input:1});assert.equal(calls,1);
  assert.deepEqual(await c.read('a','today',()=>({input:3}),{force:true}),{input:3});
});
test('close and reopen same session, and invalidation, discard previous cache publications',async()=>{
  const c=createSessionCache({periodStart});c.update(['a']);const oldToken=c.token('a'),d=deferred();
  const old=c.read('a','today',()=>d.promise);c.update([]);c.update(['a']);assert.equal(c.current('a',oldToken),false);
  await c.read('a','today',()=>({input:2}));d.resolve({input:1});await old;
  assert.equal((await c.read('a','today',()=>({input:999}))).input,2);
  const e=deferred(),stale=c.read('a','today',()=>e.promise,{force:true});c.invalidate('a');
  await c.read('a','today',()=>({input:4}));e.resolve({input:3});await stale;
  assert.equal((await c.read('a','today',()=>({input:999}))).input,4);
});
test('cross midnight and error results are not cached',async()=>{
  let now=new Date(2026,11,1,23,59,59).getTime(),calls=0;
  const c=createSessionCache({clock:()=>now,periodStart});c.update(['a']);
  const read=()=>c.read('a','today',()=>({input:++calls}));
  assert.equal((await read()).input,1);now+=2000;assert.equal((await read()).input,2);
  c.invalidate('a');await c.read('a','today',()=>({error:'busy'}));assert.equal((await read()).input,3);
});
test('expired independent quota is hidden from statusbar before next network refresh',async()=>{
  let now=100;const q=createQuotaReader({clock:()=>now,env:{ZCODE_METER_QUOTA_SITE:'cn',ZCODE_METER_CODING_KEY:'test'},fetcher:async()=>({ok:true,json:async()=>({code:200,data:{limits:[{type:'TOKENS_LIMIT',unit:3,number:5,percentage:20}]}})})});
  await q.refresh();assert.equal(status({},null,q.get(),'quota').text,'5h 80.0%');
  now+=120000;assert.equal(q.get().stale,true);assert.equal(q.get().errorCode,'expired');assert.equal(status({},null,q.get(),'quota').text,'5h —');
});
