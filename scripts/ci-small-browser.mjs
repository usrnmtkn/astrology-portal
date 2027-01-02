import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

// Bound the serial workload by profile-specific executions, not changed files.
export const smallBrowserLimit=8;

export function validateSmallRun(plan,small) {
  assert(!plan.browserReuse&&!plan.hourDetailOnly,'Dedicated browser evidence cannot be combined');
  assert.equal(small.head,plan.head,'Stale browser run');
  assert.deepEqual(small.jobs,plan.browserJobs,'Missing browser job');
  const jobs=new Set(),files=new Set(),profiles=new Set();
  let total=0;
  for(const {job,key,index,tests} of small.commands) {
    assert(plan.browserJobs.includes(job)&&typeof key==='string'&&Number.isSafeInteger(index)&&index>=0);
    const profile=JSON.stringify([job,key,index]);
    assert(!profiles.has(profile),'Duplicate browser profile');
    profiles.add(profile);
    jobs.add(job);
    assert(Array.isArray(tests)&&tests.length&&new Set(tests).size===tests.length,'Empty or duplicate tests');
    for(const test of tests) {
      const file=test.match(/tests\/(?:visual|studio-auth)\/[\w.-]+\.spec\.ts(?= › )/u)?.[0];
      assert(plan.browserSpecs.includes(file),'Unexpected browser spec');
      files.add(file);
      total++;
    }
  }
  assert(plan.browserJobs.every(job=>jobs.has(job)||job==='visual-smoke'),'Missing browser profile');
  assert.deepEqual([...files].sort(),[...plan.browserSpecs].sort(),'Missing browser spec');
  assert(total>0&&total<=smallBrowserLimit&&total===small.total,'Incorrect small browser count');
}

export function smallRunReceipt(small) {
  return createHash('sha256').update(JSON.stringify(small)).digest('hex');
}
