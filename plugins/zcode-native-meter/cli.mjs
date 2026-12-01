import {snapshot,dbPath} from './lib/usage.mjs';
import {createQuotaReader} from './lib/quota.mjs';
const [sid]=process.argv.slice(2);
if(!sid){console.log('用法: node cli.mjs <session-id>\n数据库: '+dbPath());process.exitCode=1;}
else{const data=snapshot(sid);console.log(JSON.stringify({usage:data,quota:await createQuotaReader().refresh()},null,2));if(data.error)process.exitCode=1;}
