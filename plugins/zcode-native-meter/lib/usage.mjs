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
export function snapshot(sid, { path = dbPath(), settings = config(), now = Date.now(), period = 'today', readProvider = readProviderConfig } = {}) {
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
    const aggregate = (prefix,condition,...args)=>db.prepare(`${prefix}SELECT ${totals} FROM model_usage WHERE ${done} AND ${condition}`).get(...args);
    const shape = r => ({requests:r.requests,input:num(r.input_tokens)??(r.requests===0?0:null),output:num(r.output_tokens)??(r.requests===0?0:null),reasoning:num(r.reasoning_tokens),cacheRead:num(r.cache_read_input_tokens),cachePct:ratio(r.cache_read_input_tokens,r.input_tokens)});
    const main = shape(aggregate('', 'session_id=?',sid));
    const family = shape(aggregate(cte,where,sid));
    const agentRows = tree ? db.prepare(`${cte}SELECT f.id AS id, ${s.has('title')?'s.title':'NULL AS title'}, COUNT(m.session_id) AS requests, SUM(m.input_tokens) AS input, SUM(m.output_tokens) AS output FROM family f LEFT JOIN session s ON s.id=f.id LEFT JOIN model_usage m ON m.session_id=f.id AND m.status='completed' WHERE f.id<>? GROUP BY f.id ORDER BY requests DESC LIMIT 100`).all(sid,sid) : null;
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
    const models = m.has('model_id') ? db.prepare(`${cte}SELECT model_id, ${totals} FROM model_usage WHERE ${done} AND ${where} GROUP BY model_id ORDER BY requests DESC LIMIT 30`).all(sid).map(r=>({model:r.model_id,...shape(r)})) : [];
    return {sessionId:sid,main,family,agentCount,agents:agentRows,models,today:day,global,period,periodStart:start,latest:row?{model,provider,input:num(row.input_tokens),output:num(row.output_tokens),ttftMs:num(row.time_to_first_token_ms),outputRate:ms>=200 && ms<3600000 && num(row.output_tokens)>0 ? row.output_tokens*1000/ms:null,completedAt:row.completed_at}:null,context:{used:row?num(row.input_tokens):null,window:win>0?win:null,source:resolved.source,override:resolved.override,modelKey:model?(provider?`${provider}/${model}`:model):null,pct:contextPct,estimated:true},sampledAt:now};
  } catch (e) {return {sessionId:sid,error:e.message,sampledAt:now};}
  finally {db?.close();}
}
