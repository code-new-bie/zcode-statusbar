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
export const quotaModes=['auto','cn','global','environment','disabled'];
export function selectQuotaConfig(values,env=process.env){
  const mode=values?.quota_mode??'auto';
  // Retired account mode must stay off until the user explicitly selects another source.
  if(mode==='account'||mode==='disabled')return {site:null,key:null,source:'disabled',mode:'disabled'};
  if(mode==='cn'||mode==='global')return {site:mode,key:typeof values?.quota_key==='string'?values.quota_key.trim():null,source:'plugin',mode};
  if(mode!=='environment'&&mode!=='auto')return {site:null,key:null,source:'invalid',mode:'invalid'};
  // Auto only recognizes an explicitly configured independent environment pair.
  // Never guess a destination from the selected model or access account credentials.
  return {site:env.ZCODE_METER_QUOTA_SITE,key:env.ZCODE_METER_CODING_KEY,source:'environment',mode};
}
export function quotaConfigSummary(config){
  return {mode:quotaModes.includes(config.mode)?config.mode:config.mode==='invalid'?'invalid':'auto',site:['cn','global'].includes(config.site)?config.site:null,source:config.source,keyConfigured:typeof config.key==='string'&&config.key.trim().length>0};
}
export function quotaError(status){
  if(status===401||status===403)return 'authentication';
  if(status===429)return 'rate-limit';
  if(status>=500)return 'server';
  return 'http';
}
export function createQuotaReader({env=process.env,fetcher=globalThis.fetch,clock=Date.now,getConfig=()=>selectQuotaConfig(null,env)}={}){
  let cached={state:'disabled'},identity=null,pending=null,last=-Infinity,generation=0;
  const get=()=>cached.state==='ok'&&Number.isFinite(cached.updatedAt)&&clock()-cached.updatedAt>=120000?{...cached,stale:true,errorCode:cached.errorCode??'expired'}:cached;
  async function refresh(){
    const config=getConfig(),{site,source}=config;
    const key=typeof config.key==='string'?config.key.trim():null;
    if(!identity||identity.site!==site||identity.key!==key||identity.source!==source||identity.mode!==config.mode){
      identity={site,key,source,mode:config.mode};generation++;pending=null;last=-Infinity;cached={state:'disabled',source};
    }
    const info=quotaConfigSummary(config);
    if(!['cn','global'].includes(site)||!key)return cached={state:'disabled',...info,reason:source==='disabled'?'turned-off':source==='invalid'?'invalid-mode':!['cn','global'].includes(site)?'missing-region':'missing-key'};
    if(pending)return pending;
    if(clock()-last<60000)return cached;
    last=clock();
    const revision=generation,previous=cached.state==='ok'?cached:null;
    cached=previous?{...previous,refreshing:true}:{state:'loading',...info};
    pending=(async()=>{
      let errorCode='network',httpStatus=null;
      try{
        const host=site==='cn'?'https://open.bigmodel.cn':'https://api.z.ai';
        const response=await fetcher(host+'/api/monitor/usage/quota/limit',{headers:{Authorization:key,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
        if(!response.ok){httpStatus=Number.isInteger(response.status)&&response.status>=100&&response.status<=599?response.status:null;errorCode=quotaError(httpStatus);throw Error('http');}
        errorCode='invalid-response';
        const data=parseQuota(await response.json());
        if(revision===generation)cached={state:'ok',...info,...data,updatedAt:clock(),stale:false,refreshing:false};
      }catch(e){
        if(errorCode==='network'&&(e?.name==='TimeoutError'||e?.name==='AbortError'))errorCode='timeout';
        // Do not return raw response bodies, error messages, headers or secrets.
        if(revision===generation)cached={...(previous??{}),...info,state:previous?'ok':'error',stale:!!previous,refreshing:false,errorCode,httpStatus,failedAt:clock()};
      }finally{if(revision===generation)pending=null;}
      return cached;
    })();
    return pending;
  }
  return {get,refresh};
}
