import assert from 'node:assert/strict';
import {browserContext,checkReuse} from './ci-browser-reuse.mjs';
import { pathToFileURL } from 'node:url';
import {affectedTestPlan,validateTestPlan} from './ci-test-plan.mjs';

export function checkBrowserReleaseGate(needs,plan=JSON.parse(needs.scope?.outputs?.test_plan??'null'),select) {
  assert.equal(needs.scope?.result, 'success', 'Browser scope must succeed');
  assert(Object.keys(needs).length > 1, 'Browser gate must include its test jobs');
  validateTestPlan(plan);
  if(plan.browserReuse){
    assert.deepEqual(JSON.parse(needs.scope.outputs.test_plan),plan);
    checkReuse(plan,browserContext(),undefined,undefined,select);
  }
  assert.equal(needs['build-preflight']?.result,plan.browserJobs.length?'success':'skipped','Selected browser work requires a passing build and bundle preflight');
  for(const job of plan.browserJobs)assert.equal(needs[job]?.result,'success',`${job}: selected browser job must succeed`);
  for (const [job, value] of Object.entries(needs)) {
    assert(['success', 'skipped'].includes(value.result), `${job}: ${value.result}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const plan=affectedTestPlan();
  const select=plan?.browserReuse ? (await import('./ci-affected-tests.mjs')).createAffectedPlan : undefined;
  checkBrowserReleaseGate(JSON.parse(process.env.BROWSER_JOB_RESULTS ?? '{}'),plan,select);
  console.log('PASS all applicable browser release jobs');
}
