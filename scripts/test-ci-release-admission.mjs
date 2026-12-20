import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {releaseAdmissionCondition, releaseAdmitted, requireReleaseAdmission} from './ci-release-admission.mjs';

const context = {eventName:'pull_request',ref:'refs/pull/42/merge',refType:'branch',prNumber:42};
const cases = [
  [context, true],
  [{...context, prNumber:43, ref:'refs/pull/43/merge'}, true],
  [{...context, eventName:'pull_request_target',ref:'refs/heads/main'}, false],
  [{...context, eventName:'push', ref:'refs/heads/feature/first'}, false],
  [{...context, eventName:'push', ref:'refs/heads/main'}, true],
  [{...context, eventName:'schedule', ref:'refs/heads/main'}, true],
  [{...context, eventName:'schedule', ref:'refs/heads/other'}, false],
  [{...context, eventName:'workflow_dispatch', ref:'refs/heads/main'}, true],
  [{...context, eventName:'workflow_dispatch', ref:'refs/heads/feature/first'}, false],
  [{...context, eventName:'workflow_dispatch', ref:'refs/tags/feature/first',refType:'tag'}, false],
  [{...context, eventName:'workflow_dispatch', ref:'refs/tags/main',refType:'tag'}, false],
];
// GitHub string equality is case-insensitive; do not model it with JS equality.
const atom="(?:String\\([^)]*\\)|[A-Za-z][A-Za-z0-9_.]*|'[^']*')";
const expression=releaseAdmissionCondition.replace(new RegExp(`(${atom})\\s*([!=]=)\\s*(${atom})`,'gu'),(_,left,operator,right)=>`${operator==='!='?'!':''}equal(${left},${right})`);
const equal=(left,right)=>typeof left==='string'&&typeof right==='string'?left.toLowerCase()===right.toLowerCase():left===right;
for(const [input, expected] of cases) {
  assert.equal(releaseAdmitted(input), expected);
  const github={ref:input.ref,ref_type:input.refType,event_name:input.eventName,event:{pull_request:{number:input.prNumber}}};
  const evaluate=new Function('github','equal',`return ${expression};`);
  assert.equal(evaluate(github,equal),expected,'pre-runner condition must agree with required-gate admission');
  if(expected) assert.doesNotThrow(()=>requireReleaseAdmission(input));
  else assert.throws(()=>requireReleaseAdmission(input),/Unsupported validation event/u);
}

