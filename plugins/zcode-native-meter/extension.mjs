import { status } from './lib/format.mjs';
import { readSettings,savePreferences } from './lib/settings.mjs';
import { createQuotaReader } from './lib/quota.mjs';
export async function activate(ctx){
  const quota=createQuotaReader(), samples=new Map(), rates=new Map(), times=new Map();
  let visible=new Set(), settings=readSettings();
  const periods=new Set(['today','week','month','all']);
  const usage=async (sid,period='today',details=false)=>{
    try{const {snapshot}=await import('./lib/usage.mjs');return snapshot(sid,{settings,period,details});}
    catch{return {sessionId:sid,error:'node:sqlite 不可用或数据库读取失败'};}
  };
  function show(sid){ctx.slots.update('meter',status(samples.get(sid),rates.get(sid),quota.get(),settings.statusMode,settings.statusFields),sid?{sessionId:sid}:'app');}
  async function refresh(sid,force=false){
    if(!sid)return;
    if(!force&&Date.now()-(times.get(sid)??0)<2500){show(sid);return;}
    times.set(sid,Date.now());
    const data=await usage(sid);
    if(visible.has(sid)){samples.set(sid,data);show(sid);}
  }
  async function syncQuota(){await quota.refresh();for(const sid of visible)show(sid);}
  async function updateVisible(sessions){
    visible=new Set(sessions.map(s=>s.sessionId).filter(Boolean));
    for(const sid of samples.keys())if(!visible.has(sid)){samples.delete(sid);rates.delete(sid);times.delete(sid);}
    await Promise.all([...visible].map(sid=>refresh(sid)));void syncQuota();
  }
  ctx.views.register('meter',{entry:'./dashboard/index.html',tools:{
    snapshot:{async run(input,{view}){
      const sid=view.sessionId, period=periods.has(input?.period)?input.period:'today';
      const data=await usage(sid,period,true);
      if(sid&&visible.has(sid)){samples.set(sid,data);times.set(sid,Date.now());show(sid);}
      void syncQuota();
      return {usage:data??{error:'请从当前会话底栏打开'},rate:rates.get(sid)??null,quota:quota.get(),preferences:{mode:settings.statusMode??'compact',fields:settings.statusFields??['speed','cache'],exact:settings.exact===true}};
    }},
    savePreferences:{async run(input,{view}){
      const sid=view.sessionId;
      if(!sid)throw Error('请在会话面板内设置');
      const data=await usage(sid);
      if(input?.contextWindow!==undefined&&input.modelKey!==data.context?.modelKey)throw Error('模型已变更，请刷新后重试');
      settings=savePreferences(input,data.context?.modelKey);
      for(const id of visible)await refresh(id,true);
      return {ok:true};
    }}
  }});
  ctx.commands.register('open-meter',({scope})=>ctx.views.open('meter',scope.kind==='session'?{sessionId:scope.sessionId}:scope.kind==='workspace'?{workspace:scope.workspace}:'app'));
  show(null);
  ctx.workbench.onDidChange(({sessions})=>updateVisible(sessions));
  ctx.models.onDidGenerate(({sessionId,phase,outputTokensPerSecond:rate})=>{
    if(!sessionId||!visible.has(sessionId))return;
    if(Number.isFinite(rate)&&rate>0)rates.set(sessionId,{value:rate,estimated:phase==='streaming'});
    else if(phase!=='streaming'){const last=rates.get(sessionId);if(last)rates.set(sessionId,{...last,estimated:false});}
    show(sessionId);
    if(phase!=='streaming'){void refresh(sessionId,true);void syncQuota();}
    else void refresh(sessionId);
  });
  await updateVisible(await ctx.workbench.visibleSessions());
}
