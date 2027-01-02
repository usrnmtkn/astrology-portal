import assert from 'node:assert/strict';
import {browserContext,checkReuse,planBrowserEvidence,unaffectedSpecs,partitionKey,reusableFiles,evidenceJobs} from './ci-browser-reuse.mjs';
import {affectedBrowserIdentities,affectedTestPlan,freshBrowserSpecs,hourDetailSpecs,validateTestPlan} from './ci-test-plan.mjs';

const base='a'.repeat(40),head='b'.repeat(40),before='c'.repeat(40),oldBase='d'.repeat(40);
const repo='owner/app',repoData={full_name:repo};
const pr={head:{repo:repoData,sha:head},base:{repo:repoData,ref:'main',sha:base}};
const context={checkout:head,repo,event:{number:12,action:'synchronize',before,pull_request:pr}};
const plan={schema:'affected-tests/v1',files:['apps/web/src/styles/calendar-planetary-hours.css'],
  head,base,reasons:['verified Calendar style values: hours'],hourDetailOnly:false,
  apiCommands:[],apiShards:[],postgres:false,weeklyPostgres:false,variables:false,
  browserSpecs:[...hourDetailSpecs,'tests/visual/calendar-subscriptions.spec.ts','tests/visual/visual-regression-baseline.spec.ts'],
  browserJobs:['visual-smoke','studio-admin-flows','reader-surface-suites']};
const matrices={'studio-admin-flows':[1,2],'reader-surface-suites':[1]};
const partitions='Browser partitions '+partitionKey(evidenceJobs(plan,matrices));
const hourFile='api/_lib/calendar-planetary-hour-readings.ts';
const fixture=(file=hourFile,conflict=false)=>(cmd,...args)=>{
  if(cmd==='merge-base')return args[0]==='--all'?oldBase:args[0];
  if(cmd==='rev-list')return [head,before,base].join(' ');
  if(cmd==='rev-parse')return 'tree';
  if(cmd==='diff' && args.includes('--name-only'))return file+'\0';
  if(cmd==='diff')return conflict?args.at(-1):'same blob modes and patch';
  throw Error('Unexpected git operation');
};
const prior={checkout:before,repo,event:{number:12,action:'opened',pull_request:{
  head:{repo:repoData,sha:before},base:{repo:repoData,ref:'main',sha:oldBase}}}};
const {marker}=planBrowserEvidence({...plan,head:before,base:oldBase},prior,matrices,null,null,fixture());
assert(marker?.startsWith('v3 12 '+oldBase+' '+before+' '));
const run={id:87,event:'pull_request',path:'.github/workflows/visual-smoke.yml',head_sha:before,
  head_repository:repoData,repository:repoData,status:'completed',run_attempt:1,conclusion:'success',updated_at:new Date().toISOString()};
const jobs=['scope','build-preflight','visual-smoke','studio-admin-flows (1)','studio-admin-flows (2)',
  'reader-surface-suites (1)','browser-release-gate'].map(name=>({
    name,run_id:87,status:'completed',conclusion:'success',steps:['Browser evidence '+marker,
      'Require every applicable browser job to pass',partitions,'Verify the production predecessor before merge']
      .map(name=>({name,conclusion:'success'}))}));
const api=(record=run,results=jobs)=>path=>{
  if(path==='workflows/visual-smoke.yml/runs?event=pull_request&head_sha='+before+'&per_page=10')
    return {total_count:1,workflow_runs:[record]};
  assert.equal(path,'runs/87/attempts/1/jobs?per_page=100');
  return {total_count:jobs.length,jobs:results};
};
const select=()=>({browserSpecs:hourDetailSpecs,hourDetailOnly:true,reasons:['verified Calendar prose: hours']});
const attempt=(get=api(),git=fixture(),ctx=context,p=plan)=>planBrowserEvidence(p,ctx,matrices,select,get,git);
const {receipt,marker:chained}=attempt();
assert.equal(chained,undefined);
assert.deepEqual(receipt.specs,plan.browserSpecs.slice(2));
const verified=validateTestPlan({...plan,browserReuse:receipt});
checkReuse(verified,context,api(),fixture(),select);
assert.throws(()=>checkReuse({...verified,browserReuse:{...receipt,specs:[hourDetailSpecs[0]]}},context,api(),fixture(),select),/Changed browser dependencies/u);
assert.throws(()=>checkReuse(verified,context,api(),fixture(),()=>({...select(),browserSpecs:plan.browserSpecs})));
assert.deepEqual(planBrowserEvidence(verified,prior,matrices,select,api(),fixture()),{});
assert.deepEqual(freshBrowserSpecs(verified),hourDetailSpecs);
const cases=plan.browserSpecs.map(f=>f+' › exercise');
assert.deepEqual(affectedBrowserIdentities(cases,verified),cases.slice(0,2));
assert.deepEqual(affectedBrowserIdentities(cases,plan),cases);
assert.deepEqual(attempt(api(),fixture('docs/qa/notes.md')).receipt.specs,plan.browserSpecs);
assert.deepEqual(unaffectedSpecs(plan,{incoming:['apps/web/src/features/learn/LearnExperience.tsx'],oldBase},
  ()=>({browserSpecs:['tests/visual/astro-101-learn.spec.ts'],reasons:[]})),plan.browserSpecs);
