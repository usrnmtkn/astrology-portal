import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

export function apiTestCommands(pkg) {
  return [...new Set([
    ...pkg.scripts['test:content-studio-api'].split(' && '),
    ...(pkg.scripts['qa:admin-bundle']??'').split(' && ').filter(command=>command.startsWith('node ')&&/scripts\/test-[\w-]*preview-api\.[cm]?[jt]s$/u.test(command))
  ])];
}

export const hourEditionFile = 'tests/helpers/calendar-hour-readings.mts';
export const hourDetailSpecs = ['tests/visual/calendar-hour-subscriptions.spec.ts','tests/visual/calendar-planetary-hours.spec.ts'];
export const hourDetailCommand = 'node --import tsx scripts/test-calendar-hour-copy.mts';

export function validateTestPlan(plan, {head, commands} = {}) {
  assert.equal(plan?.schema, 'affected-tests/v1', 'Missing affected-test plan');
  assert(/^[a-f0-9]{40}$/u.test(plan.head), 'Invalid plan revision');
  if (head) assert.equal(plan.head, head, 'Test plan belongs to another revision');
  for (const key of ['files', 'apiCommands', 'browserSpecs', 'browserJobs']) {
    assert(Array.isArray(plan[key]) && plan[key].every(value => typeof value === 'string'), `Invalid ${key}`);
    assert.equal(new Set(plan[key]).size, plan[key].length, `Duplicate ${key}`);
  }
  assert(plan.files.every(file => file && !file.startsWith('/') && !file.split('/').includes('..')), 'Invalid changed path');
  assert(plan.browserSpecs.every(file => /^tests\/(?:visual|studio-auth)\/[\w.-]+\.spec\.ts$/u.test(file)), 'Invalid browser source');
  if (commands) assert(plan.apiCommands.every(command => commands.includes(command)), 'Unknown API command');
  for (const key of ['postgres', 'weeklyPostgres', 'variables']) assert.equal(typeof plan[key], 'boolean');
  assert(Array.isArray(plan.apiShards) && plan.apiShards.every(shard => [1, 2, 3].includes(shard)));
  assert.equal(new Set(plan.apiShards).size, plan.apiShards.length);
  const expected=[0,1,2].flatMap(index=>Math.floor((index+1)*plan.apiCommands.length/3)>Math.floor(index*plan.apiCommands.length/3)
    ||index===0&&(plan.postgres||plan.weeklyPostgres||plan.variables)?[index+1]:[]);
  assert.deepEqual(plan.apiShards,expected,'Missing or unexpected API shards');
  assert(!plan.browserSpecs.length||plan.browserJobs.length,'Browser cases have no selected job');
  if(plan.browserCases!==undefined) {
    assert(plan.browserCases&&typeof plan.browserCases==='object'&&!Array.isArray(plan.browserCases)&&
      Object.keys(plan.browserCases).length,'Empty browser case selection');
    assert(!plan.hourDetailOnly,'Hour detail checks require whole files');
    for(const [file,lines] of Object.entries(plan.browserCases)) {
      assert(plan.browserSpecs.includes(file),'Case selection outside the affected files');
      assert(Array.isArray(lines)&&lines.length&&lines.every((line,i)=>Number.isSafeInteger(line)&&
        line>0&&(!i||line>lines[i-1])),'Invalid browser case locations');
    }
  }
  if(plan.browserVariants!==undefined) {
    const variants=plan.browserVariants;
    assert(variants&&typeof variants==='object'&&!Array.isArray(variants)&&Object.keys(variants).length,'Empty variant selection');
    for(const [file,entries] of Object.entries(variants)) {
      assert(plan.browserCases?.[file]&&entries&&typeof entries==='object'&&!Array.isArray(entries)&&Object.keys(entries).length,
        'Variant selection outside affected cases');
      for(const [line,titles] of Object.entries(entries)) {
        assert(plan.browserCases[file].some(n=>String(n)===line)&&Array.isArray(titles)&&titles.length===2&&
          titles.every(title=>typeof title==='string'&&title.length&&!/[\r\n›]/u.test(title))&&new Set(titles).size===2,
          'Invalid affected variants');
      }
    }
  }
  if (plan.hourDetailOnly !== undefined) assert.equal(typeof plan.hourDetailOnly,'boolean');
  if (plan.hourDetailOnly) {
    assert.deepEqual(plan.files,['api/_lib/calendar-planetary-hour-readings.ts',...(plan.files.length===2?[hourEditionFile]:[])]);
    assert.deepEqual(plan.apiCommands,[hourDetailCommand]);
    assert.deepEqual(plan.browserSpecs,hourDetailSpecs);
    assert.deepEqual(plan.browserJobs,['build-preflight']);
    assert(!plan.postgres && !plan.weeklyPostgres && !plan.variables);
  }
  if(plan.browserReuse!==undefined){
    const {run,jobs,specs}=plan.browserReuse;
    assert(Number.isSafeInteger(run) && run>0 && Array.isArray(jobs) && jobs.every(job=>typeof job==='string'));
    assert(Array.isArray(specs) && specs.length && new Set(specs).size===specs.length);
    assert(specs.every(spec=>plan.browserSpecs.includes(spec)),'Unselected browser evidence');
    assert(specs.every(spec=>!plan.browserCases?.[spec]),'Whole-file evidence cannot cover a case selection');
  }
  return plan;
}

