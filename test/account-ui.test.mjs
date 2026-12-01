import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {normalizeAccountUi,accountUiForStatus,readAccountUi,accountUiScript,ACCOUNT_UI_TTL_MS} from '../plugins/zcode-native-meter/lib/account-ui.mjs';
import {status} from '../plugins/zcode-native-meter/lib/format.mjs';
test('native UI snapshot accepts only bounded percent values, strips unrelated fields and expires',()=>{
 const now=1000,v=normalizeAccountUi({state:'ready',scope:'personal',hours5:0,weekly:67.5,toolCalls:100,mcp:23,apiKey:'secret'},now);
 assert.equal(v.state,'ready');assert.equal(v.hours5.remainingPct,0);assert.equal(v.weekly.remainingPct,67.5);assert.equal(v.identityVerified,false);assert.equal(v.expiresAt,now+ACCOUNT_UI_TTL_MS);assert.ok(!JSON.stringify(v).includes('secret'));
 assert.equal(status({},null,accountUiForStatus(v,now),'quota').text,'UI 5h 0.0%');assert.equal(accountUiForStatus(v,v.expiresAt),null);
 for(const raw of [{state:'ready',hours5:101,weekly:10},{state:'ready',hours5:1},{state:'ready',hours5:'40',weekly:10},{state:'ready',hours5:1,weekly:NaN}])assert.equal(normalizeAccountUi(raw).state,'error');
});
test('capture invokes only fixed Windows script and filters errors',async()=>{
 let called=0;const run=async(exe,args,opts)=>{called++;assert.match(exe,/WindowsPowerShell\\v1\.0\\powershell\.exe$/i);assert.deepEqual(args,['-NoLogo','-NoProfile','-NonInteractive','-File',accountUiScript,'-DelaySeconds','4']);assert.equal(opts.timeout,15000);return {stdout:'{"state":"ready","hours5":80,"weekly":40,"extra":"secret"}'};};
 assert.equal((await readAccountUi({platform:'linux',run})).reason,'unsupported');assert.equal(called,0);
 const value=await readAccountUi({platform:'win32',run,clock:()=>500});assert.equal(value.state,'ready');assert.equal(value.capturedAt,500);assert.equal(called,1);assert.ok(!JSON.stringify(value).includes('secret'));
 assert.equal((await readAccountUi({platform:'win32',run:async()=>{throw Error('secret')}})).reason,'unavailable');
});
test('PowerShell parser fixtures in actual Windows PowerShell',{skip:process.platform!=='win32'},()=>{
 const output=execFileSync('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-File',accountUiScript,'-SelfTest'],{encoding:'utf8',timeout:15000});
 assert.equal(JSON.parse(output.trim()).state,'self-test-ok');
});
