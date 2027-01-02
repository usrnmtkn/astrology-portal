import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync,readFileSync,readdirSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {affectedTestPlan,freshBrowserSpecs} from './ci-test-plan.mjs';
import {balancedBrowserPlan} from './balanced-browser-tests.mjs';
import {runAffectedPlaywright} from './run-affected-playwright.mjs';
import {studioSuites} from './test-browser-suite-coverage.mjs';
import {evidenceJobs,partitionKey} from './ci-browser-reuse.mjs';
import {configuredBrowserSpecs} from './ci-affected-tests.mjs';
import {smallBrowserLimit,validateSmallRun,smallRunReceipt} from './ci-small-browser.mjs';

export const limits={
  'client-facing-flows':4,'studio-admin-flows':8,'sky-placement-reader':2,
  'horoscope-reader':4,'reader-surface-suites':3,'reader-overlays':3,'design-handoff':6
};
const sky='sky-summary',studio='studio-preview-suites';
const range=n=>Array.from({length:n},(_,i)=>i+1);

// Read the actual workflow on the scope host, where Ruby is already used for
// YAML validation. Pass only declarative arguments to the Playwright image.
// No workflow shell code is evaluated by the planner.
export function workflowProfiles() {
  const jobs=JSON.parse(execFileSync('ruby',['-ryaml','-rjson','-rdate','-e',
    "puts JSON.generate(YAML.safe_load(File.read(ARGV[0]), permitted_classes:[Date,Time], aliases:true).fetch('jobs'))",
    '.github/workflows/visual-smoke.yml'],{encoding:'utf8'}));
  const result={};
  for(const [job,definition] of Object.entries(jobs)) {
    if(['scope','build-preflight','small-browser','browser-release-gate'].includes(job))continue;
    const profiles=new Map();
    function add(key,command) {
      if(!profiles.has(key))profiles.set(key,[]);
      profiles.get(key).push(command);
    }
    for(const step of definition.steps)for(const line of (step.run??'').split(/\n| && /u)) {
      if(!/scripts\/(?:balanced-browser-tests|run-affected-playwright)\.mjs/u.test(line))continue;
      const match=line.trim().match(/^(STUDIO_PRODUCTION_ENTRY=1 )?node scripts\/(balanced-browser-tests|run-affected-playwright)\.mjs (.+)$/u);
      assert(match,'Unsupported browser command: '+line);
      let keys=[job];
      if(job===sky||job===studio) {
        const condition=step.if?.match(/^matrix\.(phase|suite) (==|!=) '([\w-]+)'$/u);
        assert(condition&&condition[1]===(job===sky?'phase':'suite'),'Unknown browser matrix condition: '+step.if);
        if(condition[2]==='!=') {
          assert(job===studio&&condition[3]==='studio-ui');
          keys=studioSuites;
        } else keys=[condition[3]];
      } else assert(!step.if&&(!definition.strategy?.matrix||limits[job]),'Unrecognized browser profile: '+job);
      for(const key of keys) {
        const [raw,grep]=match[3].split(/ --grep '(.*)'$/u);
        const args=raw.replaceAll('${{ matrix.suite }}',key)
          .replace(/ (?:--shard=)?\$\{\{ matrix\.shard \}\}\/\$\{\{ (?:strategy\.job-total|matrix\.total) \}\}/u,'').split(/\s+/u);
        const balanced=match[2]==='balanced-browser-tests';
        assert(args[0]===(balanced?'--config':'-c')&&/^playwright(?:\.[\w-]+)?\.config\.ts$/u.test(args[1]));
        assert(args.every(arg=>/^[\w=./-]+$/u.test(arg)&&!arg.startsWith('--shard')),'Unsupported discovery argument: '+line);
        if(grep!==undefined)args.push('--grep',grep);
        const env={};
        for(const [name,value] of Object.entries({...definition.env,...step.env})) {
          if(!/^(VITE_|STUDIO_PRODUCTION_ENTRY|PLAYWRIGHT_ISOLATED_SYNTHETIC|TLDR_NATIVE_PUBLIC_READER)/u.test(name))continue;
          if(name==='STUDIO_PRODUCTION_ENTRY'&&value.includes('matrix.suite'))env[name]=key==='horoscope-writing'?'1':'0';
          else {assert(!value.includes('$'),'Expected a static test fixture');env[name]=value;}
        }
        if(match[1])env.STUDIO_PRODUCTION_ENTRY='1';
        add(key,{balanced,args,env});
      }
    }
    assert(profiles.size,'No browser commands in '+job);
    result[job]=Object.fromEntries(profiles);
  }
  assert.deepEqual(Object.keys(result).filter(job=>jobs[job].strategy?.matrix).sort(),[...Object.keys(limits),sky,studio].sort());
  return result;
}

