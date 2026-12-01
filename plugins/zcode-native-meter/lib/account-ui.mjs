import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {win32} from 'node:path';

export const ACCOUNT_UI_TTL_MS=90000;
export const accountUiScript=fileURLToPath(new URL('../scripts/read-account-quota.ps1',import.meta.url));
const runFile=promisify(execFile);
const allowedErrors=new Set(['wrong-window','not-found','ambiguous','unavailable','unsupported','timeout','invalid-response']);
const pct=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100;
export function normalizeAccountUi(value,now=Date.now()){
  if(value?.state!=='ready')return {state:'error',reason:allowedErrors.has(value?.reason)?value.reason:'invalid-response'};
  if(!pct(value.hours5)||!pct(value.weekly))return {state:'error',reason:'invalid-response'};
  return {state:'ready',source:'account-ui',manual:true,identityVerified:false,scope:['personal','team'].includes(value.scope)?value.scope:'unknown',hours5:{remainingPct:value.hours5},weekly:{remainingPct:value.weekly},toolCalls:pct(value.toolCalls)?{remainingPct:value.toolCalls}:null,mcp:pct(value.mcp)?{remainingPct:value.mcp}:null,capturedAt:now,expiresAt:now+ACCOUNT_UI_TTL_MS};
}
export function accountUiForStatus(snapshot,now=Date.now()){
  if(snapshot?.state!=='ready'||now>=snapshot.expiresAt)return null;
  return {state:'ok',source:'account-ui',manual:true,hours5:snapshot.hours5,weekly:snapshot.weekly};
}
export async function readAccountUi({platform=process.platform,run=runFile,clock=Date.now,systemRoot=process.env.SystemRoot||'C:\\Windows'}={}){
  if(platform!=='win32')return {state:'error',reason:'unsupported'};
  // Only a fixed script and fixed args. Never accept a command, path or window title from the page.
  try{
    const exe=win32.join(systemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const {stdout}=await run(exe,['-NoLogo','-NoProfile','-NonInteractive','-File',accountUiScript,'-DelaySeconds','4'],{windowsHide:true,timeout:15000,maxBuffer:8192,encoding:'utf8'});
    return normalizeAccountUi(JSON.parse(String(stdout).trim()),clock());
  }catch(e){return {state:'error',reason:e?.killed?'timeout':'unavailable'};}
}
