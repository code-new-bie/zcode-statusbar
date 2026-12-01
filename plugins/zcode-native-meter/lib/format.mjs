import {fieldsForMode} from './status-fields.mjs';
export const compact=v=>{
  if(!Number.isFinite(v))return '—';
  for(const [scale,suffix] of [[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']]){
    if(Math.abs(v)>=scale)return Number((v/scale).toFixed(2))+suffix;
  }
  return String(v);
};
export const percent=v=>Number.isFinite(v)?v.toFixed(1)+'%':'—';
export function status(data,rate,quota,mode='compact',fields){
  const live=Number.isFinite(rate?.value)&&rate.estimated;
  const exactRate=rate?.phase==='final'&&Number.isFinite(rate?.value);
  const value=Number.isFinite(rate?.value)?rate.value:data?.latest?.outputRate;
  const speed=Number.isFinite(value)?`${exactRate?'':'≈'}${Math.round(value)}t/s`:'—t/s';
  const total=data?.family?.input!=null&&data?.family?.output!=null?compact(data.family.input+data.family.output):'—';
  const cache=percent(data?.family?.cachePct), context=percent(data?.context?.pct);
  const quotaPct=value=>quota?.stale?'—':percent(value);
  const quotaPrefix=quota?.manual?'UI ':'';
  const labels={speed,cache,total:'Σ'+total,context:'Ctx'+(data?.context?.estimated===false?'':'≈')+context,quota:quotaPrefix+'5h '+quotaPct(quota?.hours5?.remainingPct),weekly:quotaPrefix+'7d '+quotaPct(quota?.weekly?.remainingPct),agents:'A'+(data?.agentCount??'—'),ttft:Number.isFinite(rate?.ttftMs??data?.latest?.ttftMs)?((rate?.ttftMs??data.latest.ttftMs)/1000).toFixed(2)+'s':'—s'};
  const text=fieldsForMode(mode,fields).map(f=>labels[f]).join(' · ');
  const tooltip=[`${live?'实时生成':'上次生成'}：${Number.isFinite(value)?value.toFixed(1)+' t/s':'—'}`,data?.error?'用量不可用':`会话树累计 ${total}（输入 ${compact(data?.family?.input)} / 输出 ${compact(data?.family?.output)}）`,`缓存 ${cache} · 子会话 ${data?.agentCount??'—'}`,`上下文${data?.context?.estimated===false?'':'估算'} ${context} · ${quotaPrefix}5h ${quotaPct(quota?.hours5?.remainingPct)} · 周 ${quotaPct(quota?.weekly?.remainingPct)}`,quota?.manual?'UI 手动快照，账号未校验':'点击查看详细数据'].join('\n');
  return {text,tooltip:tooltip.slice(0,200)};
}
