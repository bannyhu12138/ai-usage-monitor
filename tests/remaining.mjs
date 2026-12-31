// Run with node tests/remaining.mjs after npm ci.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source = readFileSync(new URL('../src/utils/usageWindows.ts',import.meta.url),'utf8');
const code = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {remainingPct,ringWindows,quotaGroupLabel} = await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const display = used => remainingPct(used).toFixed(0);
assert.deepEqual([30,39].map(display),['70','61']);
assert.deepEqual([0,100].map(display),['100','0']);
const windows=[58.4,29.6,0,0].map((utilization,i)=>({
  utilization,window_type:i%2?'five_hour':'weekly',group:i<2?'Gemini Models':'Claude and GPT Models'
}));
assert.deepEqual(windows.map(w=>display(w.utilization)),['42','70','100','100']);
assert.deepEqual(ringWindows({windows}).map(w=>display(w.utilization)),['70','42']);
windows[2].utilization=96;
assert.deepEqual(ringWindows({windows}).map(w=>quotaGroupLabel(w.group)),['GEMINI','GEMINI']);
windows[2].disabled=true;
assert.deepEqual(ringWindows({windows}).map(w=>display(w.utilization)),['70','42']);
const ag = windows => ringWindows({provider:'antigravity', windows});
assert.deepEqual(ag(windows.slice(2)), [undefined, undefined]);
assert.deepEqual(ag([windows[0], windows[3]]), [undefined, windows[0]]);
const session = {window_type:'session'};
const week = {window_type:'seven_day'};
assert.deepEqual(ringWindows({windows:[week, session]}), [session, week]);
assert.deepEqual(ag([week]), [undefined, week]);
console.log('Remaining quota and group ordering checks passed');
