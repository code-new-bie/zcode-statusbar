import { status } from './lib/format.mjs';
import { createQuotaReader } from './lib/quota.mjs';
export async function activate(ctx){
  const quota=createQuotaReader(), samples=new Map(), rates=new Map(), times=new Map();
  let visible=new Set();
  const usage=async sid=>{
    try{const {snapshot}=await import('./lib/usage.mjs');return snapshot(sid);}
    catch{return {sessionId:sid,error:'node:sqlite 不可用或数据库读取失败'};}
  };
  function show(sid){ctx.slots.update('meter',status(samples.get(sid),rates.get(sid),quota.get()),sid?{sessionId:sid}:'app');}
  async function refresh(sid,force=false){
    if(!sid)return;
    if(!force&&Date.now()-(times.get(sid)??0)<2500){show(sid);return;}
    times.set(sid,Date.now());
    samples.set(sid,await usage(sid)); show(sid);
  }
  async function syncQuota(){await quota.refresh();for(const sid of visible)show(sid);}
  async function updateVisible(sessions){
    visible=new Set(sessions.map(s=>s.sessionId).filter(Boolean));
    for(const sid of samples.keys())if(!visible.has(sid)){samples.delete(sid);rates.delete(sid);times.delete(sid);}
    await Promise.all([...visible].map(sid=>refresh(sid)));void syncQuota();
  }
  ctx.views.register('meter',{entry:'./dashboard/index.html',tools:{snapshot:{async run(_,{view}){
    const sid=view.sessionId;await refresh(sid,true);await quota.refresh();if(sid)show(sid);
    return {usage:samples.get(sid)??{error:'请从当前会话底栏打开'},rate:rates.get(sid)??null,quota:quota.get()};
  }}}});
  ctx.commands.register('open-meter',({scope})=>ctx.views.open('meter',scope.kind==='session'?{sessionId:scope.sessionId}:scope.kind==='workspace'?{workspace:scope.workspace}:'app'));
  show(null);
  ctx.workbench.onDidChange(({sessions})=>updateVisible(sessions));
  ctx.models.onDidGenerate(({sessionId,phase,outputTokensPerSecond:rate})=>{
    if(!sessionId||!visible.has(sessionId))return;
    if(Number.isFinite(rate)&&rate>0)rates.set(sessionId,{value:rate,estimated:phase==='streaming'});
    else if(phase!=='streaming')rates.delete(sessionId);
    show(sessionId);
    if(phase!=='streaming'){void refresh(sessionId,true);void syncQuota();}
    else void refresh(sessionId);
  });
  await updateVisible(await ctx.workbench.visibleSessions());
}
