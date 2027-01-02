import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {browserMatrix,browserSchedule,commandFiles,limits,runSmallBrowser,workflowProfiles} from './ci-browser-matrix.mjs';
import {smallBrowserLimit,smallRunReceipt} from './ci-small-browser.mjs';
import {nativePartitions} from './run-affected-playwright.mjs';
import {browserJobCatalog} from './ci-affected-tests.mjs';
import {studioSuites} from './test-browser-suite-coverage.mjs';

const profiles=workflowProfiles();
const specs=['tests/visual','tests/studio-auth'].flatMap(dir=>
  readdirSync(dir).filter(file=>file.endsWith('.spec.ts')).map(file=>dir+'/'+file));
const catalog=browserJobCatalog(process.cwd(),JSON.parse(readFileSync('package.json','utf8')).scripts,specs);
const jobs=Object.keys(profiles);
const sky='sky-summary',studio='studio-preview-suites';
const synthetic=(command,plan,limit)=>Array.from({length:limit},(_,i)=>[i]);
assert.deepEqual(browserMatrix({browserJobs:[],browserSpecs:[]},profiles,assert.fail),{});
const full=browserMatrix({browserJobs:jobs,browserSpecs:specs},profiles,synthetic);
assert.deepEqual(browserSchedule({browserJobs:jobs,browserSpecs:specs},profiles,synthetic),{matrix:full,small:null});
assert.equal(jobs.length,16);
assert.deepEqual(profiles['sky-placement-studio']['sky-placement-studio'].map(c=>c.env.STUDIO_PRODUCTION_ENTRY),
  [undefined,undefined,'1',undefined,'1']);
assert.equal(profiles[sky].reader[1].env.TLDR_NATIVE_PUBLIC_READER,'1');
assert.match(profiles['mobile-parity']['mobile-parity'][0].args.at(-1),/^Mobile parity:.*\|/u);
for(const [job,limit] of Object.entries(limits))assert.deepEqual(full[job],Array.from({length:limit},(_,i)=>i+1));
assert.deepEqual(full[sky].sort(),['editor','forecast','reader','reader-summary','recovery','studio']);
assert.deepEqual(full[studio],[...studioSuites.map(suite=>({suite})),{suite:'studio-ui',shard:1,total:2},{suite:'studio-ui',shard:2,total:2}]);
for(const job of jobs){
  const sources=Object.values(profiles[job]).flatMap(commands=>commands.flatMap(command=>commandFiles(command,specs)));
  assert.deepEqual([...new Set(sources)].sort(),catalog[job],job+' browser selection and discovery must agree');
  const single={browserJobs:[job],browserSpecs:[sources[0]]};
  const first=()=>[[sources[0]+' › spec']];
  const schedule=browserSchedule(single,profiles,first);
  assert.deepEqual(schedule.matrix,{});
  assert.equal(schedule.small.total,job===studio?2:1,job);
  const calls=[];
  assert.equal(runSmallBrowser(single,profiles,schedule.small,(_node,args,{env})=>calls.push({args,env})),smallRunReceipt(schedule.small));
  assert.equal(calls.length,schedule.small.total);
  for(const {args,env} of calls) {
    assert(!args.some(arg=>arg.startsWith('--shard')));
    assert.equal(env.CI_SCHEDULED_SHARD,'true');
    assert.deepEqual(JSON.parse(env.CI_EXPECTED_BROWSER_TESTS),first()[0]);
  }
  if(!full[job])continue;
  const rows=browserMatrix(single,profiles,()=>[['one']])[job];
  if(job===studio)assert.deepEqual(rows,[{suite:'studio-style'},{suite:'studio-web-entry'}]);
  else assert.equal(rows.length,1,job);
  assert.throws(()=>browserMatrix(single,profiles,()=>[]),/no runnable tests/);
  assert.throws(()=>browserMatrix(single,profiles,()=>[[]]),/Invalid browser partition/);
  if(['studio-admin-flows','reader-surface-suites'].includes(job)){
    assert.deepEqual(browserMatrix({...single,browserReuse:{specs:single.browserSpecs}},profiles,assert.fail),{[job]:[]});
  }
}
const job='design-handoff',file=catalog[job][0],sample={head:'a'.repeat(40),browserJobs:[job],browserSpecs:[file]};
const number=n=>()=>[Array.from({length:n},(_,i)=>file+' › case '+i)];
assert.equal(browserSchedule(sample,profiles,number(smallBrowserLimit)).small.total,smallBrowserLimit);
assert.equal(browserSchedule(sample,profiles,number(smallBrowserLimit+1)).small,null);
assert.equal(browserSchedule({...sample,browserReuse:{specs:[file]}},profiles,assert.fail).small,null);
assert.deepEqual(browserSchedule({browserJobs:[],browserSpecs:[]},profiles,assert.fail),{small:null,matrix:{}});
assert.deepEqual(browserSchedule({hourDetailOnly:true,browserJobs:['build-preflight'],browserSpecs:[file]},profiles,assert.fail),{small:null,matrix:{}});
const sparse=(job,name)=>browserMatrix({browserJobs:[job],browserSpecs:['tests/visual/'+name+'.spec.ts']},profiles,()=>[['one']])[job];
assert.deepEqual(sparse(sky,'sky-early-loading'),['reader']);
assert.deepEqual(sparse(studio,'ask-tldr-studio'),[{suite:'studio-ui',shard:1,total:1}]);
assert.deepEqual(sparse(studio,'moon-reusable-recovery'),[{suite:'lunation-studio'}]);
assert.deepEqual(nativePartitions([],6,assert.fail),[]);
assert.deepEqual(nativePartitions(['one'],6,assert.fail),[['one']]);
const partitions={'1/3':['a','b'],'2/3':[],'3/3':['c'],'1/2':['a','b'],'2/2':['c']};
assert.deepEqual(nativePartitions(['a','b','c'],6,key=>partitions[key]),[['a','b'],['c']]);
assert.throws(()=>nativePartitions(['a','b'],2,()=>['a']),/lost or duplicated/);
console.log('PASS browser matrix coverage, sparse suites, cached work and native shard grouping');
