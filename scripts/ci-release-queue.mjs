import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {postMergeTimeoutMs,verifyProduction} from './ci-production-handoff.mjs';

const repo='usrnmtkn/astrology-portal';
const workflow='release-queue.yml';
const required=['browser-release-gate','content-studio-api','project-privacy'];
const revision=/^[a-f0-9]{40}$/u;

export function apiVersion(path) {
  return path.startsWith('pulls/')?'2022-11-28':'2026-03-10';
}

function request(path,method='GET',body) {
  const data=execFileSync('gh',['api','--hostname','github.com','--method',method,
    '-H','X-GitHub-Api-Version: '+apiVersion(path),'repos/'+repo+'/'+path,...(body?['--input','-']:[])],
    {encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024,input:body?JSON.stringify(body):undefined,stdio:['pipe','pipe','inherit']});
  return JSON.parse(data);
}

export function candidate(pr,head,base) {
  assert(/^[1-9]\d*$/u.test(pr)&&Number.isSafeInteger(Number(pr)),'PR number');
  assert.match(head,revision);
  assert.match(base,revision);
  assert.notEqual(head,base);
  return {pr:String(pr),head,base};
}

function checkPR(p,ticket) {
  assert.equal(String(p.number),ticket.pr);
  assert.equal(p.head.repo.full_name,repo);
  assert.equal(p.base.repo.full_name,repo);
  assert.equal(p.base.ref,'main');
  assert.equal(p.head.sha,ticket.head,'PR head changed');
  assert.equal(p.base.sha,ticket.base,'Main advanced');
  assert(p.draft===false && p.state==='open' && p.merged===false,'PR must be ready and open');
}

export function checkReady(ticket,get=request) {
  const {pr,head,base}=ticket;
  const p=get('pulls/'+pr);
  checkPR(p,ticket);
  assert(p.mergeable===true && p.mergeable_state==='clean','Protected merge is not ready');
  const rules=get('rules/branches/main');
  assert(rules.some(r=>r.type==='required_status_checks' && r.parameters.strict_required_status_checks_policy===true &&
    required.every(name=>r.parameters.required_status_checks.some(c=>c.context===name))),'Strict main checks required');
  const {total_count,check_runs}=get('commits/'+head+'/check-runs?filter=latest&per_page=100');
  assert.equal(total_count,check_runs.length,'Incomplete check list');
  for(const name of required) {
    const found=check_runs.filter(c=>c.name===name);
    assert(found.length===1 && found[0].app.slug==='github-actions' && found[0].conclusion==='success',name);
  }
  assert(check_runs.every(c=>c.head_sha===head && c.status==='completed' &&
    ['success','neutral','skipped'].includes(c.conclusion)),'Pending or failed checks');
  const status=get('commits/'+head+'/status');
  assert(status.sha===head && (status.total_count===0||status.state==='success'),'Commit status');
  assert.equal(get('git/ref/heads/main').object.sha,base,'Main advanced');
}

export async function admit(ticket,{api=request,production=verifyProduction}={}) {
  checkReady(ticket,api);
  await production(repo,ticket.base);
  checkReady(ticket,api);
}

export async function observe(ticket,{api=request,production=verifyProduction,pause=sleep,now=Date.now}={}) {
  const deadline=now()+180000;
  while(now()<deadline){
    const p=api('pulls/'+ticket.pr);
    if(p.merged===true) {
      assert.equal(p.head.sha,ticket.head);
      const sha=p.merge_commit_sha;
      assert.match(sha,revision);
      const commit=api('git/commits/'+sha);
      assert.deepEqual(commit.parents.map(x=>x.sha),[ticket.base]);
      assert.equal(commit.tree.sha,api('git/commits/'+ticket.head).tree.sha,'Merged tree mismatch');
      await production(repo,sha,{timeout:postMergeTimeoutMs});
      return sha;
    }
    checkPR(p,ticket);
    await pause(6000);
  }
  throw Error('Owner merge expired');
}

