import {snapshot,dbPath} from './lib/usage.mjs';
import {createQuotaReader} from './lib/quota.mjs';
import {syncArchive,archiveSummary,archiveRows} from './lib/archive.mjs';
const [sid,action,flag]=process.argv.slice(2);
if(sid==='--verify'){
  const {verifyInstallation,verificationArgs}=await import('./lib/verify.mjs');
  try{const report=await verifyInstallation(verificationArgs(process.argv.slice(3)));console.log(JSON.stringify(report,null,2));if(report.database.state!=='compatible'||['mismatch','unavailable'].includes(report.asar.state))process.exitCode=1;}
  catch{console.error('Usage: --verify [--db path] [--asar path] [--expected-sha256 hex]');process.exitCode=1;}
}else if(sid==='--archive'){
  if(action==='sync'&&flag==='--confirm-local-retention'){const result=syncArchive();console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=1;}
  else if(action==='summary')console.log(JSON.stringify(archiveSummary(),null,2));
  else if(action==='export'){for(const row of archiveRows())console.log(JSON.stringify(row));}
  else{console.error('Usage: --archive sync --confirm-local-retention | --archive summary | --archive export (JSON Lines)');process.exitCode=1;}
}else if(!sid){console.log('用法: node cli.mjs <session-id> 或 --verify\n数据库: '+dbPath());process.exitCode=1;}
else{const data=snapshot(sid,{details:true});console.log(JSON.stringify({usage:data,quota:await createQuotaReader().refresh()},null,2));if(data.error)process.exitCode=1;}
