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
export function createContextReader(get){
  const entries=new Map();
  function state(sid){return entries.get(sid);}
  function current(sid){return state(sid)?.value??null;}
  function forget(sid){entries.delete(sid);}
  async function refresh(sid){
    if(!sid||typeof get!=='function')return null;
    let e=entries.get(sid);
    if(!e){e={value:null,pending:null,dirty:false};entries.set(sid,e);}
    if(e.pending){e.dirty=true;return e.pending;}
    e.pending=(async()=>{
      do{
        e.dirty=false;
        try{const raw=await get({sessionId:sid});if(entries.get(sid)!==e)return null;e.value=normalizeContext(raw,sid);}
        catch{if(entries.get(sid)!==e)return null;e.value=null;}
      }while(e.dirty&&entries.get(sid)===e);
      return e.value;
    })();
    try{return await e.pending;}finally{e.pending=null;}
  }
  return {current,forget,refresh};
}