function admitted(run,api) {
  const {jobs,total_count}=api('actions/runs/'+run.id+'/attempts/1/jobs?per_page=100');
  if(!jobs.length)return false;
  assert.equal(total_count,1);
  const [job]=jobs;
  assert(job.run_id===run.id && job.name==='release');
  return job.status==='in_progress' && job.steps.some(s=>s.name==='Verify release candidate'&&s.conclusion==='success') &&
    job.steps.some(s=>s.name==='Await owner merge'&&s.status==='in_progress');
}

// Only the local owner sends the protected merge request. The hosted job has
// read-only access and holds the concurrency group through deployment.
export async function submit(ticket,{api=request,pause=sleep,now=Date.now,report=console.log}={}) {
  checkReady(ticket,api);
  const {workflow_run_id:id}=api('actions/workflows/'+workflow+'/dispatches','POST',{ref:'main',inputs:ticket});
  assert(Number.isSafeInteger(id)&&id>0,'Missing queue run ID');
  report({run:id,pr:ticket.pr,head:ticket.head});
  const path='actions/runs/'+id;
  const matches=r=>r.id===id && r.run_attempt===1 && r.event==='workflow_dispatch' &&
    r.path==='.github/workflows/'+workflow && r.head_branch==='main' && r.head_sha===ticket.base &&
    r.display_title==='Release #'+ticket.pr+' @ '+ticket.head;
  const read=async (retries=0)=>{
    let r=api(path);
    while(!matches(r) && retries>0 && ['requested','waiting','pending','queued','in_progress'].includes(r.status)){
      retries--;
      await pause(3000);
      r=api(path);
    }
    assert(matches(r),'Unexpected queue revision');
    return r;
  };
  const deadline=now()+3*60*60_000;
  let merged,checkBaseAt=0,initial=true;
  while(now()<deadline){
    const run=await read(initial?5:0);
    initial=false;
    if(run.status==='completed'){
      assert(run.conclusion==='success' && merged,'Queue failed or expired. Check the exact PR and deployment before retrying.');
      return merged;
    }
    if(!merged && now()>=checkBaseAt){
      assert.equal(api('git/ref/heads/main').object.sha,ticket.base,'Main advanced while waiting');
      checkBaseAt=now()+60000;
    }
    if(!merged && run.status==='in_progress' && admitted(run,api)){
      checkReady(ticket,api);
      assert((await read()).status==='in_progress' && admitted(run,api),'Queue admission expired');
      const result=api('pulls/'+ticket.pr+'/merge','PUT',{sha:ticket.head,merge_method:'squash'});
      assert(result.merged===true);
      assert.match(result.sha,revision);
      merged=result.sha;
      report({run:id,merged});
    }
    await pause(merged?20000:10000);
  }
  throw Error('Queue timeout');
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href){
  const [command,...args]=process.argv.slice(2);
  if(command==='submit'){
    assert(!process.env.GITHUB_ACTIONS && args.length===3,'submit <pr> <approved-head> <tested-main>');
    const ticket=candidate(...args);
    const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
    assert.equal(git('rev-parse','HEAD'),ticket.head);
    assert.equal(git('status','--porcelain'),'');
    assert.equal(git('merge-base',ticket.base,ticket.head),ticket.base);
    console.log({verified:await submit(ticket)});
  } else {
    const env=process.env;
    assert(env.GITHUB_REPOSITORY===repo && env.GITHUB_EVENT_NAME==='workflow_dispatch' &&
      env.GITHUB_REF==='refs/heads/main' && env.GITHUB_RUN_ATTEMPT==='1' && env.GITHUB_SHA===env.RELEASE_BASE);
    const ticket=candidate(env.RELEASE_PR,env.RELEASE_HEAD,env.RELEASE_BASE);
    assert(['verify','observe'].includes(command));
    if(command==='verify')await admit(ticket);
    else await observe(ticket);
  }
}
