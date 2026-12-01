import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('marketplace and manifest versions agree and dashboard script parses',()=>{const pkg=JSON.parse(read('package.json')),market=JSON.parse(read('marketplace.json')),plugin=JSON.parse(read('plugins/zcode-native-meter/.zcode-plugin/plugin.json'));assert.equal(pkg.version,market.plugins[0].version);assert.equal(pkg.version,plugin.version);const html=read('plugins/zcode-native-meter/dashboard/index.html');assert.doesNotThrow(()=>new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1]));assert.ok(!html.includes('captureAccountQuota'));assert.equal(existsSync(new URL('../plugins/zcode-native-meter/scripts/read-account-quota.ps1',import.meta.url)),false);});
