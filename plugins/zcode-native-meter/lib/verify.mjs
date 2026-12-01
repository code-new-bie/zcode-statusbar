import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { dbPath } from './usage.mjs';

const manifest=new URL('../.zcode-plugin/plugin.json',import.meta.url);
export function inspectSchema(path=dbPath()){
  let db;
  try{
    if(!statSync(path).isFile())throw Error('not a regular file');
    db=new DatabaseSync(path,{readOnly:true});
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=200;');
    const columns=table=>new Set(db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name));
    const usage=columns('model_usage'),session=columns('session'),tool=columns('tool_usage');
    const required=['session_id','input_tokens','output_tokens','status','completed_at'];
    const missing=required.filter(c=>!usage.has(c));
    return {state:missing.length?'incompatible':'compatible',missing,optional:{sessionTree:['id','parent_id'].every(c=>session.has(c)),model:usage.has('model_id'),provider:usage.has('provider_id'),cache:usage.has('cache_read_input_tokens'),reasoning:usage.has('reasoning_tokens'),tps:usage.has('first_token_at'),ttft:usage.has('time_to_first_token_ms'),mainTurn:usage.has('query_source'),toolUsage:['session_id','tool_name','status'].every(c=>tool.has(c))}};
  }catch{return {state:'unavailable'};}
  finally{try{db?.close();}catch{}}
}
export async function verifyInstallation({database=dbPath(),asar=null,expected=null}={}){
  const plugin=JSON.parse(readFileSync(manifest,'utf8'));
  const result={version:plugin.version,node:process.versions.node,database:inspectSchema(database),asar:{state:'not-checked'},runtimeScope:'CLI only; does not verify the ZCode extension host'};
  if(asar){
    try{
      if(!statSync(asar).isFile())throw Error('not a regular file');
      const hash=createHash('sha256');
      for await(const chunk of createReadStream(asar))hash.update(chunk);
      const sha256=hash.digest('hex');
      result.asar={state:expected?(sha256===expected.toLowerCase()?'match':'mismatch'):'recorded',sha256};
    }catch{result.asar={state:'unavailable'};}
  }
  return result;
}
export function verificationArgs(args){
  const result={};
  const names={'--db':'database','--asar':'asar','--expected-sha256':'expected'};
  for(let i=0;i<args.length;i+=2){
    const name=Object.hasOwn(names,args[i])?names[args[i]]:null,value=args[i+1];
    if(!name||typeof value!=='string'||!value||value.startsWith('--')||Object.hasOwn(result,name))throw Error('invalid arguments');
    result[name]=value;
  }
  if(result.expected&&(!result.asar||!/^[a-f0-9]{64}$/i.test(result.expected)))throw Error('invalid baseline');
  return result;
}
