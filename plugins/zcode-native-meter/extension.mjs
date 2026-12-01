import { status } from './lib/format.mjs';
import { readSettings,savePreferences } from './lib/settings.mjs';
import { createQuotaReader,selectQuotaConfig,quotaConfigSummary,quotaModes } from './lib/quota.mjs';
import { createContextReader,applyNativeContext } from './lib/native-context.mjs';
import { bounded } from './lib/timeout.mjs';
import { createSessionCache } from './lib/session-cache.mjs';
export async function activate(ctx){
  // Do not use legacy environment credentials before the host has resolved its saved choice.
  let quotaOptions={quota_mode:'disabled'};
  const quota=createQuotaReader({getConfig:()=>selectQuotaConfig(quotaOptions)});
  const native=createContextReader(typeof ctx.context?.get==='function'?input=>ctx.context.get(input):null,{onUpdate:sid=>{if(visible.has(sid))show(sid);}});
  const samples=new Map(),rates=new Map(),times=new Map(),refreshing=new Map(),forceAgain=new Set();
  const cache=createSessionCache({periodStart:(period,now)=>{if(period==='all')return null;const d=new Date(now);d.setHours(0,0,0,0);if(period==='week')d.setDate(d.getDate()-(d.getDay()+6)%7);if(period==='month')d.setDate(1);return d.getTime();}});
  let archiveSync=null,archiveCache=null;
  let visible=new Set(),settings=readSettings(),settingsRevision=0,quotaSettingsState='unknown',workbenchRevision=0;
  const periods=new Set(['today','week','month','all']);
  const usage=async (sid,period='today',details=false)=>{
    try{const {snapshot}=await import('./lib/usage.mjs');return snapshot(sid,{settings,period,details,light:!details});}
    catch{return {sessionId:sid,error:'node:sqlite 不可用或数据库读取失败'};}
  };
  const merged=(sid,data=samples.get(sid))=>applyNativeContext(data,native.current(sid),settings);
  function show(sid){try{const result=ctx.slots.update('meter',status(merged(sid),rates.get(sid),quota.get(),settings.statusMode,settings.statusFields),sid?{sessionId:sid}:'app');if(result?.catch)void result.catch(()=>{});}catch{}}
  async function updateContext(sid){if(!sid||!visible.has(sid))return;await native.refresh(sid);if(visible.has(sid))show(sid);}
  async function refresh(sid,force=false){
    if(!sid||!visible.has(sid))return;
    if(force)cache.invalidate(sid);
    if(refreshing.has(sid)){if(force)forceAgain.add(sid);return refreshing.get(sid);}
    if(!force&&Date.now()-(times.get(sid)??0)<5000){show(sid);return;}
    times.set(sid,Date.now());
    const token=cache.token(sid);
    const job=usage(sid).then(data=>{if(cache.current(sid,token)&&refreshing.get(sid)===job){samples.set(sid,data);show(sid);}}).finally(()=>{
      if(refreshing.get(sid)!==job)return;
      refreshing.delete(sid);
      if(forceAgain.delete(sid)&&cache.current(sid,token))void refresh(sid,true);
    });
    refreshing.set(sid,job);return job;
  }
  async function syncQuota(){const task=quota.refresh();for(const sid of visible)show(sid);await task;for(const sid of visible)show(sid);}
  function setQuotaOptions(values){quotaOptions=values&&typeof values==='object'?{quota_mode:values.quota_mode,quota_key:values.quota_key}:null;void syncQuota();}
  async function loadQuotaOptions(){
    if(typeof ctx.settings?.get!=='function'){quotaSettingsState='unsupported';setQuotaOptions(null);return;}
    const rev=++settingsRevision;
    try{const result=await bounded(()=>ctx.settings.get());if(rev===settingsRevision){quotaSettingsState='ready';setQuotaOptions(result?.values);}}
    catch{if(rev===settingsRevision){quotaSettingsState='error';setQuotaOptions({quota_mode:'disabled'});}}
  }
  async function updateVisible(sessions){
    const previous=visible;visible=new Set((Array.isArray(sessions)?sessions:[]).map(s=>s?.sessionId).filter(Boolean));
    cache.update(visible);
    for(const sid of previous)if(!visible.has(sid)){samples.delete(sid);rates.delete(sid);times.delete(sid);native.forget(sid);refreshing.delete(sid);forceAgain.delete(sid);}
    await Promise.all([...visible].map(sid=>refresh(sid)));
    for(const sid of visible)void updateContext(sid);
    void syncQuota();
  }
  ctx.views.register('meter',{entry:'./dashboard/index.html',tools:{
    snapshot:{async run(input,{view}){
      const sid=view.sessionId,period=periods.has(input?.period)?input.period:'today';
      const token=cache.token(sid),generation=token?.generation;
      let data=await cache.read(sid,period,()=>usage(sid,period,true),{force:input?.force===true});
      // Never promote an outdated detail result to the live bottom bar.
      if(cache.current(sid,token)&&token.generation===generation){
        const existing=samples.get(sid);
        if(!data?.error&&(!existing||existing.error||data.sampledAt>=existing.sampledAt)){samples.set(sid,data);times.set(sid,Date.now());}
        await updateContext(sid);
      }
      if(token&&(!cache.current(sid,token)||token.generation!==generation))data={sessionId:sid,error:'会话或统计数据已变更，请刷新',sampledAt:Date.now()};
      void syncQuota();
      let archive={state:'empty'};try{if(!input?.force&&archiveCache&&Date.now()-archiveCache.at<30000)archive=archiveCache.data;else{const mod=await import('./lib/archive.mjs');archive=mod.archiveSummary();archiveCache={data:archive,at:Date.now()};}}catch{archive={state:'error'};}
      const validScope=!token||cache.current(sid,token)&&token.generation===generation;
      if(!validScope)data={sessionId:sid,error:'会话或统计数据已变更，请刷新',sampledAt:Date.now()};
      return {archive,usage:(validScope?merged(sid,data):data)??{error:'请从当前会话底栏打开'},rate:validScope?(rates.get(sid)??null):null,quota:quota.get(),quotaConfig:quotaConfigSummary(selectQuotaConfig(quotaOptions)),diagnostics:{quotaSettings:quotaSettingsState,nativeContext:typeof ctx.context?.get!=='function'?'unsupported':native.current(sid)?'ready':'unavailable',database:data?.error?'error':'ready'},preferences:{mode:settings.statusMode??'compact',fields:settings.statusFields??['speed','cache'],exact:settings.exact===true},capabilities:{nativeContext:typeof ctx.context?.get==='function',nativeSettings:typeof ctx.settings?.get==='function',updateSettings:typeof ctx.settings?.update==='function'}};
    }},
    syncArchive:{async run(input){if(input?.confirm!==true)return {ok:false,message:'请先确认本地历史保留'};try{if(!archiveSync){const mod=await import('./lib/archive-job.mjs');archiveSync??=mod.createArchiveJob();}const result=await archiveSync();archiveCache=null;return result;}catch{return {ok:false,message:'宿主不支持归档工作线程；请使用 CLI'};}}},
    setQuotaMode:{async run(input){
      if(!quotaModes.includes(input?.mode))return {ok:false,reason:'invalid-mode'};
      if(typeof ctx.settings?.update!=='function'||typeof ctx.settings?.get!=='function')return {ok:false,reason:'unsupported'};
      try{
        await bounded(()=>ctx.settings.update({values:{quota_mode:input.mode}}));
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
      settings=savePreferences(input,data?.context?.modelKey);cache.invalidateAll();
      for(const id of visible)await refresh(id,true);
      return {ok:true};
    }}
  }});
  ctx.commands.register('open-meter',({scope})=>ctx.views.open('meter',scope.kind==='session'?{sessionId:scope.sessionId}:scope.kind==='workspace'?{workspace:scope.workspace}:'app'));
  show(null);
  ctx.workbench.onDidChange(({sessions})=>{workbenchRevision++;void updateVisible(sessions).catch(()=>{});});
  if(typeof ctx.context?.onDidChange==='function')try{ctx.context.onDidChange(({sessionId})=>{if(visible.has(sessionId))void updateContext(sessionId);});}catch{}
  if(typeof ctx.settings?.onDidChange==='function')try{ctx.settings.onDidChange(({values})=>{settingsRevision++;quotaSettingsState='ready';setQuotaOptions(values);});}catch{}
  if(typeof ctx.models?.onDidGenerate==='function')try{ctx.models.onDidGenerate(({sessionId,phase,outputTokensPerSecond:rate,timeToFirstTokenMs})=>{
    if(!sessionId||!visible.has(sessionId))return;
    if(Number.isFinite(rate)&&rate>=0)rates.set(sessionId,{value:rate,estimated:phase==='streaming',phase,ttftMs:phase==='final'&&Number.isFinite(timeToFirstTokenMs)?timeToFirstTokenMs:null});
    else if(phase!=='streaming')rates.delete(sessionId);
    show(sessionId);
    if(phase!=='streaming'){void refresh(sessionId,true);void updateContext(sessionId);void syncQuota();}
    else void refresh(sessionId);
  });}catch{/* Optional generation events may be unavailable. */}
  // Read only this plugin's host-managed options, never ZCode account credential files.
  await loadQuotaOptions();
  try{const revision=workbenchRevision;const sessions=await bounded(()=>ctx.workbench.visibleSessions());if(revision===workbenchRevision)await updateVisible(sessions);}catch{/* Workbench events can recover after startup. */}
}
