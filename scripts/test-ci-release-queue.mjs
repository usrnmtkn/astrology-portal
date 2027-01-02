import assert from 'node:assert/strict';
import {admit,apiVersion,candidate,checkReady,observe,submit} from './ci-release-queue.mjs';

const repo='usrnmtkn/astrology-portal',base='a'.repeat(40),head='b'.repeat(40),next='c'.repeat(40);
const ticket=candidate('52',head,base);
assert.equal(apiVersion('pulls/52'),'2022-11-28');
assert.equal(apiVersion('pulls/52/merge'),'2022-11-28');
assert.equal(apiVersion('actions/workflows/release-queue.yml/dispatches'),'2026-03-10');
const required=['browser-release-gate','content-studio-api','project-privacy'];
const ok={status:'completed',conclusion:'success'};
for(const args of [['0',head,base],['52;echo',head,base],['1','HEAD',base],['1',head,head],['1',head,'main']])
  assert.throws(()=>candidate(...args));

function fixture(){
  const data={
    pr:{number:52,state:'open',merged:false,draft:false,mergeable:true,mergeable_state:'clean',
      base:{repo:{full_name:repo},ref:'main',sha:base},head:{repo:{full_name:repo},sha:head}},
    rules:[{type:'required_status_checks',parameters:{strict_required_status_checks_policy:true,
      required_status_checks:required.map(context=>({context}))}}],
    checks:{total_count:3,check_runs:required.map(name=>({...ok,name,head_sha:head,app:{slug:'github-actions'}}))},
    status:{total_count:1,state:'success',sha:head},main:base,
    run:{id:62,path:'.github/workflows/release-queue.yml',head_branch:'main',head_sha:base,run_attempt:1,
      display_title:'Release #52 @ '+head,event:'workflow_dispatch',status:'queued'},
    jobs:{total_count:1,jobs:[{name:'release',run_id:62,status:'in_progress',steps:[
      {name:'Verify release candidate',...ok},{name:'Await owner merge',status:'in_progress'}]}]},
    deployments:[],merges:[],submissions:[],time:0,tree:'same'
  };
  const api=(path,method='GET',body)=>{
    if(method==='POST'){
      assert.equal(path,'actions/workflows/release-queue.yml/dispatches');
      assert.deepEqual(body,{ref:'main',inputs:ticket});
      data.submissions.push(body);return {workflow_run_id:62};
    }
    if(method==='PUT'){
      assert.equal(path,'pulls/52/merge');
      assert.deepEqual(body,{sha:head,merge_method:'squash'});
      assert.equal(data.run.status,'in_progress');
      assert.equal(data.main,base);
      assert.equal(data.pr.merged,false);
      data.merges.push(body);
      data.main=next;
      data.pr={...data.pr,merged:true,state:'closed',merge_commit_sha:next};
      return {merged:true,sha:next};
    }
    assert.equal(method,'GET');
    if(path==='pulls/52')return data.pr;
    if(path==='rules/branches/main')return data.rules;
    if(path==='git/ref/heads/main')return {object:{sha:data.main}};
    if(path==='commits/'+head+'/check-runs?filter=latest&per_page=100')return data.checks;
    if(path==='commits/'+head+'/status')return data.status;
    if(path==='actions/runs/62')return data.run;
    if(path==='actions/runs/62/attempts/1/jobs?per_page=100')return data.jobs;
    if(path==='git/commits/'+next)return {parents:[{sha:base}],tree:{sha:data.tree}};
    if(path==='git/commits/'+head)return {tree:{sha:'same'}};
    throw Error(path);
  };
  const advance=async ms=>{data.time+=ms};
  const env={api,now:()=>data.time,pause:advance,report:()=>{},production:async(r,s,options)=>{
    assert.deepEqual(options,s===next?{timeout:30*60_000}:undefined);
    assert.equal(r,repo);assert.equal(s,data.main);data.deployments.push(s);
  }};
  return {data,env,advance};
}

