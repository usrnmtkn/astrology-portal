import assert from 'node:assert/strict';
import {browserContext,checkReuse,planBrowserEvidence,unaffectedSpecs} from './ci-browser-reuse.mjs';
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
const matrices={studio_admin_shards:'[1,2]',reader_surface_shards:'[1]'};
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
assert(marker?.startsWith('v1 12 '+oldBase+' '+before+' '));
const run={id:87,event:'pull_request',path:'.github/workflows/visual-smoke.yml',head_sha:before,
  head_repository:repoData,repository:repoData,status:'completed',run_attempt:1,conclusion:'success',updated_at:new Date().toISOString()};
const jobs=['scope','build-preflight','visual-smoke','studio-admin-flows (1)','studio-admin-flows (2)',
  'reader-surface-suites (1)','browser-release-gate'].map(name=>({
    name,run_id:87,status:'completed',conclusion:'success',steps:[{name:'Browser evidence '+marker,conclusion:'success'}]}));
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
checkReuse(verified,context,api(),fixture());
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
  assert.throws(()=>checkReuse(verified,context,api(run,results),fixture()));
}
assert.throws(()=>checkReuse({...verified,browserReuse:{...receipt,run:99}},context,api(),fixture()));
assert.throws(()=>validateTestPlan({...plan,browserReuse:{...receipt,specs:['unselected']}}));
assert.throws(()=>affectedTestPlan({CI_AFFECTED_TEST_PLAN:JSON.stringify(verified),GITHUB_EVENT_NAME:'push'}));
for(const event of ['schedule','push','workflow_dispatch'])assert.equal(browserContext({GITHUB_EVENT_NAME:event}),undefined);
console.log('PASS browser evidence, complete shards, disjoint merges, stale inputs and gate rejection');
