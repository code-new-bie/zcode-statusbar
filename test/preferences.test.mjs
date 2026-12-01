import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readSettings,savePreferences} from '../plugins/zcode-native-meter/lib/settings.mjs';
import {periodStart} from '../plugins/zcode-native-meter/lib/usage.mjs';
test('preferences preserve unrelated config, reject invalid input, remove model override',t=>{const dir=mkdtempSync(join(tmpdir(),'meter-pref-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const path=join(dir,'settings.json');writeFileSync(path,JSON.stringify({contextWindows:{other:128000},extra:true}));savePreferences({mode:'speed',exact:true,contextWindow:1000000},'provider/model',path);assert.deepEqual(readSettings(path),{contextWindows:{other:128000,'provider/model':1000000},extra:true,statusMode:'speed',exact:true});const before=readFileSync(path,'utf8');assert.throws(()=>savePreferences({mode:'invalid',exact:true},'model',path));assert.throws(()=>savePreferences({mode:'speed',exact:true,contextWindow:1},'model',path));assert.equal(readFileSync(path,'utf8'),before);savePreferences({mode:'compact',exact:false,contextWindow:null},'provider/model',path);assert.deepEqual(readSettings(path).contextWindows,{other:128000});});
test('calendar period boundaries are local, Monday starts week',()=>{const now=new Date(2026,11,1,15,30).getTime();assert.equal(periodStart('today',now),new Date(2026,11,1).getTime());assert.equal(periodStart('week',now),new Date(2026,10,30).getTime());assert.equal(periodStart('month',now),new Date(2026,11,1).getTime());assert.equal(periodStart('all',now),null);});
