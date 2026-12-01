import { DatabaseSync } from 'node:sqlite';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readSettings } from './settings.mjs';
import { resolveContext,readProviderConfig } from './context.mjs';
export const dbPath = () => process.env.ZCODE_USAGE_DB || join(homedir(), '.zcode','cli','db','db.sqlite');
export const config=readSettings;
export function periodStart(period, now=Date.now()){
  const d=new Date(now); d.setHours(0,0,0,0);
  if(period==='week')d.setDate(d.getDate()-(d.getDay()+6)%7);
  if(period==='month')d.setDate(1);
  return period==='all'?null:d.getTime();
}
const num = x => typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : null;
const cacheRatio=(a,b)=>num(a)!==null&&num(b)>0&&a<=b?100*a/b:null;
const validToken=c=>`typeof(${c})='integer' AND ${c}>=0`;
const checkedSum=(c,valid=validToken(c),count='COUNT(*)')=>`CASE WHEN ${count}=COUNT(CASE WHEN ${valid} THEN 1 END) THEN SUM(${c}) ELSE NULL END`;
export function ratio(a,b) { return num(a) !== null && num(b) > 0 ? 100*a/b : null; }
const col = (db,table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(r=>r.name));
export function snapshot(sid, { path = dbPath(), settings = config(), now = Date.now(), period = 'today', readProvider = readProviderConfig, details = false, light = false } = {}) {
  if (!sid) return {error:'未选择会话', sessionId:null};
  let db;
  try {
    db = new DatabaseSync(path,{readOnly:true});
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=200; BEGIN;');
    const m = col(db,'model_usage');
    for (const c of ['session_id','input_tokens','output_tokens','status','completed_at']) if (!m.has(c)) throw new Error('不兼容的 model_usage 结构: '+c);
    const s = col(db,'session');
    const tree = ['id','parent_id'].every(c=>s.has(c));
    const cte = tree ? 'WITH RECURSIVE family(id) AS (SELECT ? UNION SELECT s.id FROM session s JOIN family f ON s.parent_id=f.id) ' : '';
    const where = tree ? 'session_id IN (SELECT id FROM family)' : 'session_id=?';
    const optional = name => m.has(name) ? name : 'NULL AS '+name;
    const sum = name => m.has(name) ? `${checkedSum(name,name==='cache_read_input_tokens'?validToken(name)+' AND '+validToken('input_tokens')+' AND '+name+'<=input_tokens':validToken(name))} AS ${name}` : `NULL AS ${name}`;
    const totals = `COUNT(*) AS requests, ${['input_tokens','output_tokens','reasoning_tokens','cache_read_input_tokens'].map(sum).join(',')}`;
    const done = "status='completed'";
    // Use the same valid-duration filter as the last-request estimate. Weighted output rate, not an average of rates.
    const performance=(prefix='')=>{
      const c=name=>prefix+name;
      const duration=`(${c('completed_at')}-${c('first_token_at')})`;
      const valid=`${duration}>=200 AND ${duration}<3600000 AND ${c('output_tokens')}>0 AND ${c('first_token_at')}>=0`;
      const speed=m.has('first_token_at')?`1000.0*SUM(CASE WHEN ${valid} THEN ${c('output_tokens')} END)/NULLIF(SUM(CASE WHEN ${valid} THEN ${duration} END),0)`:'NULL';
      const ttft=m.has('time_to_first_token_ms')?`AVG(CASE WHEN ${c('time_to_first_token_ms')}>=0 THEN ${c('time_to_first_token_ms')} END)`:'NULL';
      return `${speed} AS outputRate, ${ttft} AS avgTtftMs`;
    };
    const aggregate = (prefix,condition,...args)=>db.prepare(`${prefix}SELECT ${totals} FROM model_usage WHERE ${done} AND ${condition}`).get(...args);
    const shape = r => ({requests:r.requests,input:num(r.input_tokens)??(r.requests===0?0:null),output:num(r.output_tokens)??(r.requests===0?0:null),reasoning:num(r.reasoning_tokens),cacheRead:num(r.cache_read_input_tokens),cachePct:cacheRatio(r.cache_read_input_tokens,r.input_tokens)});
    const main = shape(aggregate('', 'session_id=?',sid));
    const family = shape(aggregate(cte,where,sid));
    const agentRows = tree && !light ? db.prepare(`${cte}SELECT f.id AS id, ${s.has('title')?'s.title':'NULL AS title'}, COUNT(m.session_id) AS requests, ${checkedSum('m.input_tokens',validToken('m.input_tokens'),'COUNT(m.session_id)')} AS input, ${checkedSum('m.output_tokens',validToken('m.output_tokens'),'COUNT(m.session_id)')} AS output, ${m.has('cache_read_input_tokens')?checkedSum('m.cache_read_input_tokens',validToken('m.cache_read_input_tokens')+' AND '+validToken('m.input_tokens')+' AND m.cache_read_input_tokens<=m.input_tokens','COUNT(m.session_id)'):'NULL'} AS cacheRead, ${m.has('reasoning_tokens')?checkedSum('m.reasoning_tokens',validToken('m.reasoning_tokens'),'COUNT(m.session_id)'):'NULL'} AS reasoning, ${performance('m.')} FROM family f LEFT JOIN session s ON s.id=f.id LEFT JOIN model_usage m ON m.session_id=f.id AND m.status='completed' WHERE f.id<>? GROUP BY f.id ORDER BY requests DESC,f.id LIMIT 100`).all(sid,sid).map(r=>({...r,cachePct:cacheRatio(r.cacheRead,r.input)})) : null;
    const agentCount = tree ? db.prepare(`${cte}SELECT COUNT(*)-1 AS n FROM family`).get(sid).n : null;
    const preferred = m.has('query_source') ? " AND query_source='main_turn'" : '';
    const fields = ['model_id','provider_id','input_tokens','output_tokens','reasoning_tokens','cache_read_input_tokens','first_token_at','completed_at','time_to_first_token_ms'].map(optional).join(',');
    const latest = filter => db.prepare(`SELECT ${fields} FROM model_usage WHERE session_id=? AND ${done}${filter} ORDER BY completed_at DESC LIMIT 1`).get(sid);
    const row = latest(preferred); // Do not use auxiliary requests as context samples.
    const ms = row && num(row.first_token_at)!==null && num(row.completed_at)!==null ? row.completed_at-row.first_token_at : null;
    const model = row?.model_id ?? null;
    const provider = row?.provider_id ?? null;
    const resolved=resolveContext(settings,provider,model,readProvider);
    const win=resolved.window;
    const contextPct = row && win>0 ? ratio(row.input_tokens,win) : null;
    const start=periodStart(period,now);
    const global=light?null:shape(start===null?aggregate('','1=1'):aggregate('','completed_at>=? AND completed_at<=?',start,now));
    const day=period==='today'?global:null;
    const providerField=m.has('provider_id')?'provider_id':'NULL AS provider_id';
    const group=m.has('provider_id')?'model_id,provider_id':'model_id';
    const modelStats=(prefix,condition,args)=>m.has('model_id')?db.prepare(`${prefix}SELECT model_id, ${providerField}, ${totals}, ${performance()} FROM model_usage WHERE ${done} AND ${condition} GROUP BY ${group} ORDER BY requests DESC,model_id LIMIT 30`).all(...args).map(r=>({model:r.model_id,provider:r.provider_id,...shape(r),outputRate:r.outputRate,avgTtftMs:r.avgTtftMs})):[];
    const models=light?[]:modelStats(cte,where,[sid]);
    let globalModels=[],trend=[],recent=[],ranking=[],tools=null;
    if(details&&!light){
      const recentFields=['model_id','provider_id','agent','query_source','input_tokens','output_tokens','cache_read_input_tokens','reasoning_tokens','first_token_at','completed_at','time_to_first_token_ms'].map(optional).join(',');
      recent=db.prepare(`${cte}SELECT ${recentFields} FROM model_usage WHERE ${done} AND ${where} ORDER BY completed_at DESC LIMIT 30`).all(sid).map(r=>{const ms=num(r.first_token_at)!==null&&num(r.completed_at)!==null?r.completed_at-r.first_token_at:null;return {model:r.model_id,provider:r.provider_id,agent:r.agent,source:r.query_source,input:num(r.input_tokens),output:num(r.output_tokens),cachePct:cacheRatio(r.cache_read_input_tokens,r.input_tokens),reasoning:num(r.reasoning_tokens),ttftMs:num(r.time_to_first_token_ms),outputRate:ms>=200&&ms<3600000&&num(r.output_tokens)>0?1000*r.output_tokens/ms:null,completedAt:num(r.completed_at)};});
      const condition=start===null?'1=1':'completed_at>=? AND completed_at<=?', rangeArgs=start===null?[]:[start,now];
      const ranks=db.prepare(`SELECT session_id,${totals} FROM model_usage WHERE ${done} AND ${condition} GROUP BY session_id ORDER BY COALESCE(SUM(input_tokens),0)+COALESCE(SUM(output_tokens),0) DESC,session_id LIMIT 20`).all(...rangeArgs);
      const titleLookup=s.has('id')&&s.has('title')?db.prepare('SELECT title FROM session WHERE id=?'):null;
      ranking=ranks.map(r=>({id:r.session_id,title:titleLookup?.get(r.session_id)?.title??null,...shape(r)}));
      const tc=col(db,'tool_usage');
      if(['session_id','tool_name','status'].every(c=>tc.has(c))){
        const duration=tc.has('duration_ms')?'AVG(CASE WHEN duration_ms>=0 THEN duration_ms END)':'NULL';
        tools=db.prepare(`${cte}SELECT tool_name,COUNT(*) AS calls,SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed,SUM(CASE WHEN status='error' THEN 1 ELSE 0 END) AS errors,SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) AS cancelled,${duration} AS avgMs FROM tool_usage WHERE ${where} AND status IN ('completed','error','cancelled') GROUP BY tool_name ORDER BY calls DESC,tool_name LIMIT 50`).all(sid);
      }
      globalModels=modelStats('',start===null?'1=1':'completed_at>=? AND completed_at<=?',start===null?[]:[start,now]);
      // Bound chart workload; lifetime totals remain lifetime, lifetime chart shows the last 30 local days.
      const first=new Date(start??periodStart('today',now));
      if(start===null)first.setDate(first.getDate()-29);
      const hourly=period==='today';
      const pattern=hourly?'%Y-%m-%d %H:00':'%Y-%m-%d';
      const rows=db.prepare(`SELECT strftime('${pattern}',completed_at/1000.0,'unixepoch','localtime') AS bucket,${totals} FROM model_usage WHERE ${done} AND completed_at>=? AND completed_at<=? GROUP BY bucket ORDER BY bucket`).all(first.getTime(),now);
      const buckets=new Map(rows.map(r=>[r.bucket,shape(r)]));
      const pad=v=>String(v).padStart(2,'0');
      const key=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`+(hourly?` ${pad(d.getHours())}:00`:'');
      const cursor=new Date(first);
      for(let i=0;i<32&&cursor.getTime()<=now;i++){
        const k=key(cursor);
        trend.push({bucket:k,...(buckets.get(k)??{input:0,output:0,requests:0,cacheRead:null,cachePct:null})});
        if(hourly)cursor.setHours(cursor.getHours()+1);else cursor.setDate(cursor.getDate()+1);
      }
    }
    return {sessionId:sid,main,family,agentCount,agents:agentRows,models,globalModels,trend,recent,ranking,tools,today:day,global,period,periodStart:start,latest:row?{model,provider,input:num(row.input_tokens),output:num(row.output_tokens),ttftMs:num(row.time_to_first_token_ms),outputRate:ms>=200 && ms<3600000 && num(row.output_tokens)>0 ? row.output_tokens*1000/ms:null,completedAt:row.completed_at}:null,context:{used:row?num(row.input_tokens):null,window:win>0?win:null,source:resolved.source,override:resolved.override,modelKey:model?(provider?`${provider}/${model}`:model):null,pct:contextPct,estimated:true},sampledAt:now};
  } catch (e) {return {sessionId:sid,error:e.message,sampledAt:now};}
  finally {try{db?.close();}catch{}}
}
