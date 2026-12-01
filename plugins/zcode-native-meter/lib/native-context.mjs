import {bounded} from './timeout.mjs';
const count=v=>Number.isSafeInteger(v)&&v>=0;
const categoryIds=new Set(['system_prompt','meta_user_context','skills','tool_prompt','system_tool_schemas','mcp_tool_schemas','app_tool_schemas','deferred_tool_schemas','reminders','compact_summary','messages']);
export function normalizeContext(raw,sid){
  if(!raw||raw.sessionId!==sid||!['request','draft-preview'].includes(raw.phase)||!count(raw.estimatedTokens)||!raw.model?.providerId||!raw.model?.modelId)return null;
  const provider=raw.model.providerId,model=raw.model.modelId;
  if(typeof provider!=='string'||typeof model!=='string')return null;
  const reported=raw.phase==='request'&&count(raw.providerContextTokens);
  const window=count(raw.model.contextWindow)&&raw.model.contextWindow>0?raw.model.contextWindow:null;
  const categories=Array.isArray(raw.categories)?raw.categories.filter(c=>categoryIds.has(c?.id)&&count(c.tokens)).slice(0,11).map(c=>({id:c.id,tokens:c.tokens})):[];
  return {model,provider,modelKey:provider+'/'+model,window,used:reported?raw.providerContextTokens:raw.estimatedTokens,estimated:!reported,phase:raw.phase,categories,estimatedTokens:raw.estimatedTokens,measuredAt:count(raw.measuredAt)?raw.measuredAt:null};
}
export function applyNativeContext(data,native,settings={}){
  if(!native)return data;
  const base=data?.context;
  const specific=settings.contextWindows?.[native.modelKey];
  const override=count(specific)&&specific>=1024?specific:null;
  const generic=settings.contextWindows?.[native.model];
  const fallback=override??(count(generic)&&generic>=1024?generic:null)??(base?.modelKey===native.modelKey?base.window:null);
  const window=native.window??fallback??null;
  return {...data,context:{...native,window,override,pct:window>0?100*native.used/window:null,source:native.window?'native':window?'native-fallback':'native-unknown'}};
}
export function createContextReader(get,{timeoutMs=3000,onUpdate=()=>{},minIntervalMs=250}={}){
  const entries=new Map();
  function current(sid){return entries.get(sid)?.value??null;}
  function forget(sid){entries.delete(sid);}
  function refresh(sid){
    if(!sid||typeof get!=='function')return Promise.resolve(null);
    let e=entries.get(sid);
    if(!e){e={value:null,pending:null,dirty:false,lastStarted:-Infinity};entries.set(sid,e);}
    if(e.pending){e.dirty=true;return e.pending;}
    let failed=false;
    const task=(async()=>{
      const delay=Math.max(0,minIntervalMs-(Date.now()-e.lastStarted));
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      if(entries.get(sid)!==e)return null;
      e.lastStarted=Date.now();e.dirty=false;
      try{
        const raw=await bounded(()=>get({sessionId:sid}),timeoutMs);
        if(entries.get(sid)!==e)return null;
        e.value=normalizeContext(raw,sid);
      }catch{
        if(entries.get(sid)!==e)return null;
        failed=true;e.value=null;
      }
      try{onUpdate(sid,e.value);}catch{}
      return e.value;
    })().finally(()=>{
      e.pending=null;
      // At most one request and one coalesced trailing refresh per session.
      // A timed-out request never causes an immediate retry loop.
      if(!failed&&e.dirty&&entries.get(sid)===e){e.dirty=false;void refresh(sid);}
    });
    e.pending=task;return task;
  }
  return {current,forget,refresh};
}
