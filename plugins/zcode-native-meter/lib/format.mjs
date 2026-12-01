const fmt=new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1});
export const compact=v=>Number.isFinite(v)?fmt.format(v):'—';
export const percent=v=>Number.isFinite(v)?v.toFixed(1)+'%':'—';
export function status(data,rate,quota){
  const speed=Number.isFinite(rate?.value)?`${rate.estimated?'≈':''}${rate.value.toFixed(1)} t/s`:Number.isFinite(data?.latest?.outputRate)?`≈${data.latest.outputRate.toFixed(1)} t/s`:'— t/s';
  const total=data?.family?.input!=null&&data?.family?.output!=null?compact(data.family.input+data.family.output):'—';
  const parts=[speed,`Σ${total}`,`Cache ${percent(data?.family?.cachePct)}`];
  if(data?.context?.pct!=null) parts.push(`Ctx≈${percent(data.context.pct)}`);
  if(quota?.state==='ok'&&quota.hours5?.remainingPct!=null) parts.push(`5h ${percent(quota.hours5.remainingPct)}`);
  const tooltip=[data?.error?'用量不可用':`会话树累计：输入 ${compact(data?.family?.input)} / 输出 ${compact(data?.family?.output)}`,`缓存命中 ${percent(data?.family?.cachePct)} · 子会话 ${data?.agentCount??'—'}`,`上下文估算 ${percent(data?.context?.pct)} · 周剩余 ${percent(quota?.weekly?.remainingPct)}`,'点击打开统计面板'].join('\n');
  return {text:parts.join(' · '),tooltip:tooltip.slice(0,200)};
}
