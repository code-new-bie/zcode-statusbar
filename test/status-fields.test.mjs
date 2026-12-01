import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {savePreferences,readSettings} from '../plugins/zcode-native-meter/lib/settings.mjs';
test('custom field order persists and duplicate or excessive fields are rejected',t=>{const dir=mkdtempSync(join(tmpdir(),'meter-fields-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));const path=join(dir,'settings.json');savePreferences({mode:'custom',fields:['weekly','speed'],exact:false},null,path);assert.deepEqual(readSettings(path).statusFields,['weekly','speed']);for(const fields of [[],['speed','speed'],['speed','bad'],['speed','cache','quota','agents']])assert.throws(()=>savePreferences({mode:'custom',fields,exact:false},null,path));assert.deepEqual(readSettings(path).statusFields,['weekly','speed']);});