for(const file of ['api/_lib/calendar-hour-timing.ts','apps/web/src/services/ephemeris.ts','package-lock.json',
    'playwright.config.ts','.github/workflows/visual-smoke.yml','tests/helpers/calendar-hour-readings.mts',
    'apps/web/src/App.tsx',plan.files[0],'unknown.txt']){
  assert(!attempt(api(),fixture(file)).receipt,file);
}
assert(!attempt(api(),fixture(hourFile,true)).receipt);
assert(!attempt(()=>{throw Error('Actions unavailable');}).receipt);
assert(!attempt(api(),fixture(),prior).receipt);
assert(!attempt(api(),fixture(),{...context,event:{...context.event,number:13}}).receipt);
assert(!attempt(api(),fixture(),context,{...plan,browserSpecs:hourDetailSpecs}).receipt);
const fork=structuredClone(context);
fork.event.pull_request.head.repo={full_name:'fork/app'};
assert(!attempt(api(),fixture(),fork).receipt);
for(const change of [{run_attempt:2},{path:'another.yml'},{event:'push'},{head_sha:head},{conclusion:'failure'},
    {updated_at:new Date(0).toISOString()},{status:'in_progress'},{head_repository:{full_name:'fork/app'}}]){
  assert(!attempt(api({...run,...change})).receipt);
}
for(const results of [jobs.slice(1),jobs.filter(j=>j.name!=='studio-admin-flows (2)'),
    jobs.map(j=>j.name==='browser-release-gate'?{...j,steps:[]}:j),
    ...['skipped','failure','cancelled'].map(conclusion=>jobs.map(j=>j.name==='visual-smoke'?{...j,conclusion}:j))]){
  assert(!attempt(api(run,results)).receipt);
  assert.throws(()=>checkReuse(verified,context,api(run,results),fixture(),select));
}
assert.throws(()=>checkReuse({...verified,browserReuse:{...receipt,run:99}},context,api(),fixture(),select));
assert.throws(()=>validateTestPlan({...plan,browserReuse:{...receipt,specs:['unselected']}}));
assert.throws(()=>affectedTestPlan({CI_AFFECTED_TEST_PLAN:JSON.stringify(verified),GITHUB_EVENT_NAME:'push'}));
for(const event of ['schedule','push','workflow_dispatch'])assert.equal(browserContext({GITHUB_EVENT_NAME:event}),undefined);
const stale={...run,conclusion:'failure'};
const staleJobs=structuredClone(jobs);
const gate=staleJobs.at(-1);
gate.conclusion='failure';
gate.steps.at(-1).conclusion='failure';
gate.steps.push({name:'Main advanced after browser verification',conclusion:'success'});
assert.deepEqual(attempt(api(stale,staleJobs)).receipt,receipt);
checkReuse(verified,context,api(stale,staleJobs),fixture(),select);
for(const change of [
  entries=>entries.at(-1).steps.pop(),
  entries=>entries.at(-1).steps[1].conclusion='skipped',
  entries=>entries.at(-1).steps[2].conclusion='cancelled',
  entries=>entries.at(-1).steps[3].conclusion='skipped',
  entries=>entries.at(-1).steps[2].name='Browser partitions '+partitionKey(['visual-smoke']),
  entries=>entries.at(-1).steps[4].conclusion='skipped',
  entries=>entries[3].name='studio-admin-flows (7)',
  entries=>entries.at(-1).steps.push({name:'cleanup',conclusion:'failure'}),
  entries=>entries[2].conclusion='failure',
  entries=>entries[1].conclusion='skipped',
  entries=>entries[3].status='in_progress'
]){
  const altered=structuredClone(staleJobs);
  change(altered);
  assert(!attempt(api(stale,altered)).receipt);
  assert.throws(()=>checkReuse(verified,context,api(stale,altered),fixture(),select));
}

