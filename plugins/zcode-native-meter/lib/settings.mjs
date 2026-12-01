import {homedir} from 'node:os';
import {validFields} from './status-fields.mjs';
import {join,dirname} from 'node:path';
import {readFileSync,writeFileSync,mkdirSync,renameSync,rmSync} from 'node:fs';
export const settingsPath=()=>process.env.ZCODE_METER_SETTINGS || join(homedir(),'.zcode','native-meter.json');
export const modes=['compact','speed','usage','context','quota','custom'];
export function readSettings(path=settingsPath()){
  try{const v=JSON.parse(readFileSync(path,'utf8'));return v&&typeof v==='object'&&!Array.isArray(v)?v:{};}catch{return {};}
}
export function savePreferences(input, model, path=settingsPath()){
  const existing=readSettings(path);
  const mode=input?.mode;
  if(!modes.includes(mode))throw Error('无效的状态栏模式');
  if(mode==='custom'&&!validFields(input.fields))throw Error('请选择 1 至 3 个不重复的底栏字段');
  const exact=input.exact;
  if(typeof exact!=='boolean')throw Error('无效的数字格式');
  const value=input.contextWindow;
  if(value!==undefined&&value!==null&&(!Number.isSafeInteger(value)||value<1024||value>100000000))throw Error('上下文窗口需为 1024 至 100000000 的整数');
  const windows=Object.assign(Object.create(null),existing.contextWindows);
  if(value!==undefined){
    if(!model||typeof model!=='string'||model.length>512||['__proto__','constructor','prototype'].includes(model))throw Error('当前模型不可用');
    if(value===null)delete windows[model];else windows[model]=value;
  }
  const next={...existing,statusMode:mode,exact,contextWindows:windows};
  if(mode==='custom')next.statusFields=[...input.fields];
  mkdirSync(dirname(path),{recursive:true});
  const temp=path+'.'+process.pid+'.tmp';
  try{writeFileSync(temp,JSON.stringify(next,null,2)+'\n',{mode:0o600});renameSync(temp,path);}finally{rmSync(temp,{force:true});}
  return next;
}
