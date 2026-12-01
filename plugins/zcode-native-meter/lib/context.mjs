import {homedir} from 'node:os';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';

const valid=v=>Number.isSafeInteger(v)&&v>=1024&&v<=100000000;
export const providerConfigPath=()=>process.env.ZCODE_METER_PROVIDER_CONFIG||join(homedir(),'.zcode','v2','provider_config.json');
export function readProviderConfig(path=providerConfigPath()){
  try{return JSON.parse(readFileSync(path,'utf8'));}catch{return null;}
}
export function resolveContext(settings,provider,model,readConfig=readProviderConfig){
  if(!model)return {window:null,source:null,override:null};
  const values=settings?.contextWindows;
  const specific=provider?values?.[provider+'/'+model]:undefined;
  if(valid(specific))return {window:specific,source:'plugin-provider',override:specific};
  const generic=values?.[model];
  if(valid(generic))return {window:generic,source:'plugin-model',override:null};
  if(!provider)return {window:null,source:null,override:null};
  const rules=readConfig()?.config?.modelConfigRules;
  for(const list of [rules?.manualProviderModelRules,rules?.providerModelRules]){
    if(!Array.isArray(list))continue;
    const matches=list.filter(r=>r?.providerId===provider&&r?.modelId===model);
    if(matches.length!==1)continue;
    const value=matches[0].config?.properties?.contextWindow;
    if(valid(value))return {window:value,source:'zcode-config',override:null};
  }
  return {window:null,source:null,override:null};
}
