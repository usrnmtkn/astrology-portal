import assert from 'node:assert/strict';
import {browserContext,checkReuse} from './ci-browser-reuse.mjs';
import { pathToFileURL } from 'node:url';
import {affectedTestPlan,validateTestPlan} from './ci-test-plan.mjs';
import {validateSmallRun,smallRunReceipt} from './ci-small-browser.mjs';

export function expectedBrowserResult(job,needs,plan) {
  const output={'studio-admin-flows':'studio_admin_shards','reader-surface-suites':'reader_surface_shards'}[job];
  if(!output||!plan.browserReuse||needs.scope.outputs[output]!=='[]')return 'success';
  // checkReuse verifies the original GitHub runs first. Require both planners
  // to agree and a prior job for this suite before accepting a skipped job.
  assert(plan.browserReuse.jobs.includes(job+' (1)'),'Missing prior job for '+job);
  const matrix=JSON.parse(needs['build-preflight'].outputs.browser_matrix);
  assert.deepEqual(matrix[job],[],'Fresh browser work cannot be skipped');
  return 'skipped';
}

export function checkBrowserReleaseGate(needs,plan=JSON.parse(needs.scope?.outputs?.test_plan??'null'),select,catalog) {
  assert.equal(needs.scope?.result, 'success', 'Browser scope must succeed');
  assert(Object.keys(needs).length > 1, 'Browser gate must include its test jobs');
  validateTestPlan(plan);
  if(plan.browserReuse){
    assert.deepEqual(JSON.parse(needs.scope.outputs.test_plan),plan);
    checkReuse(plan,browserContext(),undefined,undefined,select,catalog);
  }
  assert.equal(needs['build-preflight']?.result,plan.browserJobs.length?'success':'skipped','Selected browser work requires a passing build and bundle preflight');
  const packed=needs['build-preflight']?.outputs?.small_plan;
  if(packed) {
    const small=JSON.parse(packed);
    validateSmallRun(plan,small);
    assert.deepEqual(JSON.parse(needs['build-preflight'].outputs.browser_matrix),{});
    assert.equal(needs['small-browser']?.result,'success','Small browser run must pass');
    assert.equal(needs['small-browser'].outputs?.receipt,smallRunReceipt(small),'Missing complete browser receipt');
  } else if(needs['small-browser'])assert.equal(needs['small-browser'].result,'skipped');
  for(const job of plan.browserJobs)assert.equal(needs[job]?.result,packed?'skipped':expectedBrowserResult(job,needs,plan),`${job}: unexpected browser job result`);
  for (const [job, value] of Object.entries(needs)) {
    assert(['success', 'skipped'].includes(value.result), `${job}: ${value.result}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const plan=affectedTestPlan();
  const selector=plan?.browserReuse ? await import('./ci-affected-tests.mjs') : undefined;
  checkBrowserReleaseGate(JSON.parse(process.env.BROWSER_JOB_RESULTS ?? '{}'),plan,selector?.createAffectedPlan,selector?.currentBrowserJobs());
  console.log('PASS all applicable browser release jobs');
}
