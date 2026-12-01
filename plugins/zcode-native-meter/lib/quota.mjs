const valid = x => typeof x==='number' && Number.isFinite(x) && x>=0;
export function parseQuota(body) {
  if (Number(body?.code)!==200 || !Array.isArray(body?.data?.limits)) throw Error('额度接口返回未知结构');
  const limits=body.data.limits;
  const lane = l => {
    if (!l) return null;
    const pct=valid(l.percentage) ? l.percentage : valid(l.currentValue)&&valid(l.usage)&&l.usage>0 ? 100*l.currentValue/l.usage:null;
    return {type:l.type,usedPct:pct===null?null:Math.min(100,pct),remainingPct:pct===null?null:Math.max(0,100-pct),remaining:valid(l.remaining)?l.remaining:null,total:valid(l.usage)?l.usage:null,resetAt:valid(l.nextResetTime)&&l.nextResetTime>0?l.nextResetTime:null};
  };
  const pick=(unit,number)=>['TOKENS_LIMIT','CREDIT_LIMIT'].map(type=>limits.find(l=>l.type===type&&l.unit===unit&&(number===undefined||l.number===number))).find(Boolean);
  const result={plan:typeof body.data.planName==='string'?body.data.planName:null,hours5:lane(pick(3,5)),weekly:lane(pick(6)),mcp:lane(limits.find(l=>l.type==='TIME_LIMIT'&&l.unit===5&&l.number===1))};
  if (!result.hours5&&!result.weekly&&!result.mcp) throw Error('未识别套餐窗口');
  return result;
}
export function createQuotaReader({env=process.env,fetcher=globalThis.fetch,clock=Date.now}={}) {
  let cached={state:'disabled'}, pending, last=-Infinity;
  const get=()=>cached;
  async function refresh(){
    const site=env.ZCODE_METER_QUOTA_SITE;
    const key=env.ZCODE_METER_CODING_KEY;
    if (!['cn','global'].includes(site)||!key) return cached={state:'disabled'};
    if (pending) return pending;
    if(clock()-last<60000) return cached;
    last=clock();
    pending=(async()=>{
      try {
        const host=site==='cn'?'https://open.bigmodel.cn':'https://api.z.ai';
        const response=await fetcher(host+'/api/monitor/usage/quota/limit',{headers:{Authorization:key,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
        if(!response.ok) throw Error('HTTP '+response.status);
        cached={state:'ok',...parseQuota(await response.json()),updatedAt:clock()};
      } catch {cached={state:'error',message:'额度查询失败；请核对套餐 Key、地区或接口可用性'};}
      finally {pending=undefined;}
      return cached;
    })();
    return pending;
  }
  return {get,refresh};
}