export function affectedTestPlan(env = process.env) {
  if (env.CI_AFFECTED_TEST_PLAN === undefined) return null;
  const head = execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim();
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const selected=JSON.parse(env.CI_AFFECTED_TEST_PLAN);
  if(selected?.browserReuse){
    assert(env.GITHUB_EVENT_NAME==='pull_request' && env.GITHUB_SHA===head &&
      env.GITHUB_WORKFLOW_REF?.startsWith(env.GITHUB_REPOSITORY+'/.github/workflows/visual-smoke.yml@'),
      'Browser evidence requires this PR workflow and checkout');
  }
  return validateTestPlan(selected, {
    head, commands:apiTestCommands(pkg)
  });
}

export function freshBrowserSpecs(plan) {
  return plan.browserSpecs.filter(spec=>!plan.browserReuse?.specs.includes(spec));
}

export function affectedBrowserIdentities(identities, plan, locations, {filtered=false}={}) {
  if (!plan) return identities;
  const selected = new Set(freshBrowserSpecs(plan));
  const discovered=new Map(),resolved=new Map();
  const result=identities.filter(identity=>{
    const file=identity.match(/tests\/(?:visual|studio-auth)\/[^›]+\.spec\.ts/u)?.[0];
    if(!selected.has(file))return false;
    const lines=plan.browserCases?.[file];
    if(!lines)return true;
    const line=locations?.get(identity);
    assert(Number.isSafeInteger(line)&&line>0,'Missing Playwright case location: '+identity);
    if(!discovered.has(file))discovered.set(file,new Set());
    discovered.get(file).add(line);
    if(!lines.includes(line))return false;
    const variants=plan.browserVariants?.[file]?.[line];
    if(!variants)return true;
    const title=identity.split(' › ').at(-1);
    if(!resolved.has(variants))resolved.set(variants,new Set());
    if(!variants.includes(title))return false;
    resolved.get(variants).add(title);
    return true;
  });
  // Configured grep commands can intentionally cover only part of a file.
  if(!filtered)for(const [file,lines] of discovered) {
    assert(plan.browserCases[file].every(line=>lines.has(line)),'Missing affected test declaration in '+file);
  }
  if(!filtered)for(const [variants,seen] of resolved) {
    assert(variants.every(title=>seen.has(title)),'Missing affected browser variation');
  }
  if(process.env.CI_EXPECTED_BROWSER_TESTS!==undefined)
    assert.deepEqual([...result].sort(),JSON.parse(process.env.CI_EXPECTED_BROWSER_TESTS).sort(),'Browser selection changed after scheduling');
  return result;
}

// An inventory of evidence for this existing plan; this does not execute tests.
export function preflightInventory(plan, receipts = []) {
  validateTestPlan(plan);
  const selected=[...plan.apiCommands.map(name=>({kind:'api',name})),...plan.browserSpecs.map(name=>
    ({kind:'browser',name,...(plan.browserCases?.[name]?{caseLines:plan.browserCases[name]}:{}),
      ...(plan.browserVariants?.[name]?{variants:plan.browserVariants[name]}:{})}))];
  const keys=new Set(selected.map(item=>`${item.kind}:${item.name}`)),evidence=new Map();
  for(const receipt of receipts) {
    const key=`${receipt.kind}:${receipt.name}`;
    assert(keys.has(key),'Evidence is outside the selected affected plan');
    assert(!evidence.has(key),'Duplicate consumer evidence');
    assert(['PASS','FAIL','NOT_RUN','PROTECTED_UNAVAILABLE'].includes(receipt.status),'Invalid evidence status');
    if(receipt.status==='PASS') {
      assert(receipt.complete===true,'A partial spec or command cannot be counted as PASS');
      if(receipt.kind==='browser')assert.deepEqual(receipt.caseLines,plan.browserCases?.[receipt.name],
        'Browser receipt must cover exactly the selected cases and profiles');
      if(receipt.kind==='browser')assert.deepEqual(receipt.variants,plan.browserVariants?.[receipt.name],
        'Browser receipt must cover exactly the selected variations');
      if(receipt.caseLines)assert.equal(receipt.revision,plan.head,'Case locations belong to the tested revision');
      assert(['local','sanctioned-private','hosted-unchanged'].includes(receipt.origin)&&receipt.source,'PASS needs actual evidence provenance');
      assert(/^[a-f0-9]{40}$/u.test(receipt.revision),'PASS needs its tested revision');
      if(receipt.revision!==plan.head||receipt.origin!=='local')assert.equal(receipt.relevantInputsUnchanged,true,'Reused evidence needs unchanged relevant inputs');
    }
    evidence.set(key,receipt);
  }
  const consumers=selected.map(item=>({...item,...evidence.get(`${item.kind}:${item.name}`),status:evidence.get(`${item.kind}:${item.name}`)?.status??'NOT_RUN'}));
  const counts={selected:consumers.length,executed:consumers.filter(item=>['PASS','FAIL'].includes(item.status)).length};
  for(const status of ['PASS','FAIL','NOT_RUN','PROTECTED_UNAVAILABLE'])counts[status]=consumers.filter(item=>item.status===status).length;
  return {schema:'affected-preflight-inventory/v1',head:plan.head,base:plan.base,status:counts.FAIL?'FAIL':counts.PASS===counts.selected?'PASS':'INCOMPLETE',counts,consumers};
}
