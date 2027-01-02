import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';

export const postMergeTimeoutMs=30*60_000;
const liveChecks = ['reader-recovery-verification.yml', 'production-report-smoke.yml'];
const isVercel = item => item.creator?.login === 'vercel[bot]';

// A PR tests independently. Its last required step only observes production.
// GitHub strict status checks close the race between this read and the merge.
export async function verifyPredecessor({base, get, health, pause=sleep, now=Date.now, timeout=15*60_000}) {
  assert.match(base,/^[0-9a-f]{40}$/u);
  const deadline=now()+timeout;
  const assertCurrent=async()=>{
    const ref=await get('git/ref/heads/main');
    assert.match(ref.object.sha,/^[0-9a-f]{40}$/u);
    if(ref.object.sha!==base)throw Object.assign(new Error('Main advanced. Integrate current main and validate the updated PR.'),{code:'MAIN_ADVANCED'});
  };
  const latest=async()=> (await get('deployments?environment=Production&per_page=10'))
    .find(d=>isVercel(d) && d.environment==='Production');
  let waiting='Vercel production deployment';
  while(now()<deadline) {
    await assertCurrent();
    const deployment=await latest();
    if(deployment?.sha===base) {
      assert(Number.isSafeInteger(deployment.id));
      const status=(await get('deployments/'+deployment.id+'/statuses?per_page=1'))[0];
      if(status) {
        assert(isVercel(status),'Unexpected production status author');
        assert(['queued','pending','in_progress','success'].includes(status.state),'Production deployment is '+status.state);
      }
      if(status?.state==='success') {
        const {workflow_runs:runs}=await get('actions/runs?event=deployment_status&head_sha='+base+'&per_page=50');
        const pending=[];
        for(const file of liveChecks) {
          const run=runs.find(r=>r.head_sha===base && r.event==='deployment_status' &&
            r.path==='.github/workflows/'+file && Date.parse(r.created_at)>=Date.parse(status.created_at));
          if(run?.status!=='completed')pending.push(file);
          else assert.equal(run.conclusion,'success',file+' failed for the deployed revision');
        }
        if(!pending.length) {
          const result=await health();
          assert(result.ok===true && result.status==='ok','Production health check failed');
          await assertCurrent();
          assert.equal((await latest())?.id,deployment.id,'Production changed during verification');
          return deployment.id;
        }
        waiting=pending.join(', ');
      }
    }
    await pause(20000);
  }
  throw new Error('Production is not verified. Waiting for '+waiting+'. Retry only this gate after recovery.');
}

export async function verifyProduction(repo,base,{timeout}={}) {
  assert.match(repo,/^[\w.-]+\/[\w.-]+$/u);
  const id=await verifyPredecessor({
    base,timeout,
    get:path=>JSON.parse(execFileSync('gh',['api','repos/'+repo+'/'+path],{
      encoding:'utf8',timeout:20000,maxBuffer:4*1024*1024
    })),
    health:async()=>{
      const response=await fetch('https://tldrastro.vercel.app/api/health',{cache:'no-store',signal:AbortSignal.timeout(15000)});
      assert(response.ok,'Production health HTTP '+response.status);
      return response.json();
    }
  });
  console.log('PASS current main '+base+' reached production, deployment '+id+' and both live checks passed');
  return id;
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href) {
  try {
    await verifyProduction(process.env.GITHUB_REPOSITORY, process.env.EXPECTED_MAIN);
  } catch (error) {
    if(error.code==='MAIN_ADVANCED' && process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'main_advanced=true\n');
    throw error;
  }
}
