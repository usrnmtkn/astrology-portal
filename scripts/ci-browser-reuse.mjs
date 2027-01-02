import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {hourEditionFile,hourDetailSpecs} from './ci-test-plan.mjs';

const workflow='.github/workflows/visual-smoke.yml';
const sha=/^[0-9a-f]{40}$/u;
const hour='api/_lib/calendar-planetary-hour-readings.ts';
const phase='apps/web/src/features/calendar/calendarPhaseReadings.ts';
const styles=['apps/web/src/styles/calendar-planetary-hours.css','apps/web/src/styles/lunar-calendar.css'];
const learn='apps/web/src/features/learn/LearnExperience.tsx';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:8000}).trimEnd();
const api=path=>JSON.parse(execFileSync('gh',['api','repos/'+process.env.GITHUB_REPOSITORY+'/actions/'+path],
  {encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:12000,maxBuffer:4*1024*1024}));

export function browserContext(env=process.env) {
  if(env.GITHUB_EVENT_NAME!=='pull_request'||!env.GITHUB_EVENT_PATH)return;
  return {repo:env.GITHUB_REPOSITORY,event:JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')),checkout:env.GITHUB_SHA};
}

// Only the gate on a fresh, same-repository PR may publish this marker.
// Bind the full selection and matrix, including the jobs that own each file.
function evidence(plan,number,base,head) {
  const key=createHash('sha256').update(JSON.stringify([plan.files,plan.browserSpecs,plan.browserJobs,
    plan.browserCases,plan.browserVariants,plan.hourDetailOnly])).digest('hex');
  return ['v3',number,base,head,key].join(' ');
}

const web=/^apps\/web\/src\/(?:(?:components|features)\/[\w/-]+\.tsx|styles\/[\w/-]+\.css)$/u;
const visual=/^tests\/visual\/[\w-]+\.spec\.ts$/u;

const fixed=new Set(['visual-smoke','friends-loading-performance','lunation-source-wiring','connection-transit-sources',
  'sky-placement-studio','key-dates-disclosures','mobile-parity']);
const dynamic=new Set(['studio-admin-flows','reader-surface-suites','client-facing-flows','sky-placement-reader',
  'sky-summary','studio-preview-suites','horoscope-reader','reader-overlays','design-handoff']);

export function evidenceJobs(plan,matrix) {
  return plan.browserJobs.flatMap(job=>{
    if(job==='build-preflight')return [];
    if(fixed.has(job))return [job];
    assert(dynamic.has(job) && Array.isArray(matrix[job]));
    return matrix[job].map(value=>job+' ('+(typeof value==='object'?Object.values(value).join(', '):value)+')');
  });
}

export function partitionKey(jobs) {
  assert.equal(new Set(jobs).size,jobs.length);
  return createHash('sha256').update(JSON.stringify([...jobs].sort())).digest('hex');
}

export function reusableFiles(plan,previous,select,catalog) {
  const reusable=new Set(unaffectedSpecs(plan,previous,select));
  for(const job of plan.browserJobs) {
    if(!dynamic.has(job)||job==='studio-admin-flows'||job==='reader-surface-suites')continue;
    const files=catalog[job].filter(f=>plan.browserSpecs.includes(f));
    assert(files.length);
    if(job==='sky-summary'||files.some(file=>plan.browserCases?.[file])) {
      for(const file of files)reusable.delete(file);
    } else if(files.every(file=>reusable.has(file)))reusable.delete(files[0]);
  }
  return [...reusable];
}

function candidate(plan,{repo,event,checkout},runGit) {
  const pr=event.pull_request;
  assert(repo && pr.head.repo.full_name===repo && pr.base.repo.full_name===repo);
  assert(Number.isSafeInteger(event.number) && event.number>0 && pr.base.ref==='main');
  const head=pr.head.sha,base=pr.base.sha;
  assert([head,base,checkout].every(s=>sha.test(s)) && plan.head===checkout && plan.base===base);
  assert.equal(runGit('merge-base',base,head),base);
  assert.equal(runGit('rev-parse',checkout+'^{tree}'),runGit('rev-parse',head+'^{tree}'));
  assert(plan.browserSpecs.some(spec=>!plan.browserCases?.[spec]) && plan.browserJobs.length);
  assert(plan.browserJobs.every(name=>fixed.has(name)||dynamic.has(name)||name==='build-preflight'));
  assert(!plan.variables && !plan.postgres && !plan.weeklyPostgres);
  const ui=plan.files.some(f=>web.test(f)) && plan.files.every(f=>web.test(f)||visual.test(f));
  const calendar=plan.reasons.some(r=>r.startsWith('verified Calendar '));
  assert(plan.hourDetailOnly || calendar || ui);
  // Do not extend an old result to arbitrary test edits or mixed changes.
  if(calendar && !plan.hourDetailOnly){
    const [file,spec]=plan.files;
    assert(file===hour||file===phase||styles.includes(file));
    if(plan.files.length>1){
      assert.deepEqual(plan.files,[styles[0],hourDetailSpecs[1]]);
      const expectation=/^    await expect\(panel\.locator\("\.planetary-writeup"\)\)\.toHaveCSS\("row-gap", "\d+px"\);$/mu;
      const old=runGit('show',base+':'+spec),current=runGit('show',head+':'+spec);
      assert(old!==current && old.replace(expectation,'')===current.replace(expectation,''));
    }
  }
  return {head,base};
}

export function previousInputs(plan,context,runGit=git) {
  const {head,base}=candidate(plan,context,runGit);
  const {before,action}=context.event;
  assert.equal(action,'synchronize');
  assert(sha.test(before) && before!==head);
  // Only a clean integration of main. Compare both sides of the patch including
  // complete blob IDs, modes, additions and deletions. Refuse conflict edits.
  assert.equal(runGit('rev-list','--parents','-n','1',head),[head,before,base].join(' '));
  const oldBase=runGit('merge-base','--all',before,base);
  assert(sha.test(oldBase) && oldBase!==base);
  const diff=(a,b)=>runGit('diff','--raw','--no-abbrev','--no-renames','-z',a,b);
  assert.equal(diff(oldBase,before),diff(base,head));
  assert.equal(diff(oldBase,base),diff(before,head));
  const incoming=runGit('diff','--name-only','--no-renames','-z',oldBase,base).split('\0').filter(Boolean);
  assert(incoming.length && incoming.every(f=>!plan.files.includes(f)));
  assert(!incoming.includes(hourEditionFile) || (incoming.length===2 && incoming.includes(hour)));
  if(incoming.includes(learn)){
    // The lesson renderer is lazy. Imports, route and module initialization
    // must remain byte-identical. Reject shared or unrecognized Learn edits.
    const block=/\nfunction BlockView\(\{[\s\S]+?\n\}\n(?=\nfunction LearnArticle\()/u;
    const old=runGit('show',oldBase+':'+learn),current=runGit('show',base+':'+learn);
    assert(old!==current && old.replace(block,'')===current.replace(block,''));
  }
  return {oldBase,before,incoming};
}

function incomingType(files) {
  const lesson=files.includes(learn) && files.every(f=>f===learn||f==='tests/visual/astro-101-learn.spec.ts');
  const presentation=files.every(f=>styles.includes(f)||f===phase||f===hour||f===hourEditionFile);
  const ui=files.some(f=>web.test(f)) && files.every(f=>web.test(f)||visual.test(f));
  return {lesson,presentation,ui,docs:files.every(f=>/^(?:README\.md|docs\/qa\/[\w-]+\.md)$/u.test(f))};
}

// Keep unknown or shared code out of the optimization even if its selector
// happens to return no tests. Collect the incoming change's own consumers.
export function unaffectedSpecs(plan,previous,select) {
  const files=previous.incoming;
  const whole=plan.browserSpecs.filter(f=>!plan.browserCases?.[f]);
  const {lesson,presentation,ui,docs}=incomingType(files);
  if(docs)return whole;
  if(!lesson&&!presentation&&!ui)return [];
  const incoming=select({files,base:previous.oldBase,head:plan.base});
  if(!incoming.browserSpecs.length||incoming.postgres||incoming.weeklyPostgres||incoming.variables)return [];
  if(lesson && (incoming.reasons.length||!incoming.browserSpecs.includes('tests/visual/astro-101-learn.spec.ts')))return [];
  if(presentation && (!incoming.reasons.length||incoming.reasons.some(r=>!r.startsWith('verified Calendar '))))return [];
  if(ui&&!lesson&&!presentation){
    const reasons=files.filter(f=>web.test(f)).map(f=>'verified UI presentation: '+f);
    if(incoming.reasons.length!==reasons.length || !reasons.every(r=>incoming.reasons.includes(r)))return [];
    if(files.some(f=>visual.test(f)&&!incoming.browserSpecs.includes(f)))return [];
  }
  if(files.includes(hourEditionFile)&&!incoming.hourDetailOnly)return [];
  return whole.filter(spec=>!incoming.browserSpecs.includes(spec) &&
    !(files.includes(hour)&&hourDetailSpecs.includes(spec)));
}

export function verifyBrowserEvidence(plan,context,previous,get=api,now=Date.now()) {
  const {before,oldBase}=previous;
  const result=get('workflows/visual-smoke.yml/runs?event=pull_request&head_sha='+before+'&per_page=10');
  assert.equal(result.total_count,1);
  const [run]=result.workflow_runs;
  assert(run?.head_sha===before && run.path===workflow && run.event==='pull_request' &&
    run.head_repository?.full_name===context.repo && run.repository?.full_name===context.repo);
  assert(Number.isSafeInteger(run.id) && run.id>0 && run.run_attempt===1 &&
    run.status==='completed' && ['success','failure'].includes(run.conclusion));
  const age=now-Date.parse(run.updated_at);
  assert(age>=0 && age<=24*60*60*1000);
  const response=get('runs/'+run.id+'/attempts/1/jobs?per_page=100');
  assert.equal(response.jobs.length,response.total_count);
  const expected='Browser evidence '+evidence(plan,context.event.number,oldBase,before);
  const jobs=response.jobs.filter(j=>j.conclusion==='success' &&
    !['scope','build-preflight','browser-release-gate'].includes(j.name)).map(j=>j.name).sort();
  for(const job of plan.browserJobs) {
    if(job==='build-preflight')continue;
    assert(jobs.some(name=>dynamic.has(job)?name.startsWith(job+' ('):name===job));
  }
  const partitions='Browser partitions '+partitionKey(jobs);
  const stale=run.conclusion==='failure';
  assert(response.jobs.every(j=>['success','skipped'].includes(j.conclusion)||
    stale && j.name==='browser-release-gate' && j.conclusion==='failure'));
  for(const name of ['scope','build-preflight',...jobs,'browser-release-gate']){
    const matches=response.jobs.filter(job=>job.name===name);
    assert.equal(matches.length,1);
    const [job]=matches;
    assert(job.run_id===run.id && job.status==='completed');
    if(name!=='browser-release-gate'){assert.equal(job.conclusion,'success');continue;}
    const passed=label=>job.steps.some(s=>s.name===label && s.conclusion==='success');
    assert(passed(expected) && passed(partitions) && passed('Require every applicable browser job to pass'));
    const verify='Verify the production predecessor before merge';
    if(stale){
      assert.equal(job.conclusion,'failure');
      assert(passed('Main advanced after browser verification'));
      assert.deepEqual(job.steps.filter(s=>!['skipped','success'].includes(s.conclusion)).map(s=>s.name),[verify]);
      assert(job.steps.some(s=>s.name===verify && s.conclusion==='failure'));
    }else assert(job.conclusion==='success' && passed(verify));
  }
  return {run:run.id,jobs};
}

// A miss is ordinary execution. Never publish a reusable marker for a run
// that already consumed prior evidence. GitHub supplies all proof metadata.
export function planBrowserEvidence(plan,context,catalog,select,get=api,runGit=git) {
  if(!context||plan.browserReuse)return {};
  let marker;
  try {
    const {base,head}=candidate(plan,context,runGit);
    marker=evidence(plan,context.event.number,base,head);
    if(context.event.action!=='synchronize')return {marker};
    const previous=previousInputs(plan,context,runGit);
    const specs=reusableFiles(plan,previous,select,catalog);
    if(!specs.length)return {marker};
    const {run,jobs}=verifyBrowserEvidence(plan,context,previous,get);
    return {receipt:{run,jobs,specs}};
  } catch {
    return marker ? {marker} : {};
  }
}

// The aggregate gate repeats the immutable Git and GitHub proof checks. A
// revoked or unavailable receipt here must fail the gate, never waive work.
export function checkReuse(plan,context,get=api,runGit=git,select,catalog) {
  if(!plan.browserReuse)return;
  const {run,jobs,specs}=plan.browserReuse;
  assert(context && Array.isArray(jobs) && Array.isArray(specs) && specs.length);
  assert(specs.every(spec=>plan.browserSpecs.includes(spec)) && new Set(specs).size===specs.length);
  const previous=previousInputs(plan,context,runGit);
  assert.deepEqual(specs,reusableFiles(plan,previous,select,catalog),'Changed browser dependencies');
  assert.deepEqual(verifyBrowserEvidence(plan,context,previous,get),{run,jobs});
}
