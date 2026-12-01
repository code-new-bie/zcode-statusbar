import { status } from './lib/format.mjs';
import { readSettings,savePreferences } from './lib/settings.mjs';
import { createQuotaReader,selectQuotaConfig,quotaConfigSummary,quotaModes } from './lib/quota.mjs';
import { createContextReader,applyNativeContext } from './lib/native-context.mjs';
import { readAccountUi,accountUiForStatus } from './lib/account-ui.mjs';
export async function activate(ctx){
  let quotaOptions=null;
  const quota=createQuotaReader({getConfig:()=>selectQuotaConfig(quotaOptions)});
  const native=createContextReader(typeof ctx.context?.get==='function'?input=>ctx.context.get(input):null);
  const samples=new Map(),rates=new Map(),times=new Map(),accountUi=new Map(),accountTimers=new Map();
  let accountCaptureBusy=false,accountCaptureRevision=0;
  let visible=new Set(),settings=readSettings(),settingsRevision=0,quotaSettingsState='unknown';
  const periods=new Set(['today','week','month','all']);
  const usage=async (sid,period='today',details=false)=>{
    try{const {snapshot}=await import('./lib/usage.mjs');return snapshot(sid,{settings,period,details});}
    catch{return {sessionId:sid,error:'node:sqlite 不可用或数据库读取失败'};}
  };
  const merged=(sid,data=samples.get(sid))=>applyNativeContext(data,native.current(sid),settings);
  const accountProvider=(sid,data)=>{const d=merged(sid,data);const provider=d?.context?.provider??d?.latest?.provider;return typeof provider==='string'&&provider.startsWith('account:')?provider:null;};
  const isAccountMode=()=>selectQuotaConfig(quotaOptions).mode==='account';
  function dropAccountUi(sid){accountUi.delete(sid);clearTimeout(accountTimers.get(sid));accountTimers.delete(sid);}
  function currentAccountUi(sid){const entry=accountUi.get(sid);if(!entry||!isAccountMode()||!visible.has(sid)||entry.provider!==accountProvider(sid)||Date.now()>=entry.value.expiresAt){if(entry)dropAccountUi(sid);return null;}return entry.value;}
  function show(sid){const displayQuota=isAccountMode()?(accountUiForStatus(currentAccountUi(sid))??{state:'disabled',source:'account'}):quota.get();ctx.slots.update('meter',status(merged(sid),rates.get(sid),displayQuota,settings.statusMode,settings.statusFields),sid?{sessionId:sid}:'app');}
  async function updateContext(sid){if(!sid||!visible.has(sid))return;await native.refresh(sid);if(visible.has(sid))show(sid);}
  async function refresh(sid,force=false){
    if(!sid)return;
    if(!force&&Date.now()-(times.get(sid)??0)<2500){show(sid);return;}
    times.set(sid,Date.now());
    const data=await usage(sid);
    if(visible.has(sid)){samples.set(sid,data);show(sid);}
  }
  async function syncQuota(){const task=quota.refresh();for(const sid of visible)show(sid);await task;for(const sid of visible)show(sid);}
  function setQuotaOptions(values){const before=isAccountMode();quotaOptions=values&&typeof values==='object'?{quota_mode:values.quota_mode,quota_key:values.quota_key}:null;if(before!==isAccountMode()){accountCaptureRevision++;for(const sid of accountUi.keys())dropAccountUi(sid);}void syncQuota();}
  async function loadQuotaOptions(){
    if(typeof ctx.settings?.get!=='function'){quotaSettingsState='unsupported';return;}
    const rev=++settingsRevision;
    try{const result=await ctx.settings.get();if(rev===settingsRevision){quotaSettingsState='ready';setQuotaOptions(result?.values);}}
    catch{if(rev===settingsRevision){quotaSettingsState='error';setQuotaOptions(null);}}
  }
  async function updateVisible(sessions){
    const previous=visible;visible=new Set(sessions.map(s=>s.sessionId).filter(Boolean));
    for(const sid of previous)if(!visible.has(sid)){samples.delete(sid);rates.delete(sid);times.delete(sid);native.forget(sid);dropAccountUi(sid);accountCaptureRevision++;}
    await Promise.all([...visible].map(sid=>refresh(sid)));
    for(const sid of visible)void updateContext(sid);
    void syncQuota();
  }
  ctx.views.register('meter',{entry:'./dashboard/index.html',tools:{
    snapshot:{async run(input,{view}){
      const sid=view.sessionId,period=periods.has(input?.period)?input.period:'today';
      const data=await usage(sid,period,true);
      if(sid&&visible.has(sid)){samples.set(sid,data);times.set(sid,Date.now());await updateContext(sid);show(sid);}
      void syncQuota();
      return {usage:merged(sid,data)??{error:'请从当前会话底栏打开'},rate:rates.get(sid)??null,quota:quota.get(),accountUi:currentAccountUi(sid),quotaConfig:quotaConfigSummary(selectQuotaConfig(quotaOptions)),diagnostics:{accountQuota:'unsupported',accountProvider:accountProvider(sid,data),accountUiCapture:process.platform==='win32',quotaSettings:quotaSettingsState,nativeContext:typeof ctx.context?.get!=='function'?'unsupported':native.current(sid)?'ready':'unavailable',database:data?.error?'error':'ready'},preferences:{mode:settings.statusMode??'compact',fields:settings.statusFields??['speed','cache'],exact:settings.exact===true},capabilities:{nativeContext:typeof ctx.context?.get==='function',nativeSettings:typeof ctx.settings?.get==='function',updateSettings:typeof ctx.settings?.update==='function'}};
    }},
    captureAccountQuota:{async run(_,{view}){
      const sid=view.sessionId,provider=accountProvider(sid);
      if(!isAccountMode()||!sid||!visible.has(sid)||!provider)return {state:'error',reason:'wrong-session'};
      if(accountCaptureBusy)return {state:'error',reason:'busy'};
      accountCaptureBusy=true;const revision=++accountCaptureRevision;
      dropAccountUi(sid);show(sid);
      try{
        const value=await readAccountUi();
        if(revision!==accountCaptureRevision||!isAccountMode()||!visible.has(sid)||provider!==accountProvider(sid))return {state:'error',reason:'wrong-session'};
        if(value.state==='ready'){
          accountUi.set(sid,{provider,value});
          const timer=setTimeout(()=>{dropAccountUi(sid);if(visible.has(sid))show(sid);},Math.max(0,value.expiresAt-Date.now()));
          timer.unref?.();accountTimers.set(sid,timer);show(sid);
        }
        return value;
      }finally{accountCaptureBusy=false;}
    }},
    clearAccountQuota:{async run(_,{view}){const sid=view.sessionId;accountCaptureRevision++;dropAccountUi(sid);if(visible.has(sid))show(sid);return {ok:true};}},
    setQuotaMode:{async run(input){
      if(!quotaModes.includes(input?.mode))return {ok:false,reason:'invalid-mode'};
      if(typeof ctx.settings?.update!=='function'||typeof ctx.settings?.get!=='function')return {ok:false,reason:'unsupported'};
      try{
        await ctx.settings.update({values:{quota_mode:input.mode}});
        await loadQuotaOptions();
        if(quotaSettingsState!=='ready')return {ok:false,reason:'read-failed'};
        return {ok:selectQuotaConfig(quotaOptions).mode===input.mode,reason:selectQuotaConfig(quotaOptions).mode===input.mode?null:'not-applied'};
      }catch{return {ok:false,reason:'save-failed'};}
    }},
    savePreferences:{async run(input,{view}){
      const sid=view.sessionId;
      if(!sid)throw Error('请在会话面板内设置');
      if(visible.has(sid))await updateContext(sid);
      const data=merged(sid,await usage(sid));
      if(input?.contextWindow!==undefined&&input.modelKey!==data?.context?.modelKey)throw Error('模型已变更，请刷新后重试');
      settings=savePreferences(input,data?.context?.modelKey);
      for(const id of visible)await refresh(id,true);
      return {ok:true};
    }}
  }});
  ctx.commands.register('open-meter',({scope})=>ctx.views.open('meter',scope.kind==='session'?{sessionId:scope.sessionId}:scope.kind==='workspace'?{workspace:scope.workspace}:'app'));
  show(null);
  ctx.workbench.onDidChange(({sessions})=>updateVisible(sessions));
  if(typeof ctx.context?.onDidChange==='function')try{ctx.context.onDidChange(({sessionId})=>{if(visible.has(sessionId))void updateContext(sessionId);});}catch{}
  if(typeof ctx.settings?.onDidChange==='function')try{ctx.settings.onDidChange(({values})=>{settingsRevision++;quotaSettingsState='ready';setQuotaOptions(values);});}catch{}
  ctx.models.onDidGenerate(({sessionId,phase,outputTokensPerSecond:rate,timeToFirstTokenMs})=>{
    if(!sessionId||!visible.has(sessionId))return;
    if(Number.isFinite(rate)&&rate>=0)rates.set(sessionId,{value:rate,estimated:phase==='streaming',phase,ttftMs:phase==='final'&&Number.isFinite(timeToFirstTokenMs)?timeToFirstTokenMs:null});
    else if(phase!=='streaming')rates.delete(sessionId);
    show(sessionId);
    if(phase!=='streaming'){void refresh(sessionId,true);void updateContext(sessionId);void syncQuota();}
    else void refresh(sessionId);
  });
  // Read only this plugin's host-managed options, never ZCode account credential files.
  await loadQuotaOptions();
  await updateVisible(await ctx.workbench.visibleSessions());
}