export function commandFiles({args},files) {
  const explicit=args.filter(arg=>arg.endsWith('.spec.ts'));
  const source=readFileSync(args[1],'utf8');
  const dir=source.match(/\btestDir:\s*['"](?:\.\/)?(tests\/[\w-]+)/u)?.[1]??'tests/visual';
  const known=readdirSync(dir).filter(name=>name.endsWith('.spec.ts')).map(name=>dir+'/'+name);
  const configured=source.includes('testMatch:')?configuredBrowserSpecs(source,known):known;
  return files.filter(file=>configured.includes(file)&&(!explicit.length||explicit.includes(file)));
}

function discover(command,plan,limit) {
  const {args,balanced}=command;
  const env=profileEnvironment(command);
  // Discovery runs in the existing build job, after generated imports exist.
  // Each profile uses its own settings, never the scope step's GitHub token.
  if(balanced)return balancedBrowserPlan(args[1],limit,plan,{env}).bins.map(bin=>bin.tests);
  return runAffectedPlaywright(args,{plan,planShards:limit,
    list:(cmd,argv,options)=>execFileSync(cmd,argv,{...options,env})});
}

export function browserMatrix(plan,profiles,resolve=discover) {
  const rows={},fresh=freshBrowserSpecs(plan);
  for(const job of plan.browserJobs) {
    if(!(job in limits)&&job!==studio&&job!==sky)continue;
    const scheduled=rows[job]=[];
    const candidates=new Set();
    for(const [key,commands] of Object.entries(profiles[job])) {
      const limit=limits[job]??(key==='studio-ui'?2:1);
      let count=0;
      for(const command of commands) {
        const files=commandFiles(command,plan.browserSpecs);
        for(const file of files)candidates.add(file);
        if(!files.some(file=>fresh.includes(file)))continue;
        const bins=resolve(command,plan,limit);
        assert(bins.length<=limit&&bins.every(bin=>bin.length>0),'Invalid browser partition');
        count=Math.max(count,bins.length);
      }
      if(!count)continue;
      if(job===sky)scheduled.push(key);
      else if(job===studio&&key!=='studio-ui')scheduled.push({suite:key});
      else if(key==='studio-ui')scheduled.push(...range(count).map(shard=>({suite:key,shard,total:count})));
      else scheduled.push(...range(count));
    }
    // An empty selected job is valid only when every file was covered by a
    // verified prior run. Ordinary discovery errors must fail the build gate.
    if(!scheduled.length)assert(candidates.size&&[...candidates].every(file=>plan.browserReuse?.specs.includes(file)),
      'Selected browser job has no runnable tests: '+job);
  }
  return rows;
}

function profileEnvironment(command) {
  const env={...process.env};
  for(const key of Object.keys(env))if(/^(?:VITE_|GH_TOKEN$|GITHUB_TOKEN$|STUDIO_PRODUCTION_ENTRY$|TLDR_NATIVE_PUBLIC_READER$|PLAYWRIGHT_ISOLATED_SYNTHETIC$)/u.test(key))delete env[key];
  return {...env,...command.env};
}

// Count real executions, including separate projects and repeated specs in
// different app entry points. Larger plans never need this additional probe.
export function smallBrowserPlan(plan,profiles,resolve=discover) {
  if(plan.hourDetailOnly||plan.browserReuse||!plan.browserSpecs.length||plan.browserSpecs.length>smallBrowserLimit)return null;
  const commands=[];
  let total=0;
  for(const job of plan.browserJobs) {
    const start=total;
    for(const [key,group] of Object.entries(profiles[job])) {
      for(const [index,command] of group.entries()) {
        if(!commandFiles(command,plan.browserSpecs).length)continue;
        const tests=resolve(command,plan,1).flat();
        if(!tests.length)continue;
        total+=tests.length;
        if(total>smallBrowserLimit)return null;
        commands.push({job,key,index,tests});
      }
    }
    // Visual smoke can be selected for build contracts alone.
    if(total===start&&job!=='visual-smoke')return null;
  }
  if(!total)return null;
  const small={head:plan.head,jobs:plan.browserJobs,commands,total};
  validateSmallRun(plan,small);
  return small;
}

export function browserSchedule(plan,profiles,resolve=discover) {
  const small=smallBrowserPlan(plan,profiles,resolve);
  return {small,matrix:small?{}:browserMatrix(plan,profiles,resolve)};
}

export function runSmallBrowser(plan,profiles,small,execute=execFileSync) {
  validateSmallRun(plan,small);
  for(const {job,key,index,tests} of small.commands) {
    const command=profiles[job][key][index];
    const {args,balanced}=command;
    const script=balanced?'balanced-browser-tests':'run-affected-playwright';
    const env={...profileEnvironment(command),CI_AFFECTED_TEST_PLAN:JSON.stringify(plan),
      CI_SCHEDULED_SHARD:'true',CI_EXPECTED_BROWSER_TESTS:JSON.stringify(tests)};
    console.log(job+' / '+key+' / '+args[1]+': '+tests.length+' tests');
    execute(process.execPath,['scripts/'+script+'.mjs',...args,...(balanced?['1/1']:[])],{env,stdio:'inherit'});
  }
  return smallRunReceipt(small);
}

function output(key,value) {
  if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,key+'='+value+'\n');
  else console.log(value);
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href) {
  if(process.argv[2]==='--profiles')output('browser_profiles',JSON.stringify(workflowProfiles()));
  else {
    const plan=affectedTestPlan(),profiles=JSON.parse(process.env.CI_BROWSER_PROFILES);
    if(process.argv[2]==='--verify-small') {
      const {matrix,small}=browserSchedule(plan,profiles);
      assert.deepEqual(matrix,{});
      assert.equal(small?.total,4);
      assert.deepEqual(small.commands.map(c=>c.tests.length),[2,2]);
      runSmallBrowser(plan,profiles,small);
      console.log('PASS four affected tests on one runner');
    } else if(process.argv[2]==='--run-small') {
      const small=JSON.parse(process.env.CI_SMALL_BROWSER_PLAN);
      output('receipt',runSmallBrowser(plan,profiles,small));
    } else {
      const schedule=browserSchedule(plan,profiles);
      if(process.env.GITHUB_OUTPUT) {
        output('small_plan',schedule.small?JSON.stringify(schedule.small):'');
        output('browser_matrix',JSON.stringify(schedule.matrix));
        if(!schedule.small&&!plan.browserReuse)output('browser_partitions',partitionKey(evidenceJobs(plan,schedule.matrix)));
      }
      console.log(JSON.stringify(schedule.small?{runners:1,tests:schedule.small.total,jobs:schedule.small.jobs}:schedule.matrix));
    }
  }
}