for(const block of [
  d=>d.pr.draft=true,d=>d.pr.state='closed',d=>d.pr.head.repo.full_name='fork',
  d=>d.pr.base.ref='feature',d=>d.pr.base.sha=next,d=>d.main=next,d=>d.pr.head.sha=next,
  d=>d.pr.mergeable_state='blocked',d=>d.pr.mergeable=false,d=>d.status.state='pending',
  d=>d.rules[0].parameters.strict_required_status_checks_policy=false,
  d=>d.rules[0].parameters.required_status_checks.pop(),d=>d.checks.total_count++,
  d=>d.checks.check_runs[0].app.slug='other',d=>d.checks.check_runs[0].head_sha=next,
  d=>d.checks.check_runs[2].conclusion='skipped',d=>d.checks.check_runs[1].conclusion='failure'
]){
  const {data,env}=fixture();
  block(data);
  assert.throws(()=>checkReady(ticket,env.api));
  await assert.rejects(submit(ticket,env));
  assert.deepEqual(data.submissions,[]);
}

{
  const {env,data,advance}=fixture();
  let admitted=false;
  const title=data.run.display_title;
  delete data.run.display_title;
  const result=await submit(ticket,{...env,pause:async ms=>{
    await advance(ms);
    if(data.time<30000){
      assert.equal(data.merges.length,0);
      if(data.time>=6000)data.run.display_title=title;
      return;
    }
    if(!admitted){
      await admit(ticket,env);
      admitted=true;
      data.run.status='in_progress';
    }else{
      assert.equal(await observe(ticket,env),next);
      Object.assign(data.run,ok);
    }
  }});
  assert.equal(result,next);
  assert.equal(data.merges.length,1);
  assert.deepEqual(data.deployments,[base,next]);
  await assert.rejects(submit(ticket,env));
  assert.equal(data.merges.length,1);
  data.tree='different';
  await assert.rejects(observe(ticket,env),/tree mismatch/u);
  data.tree='same';
  const sha=data.pr.merge_commit_sha;
  delete data.pr.merge_commit_sha;
  await assert.rejects(observe(ticket,env),{code:'ERR_ASSERTION'});
  data.pr.merge_commit_sha=sha;
  await assert.rejects(observe(ticket,{...env,production:async()=>{throw Error('deployment')}}),/deployment/u);
}
{
  const {data,env}=fixture();
  data.run.display_title='other';
  await assert.rejects(submit(ticket,env),/Unexpected queue revision/u);
  assert.equal(data.time,15000);
  assert.equal(data.submissions.length,1);
  assert.deepEqual(data.merges,[]);
}
for(const change of [
  d=>d.main=next,d=>d.pr.draft=true,d=>d.pr.head.sha=next,d=>d.pr.mergeable_state='blocked',
  d=>d.run.run_attempt=2,d=>d.run.head_sha=next,d=>d.run.path='wrong',d=>d.run.status='completed',d=>d.run.display_title='other',
  d=>d.jobs.jobs[0].steps[0].conclusion='failure',d=>d.jobs.jobs[0].steps[1].status='queued',
  d=>d.checks.check_runs[0].conclusion='cancelled'
]){
  const {data,env,advance}=fixture();
  await assert.rejects(submit(ticket,{...env,pause:async ms=>{
    await advance(ms);
    data.run.status='in_progress';change(data);
    if(data.time>30000)data.run.status='completed';
  }}));
  assert.equal(data.merges.length,0);
}
{
  const {data,env}=fixture();
  await assert.rejects(observe(ticket,env),/expired/u);
  await assert.rejects(admit(ticket,{...env,production:async()=>{data.main=next;}}),/advanced/u);
  assert.deepEqual(data.merges,[]);
}
{
  const {data,env,advance}=fixture();
  await assert.rejects(submit(ticket,{...env,pause:async ms=>{
    await advance(ms);
    data.main=next;
  }}),/advanced while waiting/u);
  assert.equal(data.time,60000);
  assert.equal(data.merges.length,0);
}
{
  const {data,env,advance}=fixture();
  await assert.rejects(submit(ticket,{...env,pause:async ms=>{
    await advance(ms);
    if(data.merges.length)Object.assign(data.run,{status:'completed',conclusion:'failure'});
    else data.run.status='in_progress';
  }}),/Queue failed/u);
  assert.equal(data.merges.length,1);
}
console.log('PASS release queue');
