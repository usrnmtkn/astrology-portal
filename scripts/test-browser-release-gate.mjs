import assert from 'node:assert/strict';
import {checkBrowserReleaseGate,expectedBrowserResult} from './check-browser-release-gate.mjs';
import {smallRunReceipt} from './ci-small-browser.mjs';
import {affectedBrowserIdentities} from './ci-test-plan.mjs';
const plan={schema:'affected-tests/v1',head:'a'.repeat(40),files:[],apiCommands:[],apiShards:[],postgres:false,weeklyPostgres:false,variables:false,browserSpecs:[],browserJobs:['reader']};
const result=value=>({result:value});
const scope={result:'success',outputs:{test_plan:JSON.stringify(plan)}};
const build={'build-preflight':result('success')};
checkBrowserReleaseGate({...build,scope,reader:result('success'),studio:result('skipped')});
checkBrowserReleaseGate({...build,scope:{...scope,outputs:{test_plan:JSON.stringify({...plan,browserJobs:[]})}},reader:result('skipped'),'build-preflight':result('skipped')});
for(const state of ['failure','cancelled','skipped','pending',undefined])assert.throws(()=>checkBrowserReleaseGate({...build,scope,reader:result(state)}));
for(const state of ['failure','cancelled','skipped'])assert.throws(()=>checkBrowserReleaseGate({...build,scope:{...scope,result:state},reader:result('success')}));
for(const state of ['failure','cancelled','skipped',undefined])assert.throws(()=>checkBrowserReleaseGate({...build,scope,reader:result('success'),'build-preflight':result(state)}));
assert.throws(()=>checkBrowserReleaseGate({}));
assert.throws(()=>checkBrowserReleaseGate({scope}));
assert.throws(()=>checkBrowserReleaseGate({...build,scope:result('success'),reader:result('success')}));
assert.throws(()=>checkBrowserReleaseGate({...build,scope,reader:result('success'),other:result('failure')}));
const overlays={...plan,browserJobs:['reader-overlays']};
for(const state of ['failure','cancelled','skipped','pending',undefined])assert.throws(()=>checkBrowserReleaseGate({...build,scope,reader:result('success'),'reader-overlays':result(state)},overlays));
checkBrowserReleaseGate({...build,scope,'reader-overlays':result('success')},overlays);
const file='tests/visual/overlay-viewport.spec.ts';
const selected={...overlays,browserSpecs:[file]};
const tests=[file+' › one',file+' › two'];
const compact={head:plan.head,jobs:selected.browserJobs,total:2,commands:[{job:'reader-overlays',key:'reader-overlays',index:0,tests}]};
const receipt=smallRunReceipt(compact);
const needs={scope,'reader-overlays':result('skipped'),
  'build-preflight':{result:'success',outputs:{small_plan:JSON.stringify(compact),browser_matrix:'{}'}},
  'small-browser':{result:'success',outputs:{receipt}}};
checkBrowserReleaseGate(needs,selected);
for(const state of ['skipped','failure','cancelled','success',undefined])
  assert.throws(()=>checkBrowserReleaseGate({...needs,'small-browser':result(state)},selected));
assert.throws(()=>checkBrowserReleaseGate({...needs,'reader-overlays':result('success')},selected));
assert.throws(()=>checkBrowserReleaseGate({...needs,...build},selected));
for(const change of [{head:'b'.repeat(40)},{jobs:[]},{commands:[]},{total:1},{commands:[{...compact.commands[0],tests:[tests[0],tests[0]]}]}]){
  const wrong={...compact,...change};
  const attempt={...needs,'build-preflight':{result:'success',outputs:{small_plan:JSON.stringify(wrong),browser_matrix:'{}'}},
    'small-browser':{result:'success',outputs:{receipt:smallRunReceipt(wrong)}}};
  assert.throws(()=>checkBrowserReleaseGate(attempt,selected));
}
process.env.CI_EXPECTED_BROWSER_TESTS=JSON.stringify(tests);
try {
  assert.deepEqual(affectedBrowserIdentities(tests,selected),tests);
  assert.throws(()=>affectedBrowserIdentities(tests.slice(1),selected),/selection changed/);
} finally {delete process.env.CI_EXPECTED_BROWSER_TESTS;}
for(const [job,key] of [['studio-admin-flows','studio_admin_shards'],['reader-surface-suites','reader_surface_shards']]){
  const needs={scope:{outputs:{[key]:'[]'}},'build-preflight':{outputs:{browser_matrix:JSON.stringify({[job]:[]})}}};
  const reused={browserReuse:{jobs:[job+' (1)']}};
  assert.equal(expectedBrowserResult(job,needs,plan),'success');
  assert.equal(expectedBrowserResult(job,needs,reused),'skipped');
  assert.throws(()=>expectedBrowserResult(job,needs,{browserReuse:{jobs:[]}}));
  needs['build-preflight'].outputs.browser_matrix=JSON.stringify({[job]:[1]});
  assert.throws(()=>expectedBrowserResult(job,needs,reused));
  needs.scope.outputs[key]='[1]';
  assert.equal(expectedBrowserResult(job,needs,reused),'success');
}
console.log('PASS browser gate rejects missing plans, failed selection, missing/failed/skipped selected jobs and unexpected failures; accepts proved non-applicable jobs.');