const sparseJobs=jobs.filter(j=>j.name!=='studio-admin-flows (2)');
const sparse=structuredClone(sparseJobs);
const one=evidenceJobs(plan,{...matrices,'studio-admin-flows':[1]});
sparse.at(-1).steps[2].name='Browser partitions '+partitionKey(one);
const sparseApi=api(run,sparse);
const sparseGet=path=>{const result=sparseApi(path);return result.jobs?{...result,total_count:sparse.length}:result;};
assert.deepEqual(attempt(sparseGet).receipt.jobs,one.sort());
const docs={incoming:['docs/qa/release-queue.md']};
const layout={...plan,browserJobs:['sky-summary','design-handoff','studio-admin-flows']};
const catalog={'sky-summary':plan.browserSpecs.slice(0,2),'design-handoff':plan.browserSpecs.slice(2)};
assert.deepEqual(reusableFiles(layout,docs,null,catalog),[plan.browserSpecs[3]]);
assert.throws(()=>reusableFiles(layout,docs,null,{}));
assert.throws(()=>partitionKey(['same','same']));
const uiFile='apps/web/src/styles/horoscopes.css';
const uiSelect=()=>({browserSpecs:[plan.browserSpecs[2]],reasons:['verified UI presentation: '+uiFile]});
const incoming={incoming:[uiFile],oldBase};
assert.deepEqual(unaffectedSpecs(plan,incoming,uiSelect),plan.browserSpecs.filter((_,i)=>i!==2));
for(const patch of [{postgres:true},{variables:true},{weeklyPostgres:true},{reasons:[]},{browserSpecs:[]},
  {reasons:['shared or unmapped UI: '+uiFile]}]){
  assert.deepEqual(unaffectedSpecs(plan,incoming,()=>({...uiSelect(),...patch})),[]);
}
const mixed={...plan,files:['apps/web/src/styles/full-chart.css','tests/visual/full-chart-reports.spec.ts'],
  browserCases:{[plan.browserSpecs[0]]:[2,5]},reasons:['shared or unmapped UI: apps/web/src/styles/full-chart.css']};
const uiMarker=planBrowserEvidence({...mixed,head:before,base:oldBase},prior,matrices,null,null,fixture()).marker;
assert(uiMarker && uiMarker!==marker);
const uiJobs=structuredClone(staleJobs);
uiJobs.at(-1).steps[0].name='Browser evidence '+uiMarker;
const uiGet=api(stale,uiJobs);
const uiReceipt=planBrowserEvidence(mixed,context,matrices,uiSelect,uiGet,fixture(uiFile)).receipt;
assert.deepEqual(uiReceipt.specs,[plan.browserSpecs[1],plan.browserSpecs[3]]);
const proven=validateTestPlan({...mixed,browserReuse:uiReceipt});
checkReuse(proven,context,uiGet,fixture(uiFile),uiSelect);
assert.deepEqual(freshBrowserSpecs(proven),[plan.browserSpecs[0],plan.browserSpecs[2]]);
assert.throws(()=>validateTestPlan({...mixed,browserReuse:{...uiReceipt,specs:[plan.browserSpecs[0]]}}));
assert(!planBrowserEvidence({...mixed,browserCases:{[plan.browserSpecs[0]]:[8]}},context,matrices,uiSelect,uiGet,fixture(uiFile)).receipt);
const variants=validateTestPlan({...mixed,browserVariants:{[plan.browserSpecs[0]]:{2:['mobile','desktop']}}});
assert(!planBrowserEvidence(variants,context,matrices,uiSelect,uiGet,fixture(uiFile)).receipt);
const variantMarker=planBrowserEvidence({...variants,head:before,base:oldBase},prior,matrices,null,null,fixture()).marker;
assert(variantMarker && variantMarker!==uiMarker);
assert.deepEqual(freshBrowserSpecs(validateTestPlan({...variants,browserReuse:uiReceipt})),freshBrowserSpecs(proven));
assert(!planBrowserEvidence({...mixed,browserJobs:['unregistered']},prior,matrices,uiSelect,uiGet,fixture()).marker);
console.log('PASS browser evidence, complete shards, disjoint merges, stale inputs and gate rejection');
