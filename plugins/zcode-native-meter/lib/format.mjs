export const compact=v=>{
  if(!Number.isFinite(v))return '—';
  for(const [scale,suffix] of [[1e12,'T'],[1e9,'B'],[1e6,'M'],[1e3,'K']]){
    if(Math.abs(v)>=scale)return Number((v/scale).toFixed(2))+suffix;
  }
  return String(v);
};
export const percent=v=>Number.isFinite(v)?v.toFixed(1)+'%':'—';
export function status(data,rate,quota,mode='compact'){
  const live=Number.isFinite(rate?.value)&&rate.estimated;
  const value=Number.isFinite(rate?.value)?rate.value:data?.latest?.outputRate;
  const speed=Number.isFinite(value)?`${live?'':'≈'}${Math.round(value)}t/s`:'—t/s';
  const total=data?.family?.input!=null&&data?.family?.output!=null?compact(data.family.input+data.family.output):'—';
  const cache=percent(data?.family?.cachePct), context=percent(data?.context?.pct);
  const text=mode==='usage'?`Σ${total} · ${cache}`:mode==='context'?`Ctx≈${context}`:mode==='quota'?`5h ${percent(quota?.hours5?.remainingPct)}`:mode==='speed'?speed:`${speed} · ${cache}`;
  const tooltip=[`${live?'实时生成':'上次生成'}：${Number.isFinite(value)?value.toFixed(1)+' t/s':'—'}`,data?.error?'用量不可用':`会话树累计 ${total}（输入 ${compact(data?.family?.input)} / 输出 ${compact(data?.family?.output)}）`,`缓存 ${cache} · 子会话 ${data?.agentCount??'—'}`,`上下文估算 ${context} · 5h ${percent(quota?.hours5?.remainingPct)} · 周 ${percent(quota?.weekly?.remainingPct)}`,'点击查看详细数据'].join('\n');
  return {text,tooltip:tooltip.slice(0,200)};
}
