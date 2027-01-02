import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {postMergeTimeoutMs,verifyPredecessor} from './ci-production-handoff.mjs';

const base='a'.repeat(40),other='b'.repeat(40);
const creator={login:'vercel[bot]'};
const timestamp='2026-12-20T09:00:00Z';
const deployment={id:42,creator,environment:'Production',sha:base};
const success={state:'success',creator,created_at:timestamp};
const checks=['reader-recovery-verification.yml','production-report-smoke.yml'].map(file=>({
  head_sha:base,event:'deployment_status',path:'.github/workflows/'+file,
  created_at:timestamp,status:'completed',conclusion:'success'
}));

function fixture({ref=()=>base,latest=()=>deployment,status=()=>success,runs=()=>checks,ok=true,timeout}={}) {
  let elapsed=0,refs=0,reads=0;
  return verifyPredecessor({
    base,timeout,now:()=>elapsed,pause:async ms=>{elapsed+=ms;},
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
assert.equal(await fixture({runs:t=>t>=15*60_000-20_000?checks:[checks[1]]}),42);
const lateReader=t=>t>=15*60_000+39_000?checks:[checks[1]];
await assert.rejects(fixture({runs:lateReader}),/reader-recovery-verification/u);
assert.equal(await fixture({runs:lateReader,timeout:postMergeTimeoutMs}),42);
let lastPoll;
await assert.rejects(fixture({timeout:postMergeTimeoutMs,runs:t=>{
  lastPoll=t;
  return [checks[1]];
}}),/reader-recovery-verification/u);
assert.equal(lastPoll,30*60_000-20_000);
await assert.rejects(fixture({timeout:postMergeTimeoutMs,runs:t=>{
  assert.equal(t,0);
  return [{...checks[0],conclusion:'failure'},checks[1]];
}}),/failed for the deployed/u);
assert.equal(await fixture({status:t=>t?success:{...success,state:'pending'}}),42);
assert.equal(await fixture({runs:t=>t?checks:[]}),42);
await assert.rejects(fixture({ref:()=>other}),{code:'MAIN_ADVANCED',message:/Main advanced/u});
await assert.rejects(fixture({ref:n=>n?other:base}),{code:'MAIN_ADVANCED',message:/Main advanced/u});
await assert.rejects(fixture({ref:()=>undefined}),e=>e.code!=='MAIN_ADVANCED');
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
// Exercise the actual step output used by the failure-only evidence marker.
const dir=mkdtempSync(join(tmpdir(),'ci-handoff-'));
try {
  const output=join(dir,'output');
  for(const [sha,expected] of [[other,'main_advanced=true\n'],['invalid','']]){
    writeFileSync(output,'');
    writeFileSync(join(dir,'gh'),'#!/bin/sh\necho \'{"object":{"sha":"'+sha+'"}}\'\n',{mode:0o700});
    const r=spawnSync(process.execPath,['scripts/ci-production-handoff.mjs'],{
      encoding:'utf8',env:{PATH:dir,GITHUB_REPOSITORY:'owner/app',EXPECTED_MAIN:base,GITHUB_OUTPUT:output}
    });
    assert.equal(r.status,1);
    assert.equal(readFileSync(output,'utf8'),expected);
  }
} finally {rmSync(dir,{recursive:true,force:true});}
console.log('PASS production handoff, stale base, supersession, pending deployment, live check freshness and failure guards');
