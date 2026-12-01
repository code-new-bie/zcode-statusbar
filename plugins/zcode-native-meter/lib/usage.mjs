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
export function ratio(a,b) { return num(a) !== null && num(b) > 0 ? 100*a/b : null; }
const col = (db,table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(r=>r.name));
export function snapshot(sid, { path = dbPath(), settings = config(), now = Date.now(), period = 'today', readProvider = readProviderConfig, details = false } = {}) {
  if (!sid) return {error:'未选择会话', sessionId:null};
  let db;
  try {
    db = new DatabaseSync(path,{readOnly:true});
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=200;');
    const m = col(db,'model_usage');
    for (const c of ['session_id','input_tokens','output_tokens','status','completed_at']) if (!m.has(c)) throw new Error('不兼容的 model_usage 结构: '+c);
    const s = col(db,'session');
    const tree = ['id','parent_id'].every(c=>s.has(c));
    const cte = tree ? 'WITH RECURSIVE family(id) AS (SELECT ? UNION SELECT s.id FROM session s JOIN family f ON s.parent_id=f.id) ' : '';
    const where = tree ? 'session_id IN (SELECT id FROM family)' : 'session_id=?';
    const optional = name => m.has(name) ? name : 'NULL AS '+name;
    const sum = name => m.has(name) ? `SUM(${name}) AS ${name}` : `NULL AS ${name}`;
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
    const shape = r => ({requests:r.requests,input:num(r.input_tokens)??(r.requests===0?0:null),output:num(r.output_tokens)??(r.requests===0?0:null),reasoning:num(r.reasoning_tokens),cacheRead:num(r.cache_read_input_tokens),cachePct:ratio(r.cache_read_input_tokens,r.input_tokens)});
    const main = shape(aggregate('', 'session_id=?',sid));
    const family = shape(aggregate(cte,where,sid));
    const agentRows = tree ? db.prepare(`${cte}SELECT f.id AS id, ${s.has('title')?'s.title':'NULL AS title'}, COUNT(m.session_id) AS requests, SUM(m.input_tokens) AS input, SUM(m.output_tokens) AS output, ${m.has('cache_read_input_tokens')?'SUM(m.cache_read_input_tokens)':'NULL'} AS cacheRead, ${m.has('reasoning_tokens')?'SUM(m.reasoning_tokens)':'NULL'} AS reasoning, ${performance('m.')} FROM family f LEFT JOIN session s ON s.id=f.id LEFT JOIN model_usage m ON m.session_id=f.id AND m.status='completed' WHERE f.id<>? GROUP BY f.id ORDER BY requests DESC,f.id LIMIT 100`).all(sid,sid).map(r=>({...r,cachePct:ratio(r.cacheRead,r.input)})) : null;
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
    const global=shape(start===null?aggregate('','1=1'):aggregate('','completed_at>=? AND completed_at<=?',start,now));
    const day=period==='today'?global:null;
    const providerField=m.has('provider_id')?'provider_id':'NULL AS provider_id';
    const group=m.has('provider_id')?'model_id,provider_id':'model_id';
    const modelStats=(prefix,condition,args)=>m.has('model_id')?db.prepare(`${prefix}SELECT model_id, ${providerField}, ${totals}, ${performance()} FROM model_usage WHERE ${done} AND ${condition} GROUP BY ${group} ORDER BY requests DESC,model_id LIMIT 30`).all(...args).map(r=>({model:r.model_id,provider:r.provider_id,...shape(r),outputRate:r.outputRate,avgTtftMs:r.avgTtftMs})):[];
    const models=modelStats(cte,where,[sid]);
    let globalModels=[],trend=[];
    if(details){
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
    return {sessionId:sid,main,family,agentCount,agents:agentRows,models,globalModels,trend,today:day,global,period,periodStart:start,latest:row?{model,provider,input:num(row.input_tokens),output:num(row.output_tokens),ttftMs:num(row.time_to_first_token_ms),outputRate:ms>=200 && ms<3600000 && num(row.output_tokens)>0 ? row.output_tokens*1000/ms:null,completedAt:row.completed_at}:null,context:{used:row?num(row.input_tokens):null,window:win>0?win:null,source:resolved.source,override:resolved.override,modelKey:model?(provider?`${provider}/${model}`:model):null,pct:contextPct,estimated:true},sampledAt:now};
  } catch (e) {return {sessionId:sid,error:e.message,sampledAt:now};}
  finally {db?.close();}
}
