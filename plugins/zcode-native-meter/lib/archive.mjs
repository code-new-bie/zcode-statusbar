import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, statSync, realpathSync, mkdirSync, openSync, closeSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { dbPath } from './usage.mjs';
const APP_ID=0x5a4d4554, VERSION=1;
export const archivePath=()=>join(homedir(),'.zcode','native-meter','archive.sqlite');
const hash=value=>createHash('sha256').update(value).digest('hex');
const canonical=path=>{const s=realpathSync(path);return process.platform==='win32'?s.toLowerCase():s;};
const token=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const str=v=>typeof v==='string'?v.slice(0,512):null;
const fields=['input_tokens','output_tokens','reasoning_tokens','cache_read_input_tokens','cache_creation_input_tokens','model_id','provider_id','completed_at'];
function checkPaths(source,target){
  if(!existsSync(source)||!statSync(source).isFile())throw Error('missing source');
  if(resolve(source)===resolve(target))throw Error('same database');
  if(existsSync(target)){
    if(lstatSync(target).isSymbolicLink()||!statSync(target).isFile())throw Error('unsafe archive path');
    const a=statSync(source),b=statSync(target);
    if(canonical(source)===canonical(target)||(a.ino!==0&&a.ino===b.ino&&a.dev===b.dev))throw Error('same database');
  }
}
function openArchive(path,write=false){
  const existed=existsSync(path);
  if(!existed&&!write)return null;
  if(existed&&(lstatSync(path).isSymbolicLink()||!statSync(path).isFile()))throw Error('unsafe archive path');
  if(write){mkdirSync(dirname(path),{recursive:true,mode:0o700});if(!existed){const fd=openSync(path,'wx',0o600);closeSync(fd);}}
  const db=new DatabaseSync(path,{readOnly:!write});
  try{
    db.exec('PRAGMA busy_timeout=500;');
    if(!existed){
      db.exec(`BEGIN; PRAGMA application_id=${APP_ID}; PRAGMA user_version=${VERSION};
      CREATE TABLE archive_usage (source TEXT NOT NULL, request TEXT NOT NULL, session TEXT NOT NULL, provider TEXT, model TEXT, completed_at INTEGER NOT NULL, input INTEGER, output INTEGER, reasoning INTEGER, cache_read INTEGER, cache_creation INTEGER, PRIMARY KEY(source,request));
      CREATE INDEX archive_completed_idx ON archive_usage(completed_at);
      COMMIT;`);
    }
    if(db.prepare('PRAGMA application_id').get().application_id!==APP_ID||db.prepare('PRAGMA user_version').get().user_version!==VERSION)throw Error('unknown archive format');
    if(!write)db.exec('PRAGMA query_only=ON;');
    return db;
  }catch(e){db.close();throw e;}
}
export function archiveSummary(path=archivePath()){
  let db;
  try{
    db=openArchive(path);if(!db)return {state:'empty',requests:0};
    const r=db.prepare('SELECT COUNT(*) AS requests, COUNT(DISTINCT source) AS sources, CASE WHEN COUNT(*)=COUNT(input) THEN SUM(input) END AS input, CASE WHEN COUNT(*)=COUNT(output) THEN SUM(output) END AS output, MIN(completed_at) AS firstAt, MAX(completed_at) AS lastAt FROM archive_usage').get();
    return {state:'ready',...r};
  }catch{return {state:'error',message:'无法读取独立归档文件'};}
  finally{try{db?.close();}catch{}}
}
// Explicit full reconciliation with idempotent upserts; no background retention.
export function syncArchive({source=dbPath(),target=archivePath()}={}){
  let src,dst;
  try{
    checkPaths(source,target);
    src=new DatabaseSync(source,{readOnly:true});
    src.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=500; BEGIN;');
    const schema=src.prepare('PRAGMA table_info(model_usage)').all();
    const names=new Set(schema.map(x=>x.name));
    if(!schema.some(x=>x.name==='id'&&x.pk===1&&String(x.type).toLowerCase()==='text')||schema.filter(x=>x.pk).length!==1||!['session_id','status','completed_at','input_tokens','output_tokens'].every(x=>names.has(x)))throw Error('missing stable request ID');
    const projection=fields.map(f=>names.has(f)?f:'NULL AS '+f).join(',');
    const query=src.prepare(`SELECT id,session_id,${projection} FROM model_usage WHERE status='completed' AND completed_at IS NOT NULL ORDER BY id`);
    const sourceId=hash(canonical(source));
    dst=openArchive(target,true);
    const upsert=dst.prepare('INSERT INTO archive_usage(source,request,session,provider,model,completed_at,input,output,reasoning,cache_read,cache_creation) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(source,request) DO UPDATE SET session=excluded.session,provider=excluded.provider,model=excluded.model,completed_at=excluded.completed_at,input=excluded.input,output=excluded.output,reasoning=excluded.reasoning,cache_read=excluded.cache_read,cache_creation=excluded.cache_creation');
    dst.exec('BEGIN IMMEDIATE;');
    let scanned=0,skipped=0;
    for(const r of query.iterate()){
      if(typeof r.id!=='string'||!r.id||typeof r.session_id!=='string'||!r.session_id||token(r.completed_at)===null){skipped++;continue;}
      const input=token(r.input_tokens),cache=token(r.cache_read_input_tokens);
      upsert.run(sourceId,hash(r.id),hash(r.session_id),str(r.provider_id),str(r.model_id),r.completed_at,input,token(r.output_tokens),token(r.reasoning_tokens),cache!==null&&input!==null&&cache<=input?cache:null,token(r.cache_creation_input_tokens));scanned++;
    }
    dst.exec('COMMIT;');
    return {ok:true,scanned,skipped};
  }catch{try{dst?.exec('ROLLBACK;');}catch{}return {ok:false,message:'归档失败：请确认数据库版本、路径、权限及磁盘空间。'};}
  finally{try{dst?.close();}catch{}try{src?.close();}catch{}}
}
export function* archiveRows(path=archivePath()){
  const db=openArchive(path);
  if(!db)return;
  try{yield* db.prepare('SELECT source,request,session,provider,model,completed_at,input,output,reasoning,cache_read,cache_creation FROM archive_usage ORDER BY completed_at,source,request').iterate();}
  finally{db.close();}
}