for(const prNumber of [null,0,-1,'42'])assert.throws(()=>requireReleaseAdmission({...context,prNumber}));
const workflows=JSON.parse(execFileSync('ruby',['-ryaml','-rjson','-rdate','-e',"puts JSON.generate(Dir['.github/workflows/*.yml'].to_h { |f| [f, YAML.safe_load(File.read(f), permitted_classes:[Date,Time], aliases:true)] })"],{encoding:'utf8'}));
const aggregateNames=new Set(['content-studio-api','browser-release-gate','project-privacy']);
const groups=new Set();
let protectedRoots=0;
for(const [file,workflow] of Object.entries(workflows)) {
  const triggers=workflow.on ?? workflow.true;
  if(triggers && Object.hasOwn(triggers,'push') && !Object.hasOwn(triggers,'pull_request')) {
    assert.deepEqual(triggers.push?.branches,['main'],`${file}: automatic feature pushes must use PR admission instead of duplicating PR CI`);
  }
  if(!triggers || !Object.hasOwn(triggers,'pull_request')) continue;
  assert(!JSON.stringify(workflow).includes('RELEASE_ACTIVE_PR'),file+': PR validation cannot depend on a shared variable');
  for(const [name,job] of Object.entries(workflow.jobs)) {
    if(aggregateNames.has(name)) {
      assert(!String(job.if ?? '').includes('vars.'),`${file}: required gate must not skip admission`);
      assert(job.steps.some(step=>step.run==='node scripts/ci-release-admission.mjs' && !step.if && !step['continue-on-error']),`${file}: required gate must verify its event`);
      continue;
    }
    if(job.needs==='writing-scope') {
      assert.equal(workflow.jobs['writing-scope'].uses,'./.github/workflows/calendar-detail-scope.yml');
      assert(String(workflow.jobs['writing-scope'].if).includes(releaseAdmissionCondition));
      if (name==='auth-access') {
        assert(job.steps.some(step=>step.run==='npm run test:auth-access' && !step.if));
        assert(job.steps.some(step=>step.run==='npm run qa:auth-access' && step.if==="needs.writing-scope.outputs.verified != 'true'"));
      } else assert.equal(job.if,"needs.writing-scope.outputs.verified != 'true'");
      protectedRoots++;
      continue;
    }
    if(job.needs) continue;
    assert(String(job.if).includes(releaseAdmissionCondition),`${file}/${name}: heavy root job is missing pre-runner admission`);
    protectedRoots++;
  }
  assert.equal(workflow.concurrency?.['cancel-in-progress'],true,`${file}: newer revisions must cancel unfinished superseded checks`);
  const group=workflow.concurrency.group;
  const groupFor=(pr,sha,event)=>group.replace('${{ github.event.pull_request.number || github.sha }}',pr||sha)
    .replace('${{ github.event_name }}',event).toLowerCase();
  const current=groupFor(42,'a','pull_request');
  assert(!groups.has(current),file+': a second workflow must not cancel another suite');
  groups.add(current);
  assert.equal(current,groupFor(42,'b','pull_request'));
  assert.notEqual(current,groupFor(43,'a','pull_request'));
  assert.notEqual(groupFor(null,'a','push'),groupFor(null,'b','push'));
  assert.notEqual(groupFor(null,'a','push'),groupFor(null,'a','workflow_dispatch'));
}
const finalGate=workflows['.github/workflows/visual-smoke.yml'].jobs['browser-release-gate'];
const handoff=finalGate.steps.at(-1);
assert.equal(handoff.run,'node scripts/ci-production-handoff.mjs');
assert.equal(handoff.if,"github.event_name == 'pull_request' && github.base_ref == 'main'");
assert.equal(handoff.env.EXPECTED_MAIN,'${{ github.event.pull_request.base.sha }}');
assert.equal(handoff.env.GH_TOKEN,'${{ github.token }}');
assert(!handoff['continue-on-error']);
assert.deepEqual(finalGate.permissions,{contents:'read',actions:'read',deployments:'read'});
assert.equal(finalGate.steps.at(-2).run,'node scripts/check-browser-release-gate.mjs');
const archive=workflows['.github/workflows/personal-transit-writer-verify.yml'];
assert(Object.hasOwn(archive.on ?? archive.true,'workflow_dispatch'),'Legacy source snapshots remain available on explicit dispatch');
assert.equal(archive.jobs['source-snapshot'].if,"${{ github.ref_type == 'branch' && github.ref == 'refs/heads/feat/personal-transit-ai-writer-20260917' }}",'Manual archival must preserve its original branch scope');
for(const [file,name] of [['.github/workflows/content-studio-api.yml','content-studio-api'],['.github/workflows/visual-smoke.yml','browser-release-gate']]) {
  const workflow=workflows[file];
  const events=workflow.on ?? workflow.true;
  assert.equal(events.schedule?.length,1,'A nightly full regression must be scheduled');
  assert.equal(workflow.permissions.contents,'read');
  assert(workflow.jobs.scope.steps.some(step=>step.id==='scope'&&step.env.EVENT_NAME==='${{ github.event_name }}'&&step.run==='node scripts/ci-affected-tests.mjs'));
  assert.equal(workflows[file].jobs[name].if,'${{ !cancelled() }}','required aggregate must inspect skipped or failed dependencies');
}
assert(protectedRoots>=18,'expected the complete PR workflow catalog');
await import('./test-ci-production-handoff.mjs');
console.log(`PASS ${cases.length} admission scenarios and ${protectedRoots} pre-runner workflow roots`);
