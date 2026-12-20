import assert from 'node:assert/strict';
import {verifyPredecessor} from './ci-production-handoff.mjs';

const base='a'.repeat(40),other='b'.repeat(40);
const creator={login:'vercel[bot]'};
const timestamp='2026-12-20T09:00:00Z';
const deployment={id:42,creator,environment:'Production',sha:base};
const success={state:'success',creator,created_at:timestamp};
const checks=['reader-recovery-verification.yml','production-report-smoke.yml'].map(file=>({
  head_sha:base,event:'deployment_status',path:'.github/workflows/'+file,
  created_at:timestamp,status:'completed',conclusion:'success'
}));

function fixture({ref=()=>base,latest=()=>deployment,status=()=>success,runs=()=>checks,ok=true}={}) {
  let elapsed=0,refs=0,reads=0;
  return verifyPredecessor({
    base,timeout:40000,now:()=>elapsed,pause:async ms=>{elapsed+=ms;},
    get:async path=>{
      if(path==='git/ref/heads/main')return {object:{sha:ref(refs++)}};
      if(path.startsWith('deployments?environment=Production'))return [latest(reads++)];
      if(path.startsWith('deployments/42/statuses'))return [status(elapsed)];
      assert(path.includes('actions/runs?event=deployment_status&head_sha='+base));
      return {workflow_runs:runs(elapsed)};
    },
    health:async()=>({ok,status:'ok'})
  });
}
assert.equal(await fixture(),42);
assert.equal(await fixture({status:t=>t?success:{...success,state:'pending'}}),42);
assert.equal(await fixture({runs:t=>t?checks:[]}),42);
await assert.rejects(fixture({ref:()=>other}),/Main advanced/u);
await assert.rejects(fixture({ref:n=>n?other:base}),/Main advanced/u);
await assert.rejects(fixture({latest:n=>n?{...deployment,id:43}:deployment}),/Production changed/u);
for(const item of [{sha:other},{environment:'Preview'},{creator:{login:'another-bot'}}])
  await assert.rejects(fixture({latest:()=>({...deployment,...item})}),/not verified/u);
for(const state of ['inactive','failure','error'])
  await assert.rejects(fixture({status:()=>({...success,state})}),/Production deployment is/u);
await assert.rejects(fixture({ok:false}),/health check failed/u);
for(const patch of [{head_sha:other},{event:'push'},{created_at:'2026-12-19T00:00:00Z'},{status:'queued'}])
  await assert.rejects(fixture({runs:()=>checks.map(r=>({...r,...patch}))}),/not verified/u);
for(const conclusion of ['skipped','cancelled','failure'])
  await assert.rejects(fixture({runs:()=>[checks[0],{...checks[1],conclusion}]}),/failed for the deployed/u);
console.log('PASS production handoff, stale base, supersession, pending deployment, live check freshness and failure guards');
