import {snapshot,dbPath} from './lib/usage.mjs';
import {createQuotaReader} from './lib/quota.mjs';
import {syncArchive,archiveSummary,archiveRows} from './lib/archive.mjs';
const [sid,action,flag]=process.argv.slice(2);
if(sid==='--archive'){
  if(action==='sync'&&flag==='--confirm-local-retention'){const result=syncArchive();console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;}
  else if(action==='summary')console.log(JSON.stringify(archiveSummary(),null,2));
  else if(action==='export'){for(const row of archiveRows())console.log(JSON.stringify(row));}
  else{console.error('Usage: --archive sync --confirm-local-retention | --archive summary | --archive export (JSON Lines)');process.exitCode=1;}
}else if(!sid){console.log('用法: node cli.mjs <session-id>\n数据库: '+dbPath());process.exitCode=1;}
else{const data=snapshot(sid,{details:true});console.log(JSON.stringify({usage:data,quota:await createQuotaReader().refresh()},null,2));if(data.error)process.exitCode=1;}
