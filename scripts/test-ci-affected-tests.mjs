import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {appendFileSync,mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {onlyPresentationText,presentationJourneys} from './ci-presentation-text.mjs';
import {classifyUiPresentation} from './ci-ui-presentation.mjs';
import {createCasePlanner} from './ci-browser-cases.mjs';
import {planBrowserEvidence} from './ci-browser-reuse.mjs';
import {classifyCalendarPresentation,phaseSource,hourSource,hourEditionOnly} from './ci-calendar-presentation.mjs';
import {onlySkyDignityKeys,onlySkyTopicLabels,fileShards,createAffectedPlan as planCheckout,createDependencyGraph,configuredBrowserSpecs,browserJobCatalog,revisionRange} from './ci-affected-tests.mjs';
import {hourEditionFile,validateTestPlan,apiTestCommands,preflightInventory,affectedBrowserIdentities} from './ci-test-plan.mjs';
import {checkAffectedApiGate} from './check-affected-api-gate.mjs';
import {runAffectedPlaywright} from './run-affected-playwright.mjs';
import {browserSchedule,workflowProfiles,commandFiles,runSmallBrowser} from './ci-browser-matrix.mjs';

const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
// All scenarios below read the same frozen checkout. Parse its dependencies
// once, while keeping synthetic file universes and all plan state separate.
const tracked=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
const checkoutGraph=createDependencyGraph(process.cwd(),tracked);
const createAffectedPlan=(options,readBase)=>planCheckout(options,readBase,(root,files)=>
  root===process.cwd()&&files.length===tracked.length&&files.every((f,i)=>f===tracked[i])
    ?checkoutGraph:createDependencyGraph(root,files));
const pkg=JSON.parse(readFileSync('package.json','utf8'));
const planFor=files=>createAffectedPlan({files,head,base:head,previousPackage:JSON.parse(execFileSync('git',['show','HEAD:package.json'],{encoding:'utf8'}))});
const authSources=['tests/studio-auth/studio-owner-login.spec.ts','tests/studio-auth/unsaved-ingress-preview.spec.ts'];
const authConfig=planFor(['playwright.studio-auth.config.ts']);
assert.deepEqual(authConfig.browserSpecs,authSources,'The actual Studio auth config must retain its canonical tracked testDir paths');
assert(authConfig.browserJobs.length,'Canonical Studio auth sources must retain their workflow mapping');
const authSource=readFileSync('playwright.studio-auth.config.ts','utf8');
assert.deepEqual(configuredBrowserSpecs(authSource,[...authSources,...authSources.map(file=>file.replace('tests/studio-auth/','tests/visual/'))]),authSources,'A same-basename visual file must not shadow the configured Studio auth directory');
const collision=['tests/visual/a.spec.ts','tests/studio-auth/a.spec.ts'];
assert.deepEqual(configuredBrowserSpecs("export default {testMatch:['a.spec.ts']};",collision),[collision[0]],'An inherited/default config retains the visual directory');
assert.deepEqual(configuredBrowserSpecs("export default {testDir:'./tests/visual',testMatch:['a.spec.ts']};",collision),[collision[0]]);
assert.deepEqual(configuredBrowserSpecs("export default {testDir:'./tests/studio-auth',testMatch:['a.spec.ts']};",collision),[collision[1]]);
assert.deepEqual(configuredBrowserSpecs(readFileSync('playwright.memory.config.ts','utf8'),collision),[],'A separately registered config without testMatch retains the existing explicit-command selection behavior');
assert.throws(()=>configuredBrowserSpecs("export default {testDir:'./tests/studio-auth',testMatch:['missing.spec.ts']};",collision),/must be tracked/,'Missing sources fail closed instead of disappearing from coverage');
// A scheduler-only change must not rediscover an unchanged Studio preview API.
const schedulerBase=structuredClone(pkg);
schedulerBase.scripts['test:browser-balance']+=' --plan';
const manifestPlan=previousPackage=>createAffectedPlan({files:['package.json'],head,base:head,previousPackage});
assert.deepEqual(manifestPlan(schedulerBase).apiCommands,[]);
const previousAdmin=structuredClone(pkg);
previousAdmin.scripts['qa:admin-bundle']='';
const newlyRegistered=apiTestCommands(pkg).filter(command=>!apiTestCommands(previousAdmin).includes(command));
assert(newlyRegistered.length>0);
assert.deepEqual(manifestPlan(previousAdmin).apiCommands,newlyRegistered);
const fullBrowserPlan=planFor(['vercel.json']);
for(const source of authSources) {
  assert(fullBrowserPlan.browserSpecs.includes(source),'Shared fallback must retain the complete Studio auth consumers');
  assert(!fullBrowserPlan.browserSpecs.includes(source.replace('tests/studio-auth/','tests/visual/')),'Do not invent visual aliases for Studio auth consumers');
}
const trackedSpecs=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(file=>/^tests\/(?:visual|studio-auth)\/[^/]+\.spec\.ts$/u.test(file));
const workflowSources=Object.values(browserJobCatalog(process.cwd(),pkg.scripts,trackedSpecs)).flat();
for(const source of authSources)assert(workflowSources.includes(source),'The workflow catalog must name the real auth source');
assert.equal(new Set(fullBrowserPlan.browserSpecs).size,fullBrowserPlan.browserSpecs.length,'Canonical sources may not duplicate a basename alias');
// Reproduce the scope of the December Moon release with synthetic base prose.
// Use the real modules and job catalog so missing profiles fail this regression.
const phaseText=readFileSync(phaseSource,'utf8'), hourText=readFileSync(hourSource,'utf8');
const phaseBase=phaseText.replace(/("new-moon":\s*\[\s*)"/u,'$1"Fixture. ');
const hourBase=hourText.replace(/("preview":\s*)"/u,'$1"Fixture. ');
assert.notEqual(phaseBase,phaseText);assert.notEqual(hourBase,hourText);
const lunarCss='apps/web/src/styles/lunar-calendar.css',hourCss='apps/web/src/styles/calendar-planetary-hours.css';
function previousStyle(file,pattern) {
  const source=readFileSync(file,'utf8');
  const prior=source.replace(pattern,(_,prefix,value)=>prefix+(value==='var(--space-2)'?'var(--space-4)':'var(--space-2)'));
  assert.notEqual(prior,source,'Missing card fixture in '+file);
  return prior;
}
const before=new Map([[phaseSource,phaseBase],[hourSource,hourBase],
  [lunarCss,previousStyle(lunarCss,/(\.calendar-phase-preview\s*\{[^}]*?margin:\s*)([^;}]+)/u)],
  [hourCss,previousStyle(hourCss,/(\.planetary-summary button\s*\{[^}]*?gap:\s*)([^;}]+)/u)]]);
const presentationPlan=(files,overrides=before)=>createAffectedPlan({files,head,base:head},(_root,_base,path)=>overrides.get(path));
const phaseOnly=presentationPlan([phaseSource]), hourOnly=presentationPlan([hourSource]);
const phaseStyle=presentationPlan([lunarCss]),hourStyle=presentationPlan([hourCss]);
for(const p of [phaseOnly,hourOnly,phaseStyle,hourStyle]) {
  assert(p.reasons.every(reason=>reason.startsWith('verified Calendar ')),p.reasons.join(', '));
  assert(p.browserJobs.includes('visual-smoke'));
  assert(!p.weeklyPostgres&&!p.postgres);
  assert(!p.browserSpecs.some(name=>/horoscope-|friends-|content-dashboard-admin-user-flows|studio-variable-crud/.test(name)));
  assert(!p.apiCommands.some(name=>/friend-publication|composite-writeups-render|weekly-batch-editorial/.test(name)));
  assert(p.browserSpecs.length>0&&p.browserSpecs.length<=20);
}
for(const p of [phaseStyle,hourStyle])assert.equal(p.apiCommands.length,0,'Pure local styles have no API consumers');
for(const name of ['calendar-api-loading','calendar-moon-ui','calendar-reading-stability','calendar-current-season',
                   'calendar-planetary-hours','visual-regression-baseline'])
  for(const p of [phaseOnly,phaseStyle])assert(p.browserSpecs.includes('tests/visual/'+name+'.spec.ts'),name);
for(const name of ['calendar-planetary-hours','calendar-hour-subscriptions','calendar-subscriptions','visual-regression-baseline'])
  for(const p of [hourOnly,hourStyle])assert(p.browserSpecs.includes('tests/visual/'+name+'.spec.ts'),name);
assert(hourOnly.apiCommands.some(name=>name.includes('test-calendar-subscriptions')));
assert.equal(hourOnly.hourDetailOnly,false,'Preview changes retain baseline screenshots');
for(const field of ['ritual','schedule']) {
  const prior=hourText.replace('"'+field+'": "', '"'+field+'": "Earlier text. ');
  assert.notEqual(prior,hourText);
  const details=presentationPlan([hourSource],new Map([[hourSource,prior]]));
  assert.equal(details.hourDetailOnly,true);
  assert.deepEqual(details.browserJobs,['build-preflight']);
  assert.deepEqual(details.browserSpecs,['tests/visual/calendar-hour-subscriptions.spec.ts','tests/visual/calendar-planetary-hours.spec.ts']);
  assert.deepEqual(details.apiCommands,['node --import tsx scripts/test-calendar-hour-copy.mts']);
  assert.throws(()=>validateTestPlan({...details,browserSpecs:details.browserSpecs.slice(1)}));
  assert.throws(()=>validateTestPlan({...details,files:[hourSource,'another.ts']}));
}
const prose=hourText.replace('"ritual": "', '"ritual": "Earlier text. ');
const helper=readFileSync(hourEditionFile,'utf8');
const digestOnly=helper.replace(/(update\(source\).digest\("hex"\), ")[a-f0-9]{64}/u,'$1'+'a'.repeat(64));
assert.notEqual(helper,digestOnly);
const edition=digestOnly.replace(/(source\.split.*length, )\d+/u,(_match,prefix)=>prefix+'999')
  .replace(/The [^\n]+ Pin paragraph boundaries/u,'The previous edition. Pin paragraph boundaries');
const paired=(previous,copy=prose,extra=[],nightly=false)=>createAffectedPlan({
  files:[hourEditionFile,hourSource,...extra],head,base:head,nightly
},(_root,_base,file)=>file===hourEditionFile?previous:copy);
const validPin=previous=>hourEditionOnly(process.cwd(),head,hourEditionFile,()=>previous);
assert(validPin(digestOnly));
{
  const p=paired(edition);
  assert(p.hourDetailOnly);
  assert.deepEqual(p.files,[hourSource,hourEditionFile]);
  assert.deepEqual(p.browserJobs,['build-preflight']);
  assert.throws(()=>validateTestPlan({...p,files:[hourSource,'tests/helpers/other.mts']}));
}
for(const stale of [undefined,helper,edition.replace('assert.equal','assert.notEqual'),
    edition.replace('await timingForContact','false && await timingForContact'),
    edition.replace('blocks.join','blocks.reverse().join'),edition+'\n// extra',
    edition.replace('previous edition','changed\u2028return; //')]){
  assert(!validPin(stale),'Only the two edition pins and their note may change');
}
assert(!paired(edition.replace('assert.equal','assert.notEqual')).hourDetailOnly);
assert(!paired(edition,hourBase).hourDetailOnly);
assert(!paired(edition,prose,['README.md']).hourDetailOnly);
assert(!paired(edition,prose,[],true).hourDetailOnly);
assert(!presentationPlan([hourEditionFile]).hourDetailOnly);
assert(!presentationPlan([hourSource,'README.md'],new Map([[hourSource,prose]])).hourDetailOnly);
const contact=prose.replace('"body": "', '"body": "Earlier contact. ');
assert.notEqual(contact,prose);
assert(!presentationPlan([hourSource],new Map([[hourSource,contact]])).hourDetailOnly);
for(const name of ['test-calendar-eclipse-classification','test-calendar-sky-events','test-studio-moon-timing'])
  assert(phaseOnly.apiCommands.some(cmd=>cmd.includes(name)));
const originalFiles=[phaseSource,hourSource,lunarCss,'tests/helpers/calendar-hour-readings.mts',
  ...['CalendarDayPanel','CalendarPlanetaryHours','LunarCalendar'].map(n=>'apps/web/src/features/calendar/'+n+'.tsx'),
  ...['calendar-api-loading','calendar-current-season','calendar-day-summary','calendar-event-sky-navigation',
    'calendar-planetary-hours','calendar-reading-stability','calendar-subscriptions','client-facing-user-flows'].map(n=>'tests/visual/'+n+'.spec.ts')];
const combined=presentationPlan(originalFiles,new Map([[phaseSource,null],[hourSource,hourBase]]));
assert(combined.browserSpecs.length<fullBrowserPlan.browserSpecs.length/2&&combined.apiCommands.length<fullBrowserPlan.apiCommands.length/2);
assert(combined.browserSpecs.includes('tests/visual/client-facing-user-flows.spec.ts'));
assert(!combined.browserSpecs.includes('tests/visual/horoscope-reader.spec.ts'));
for(const file of ['api/_lib/calendar-hour-timing.ts','apps/web/src/services/ephemeris.ts','src/shared/features/calendar/unknown.ts']) {
  const broad=presentationPlan([hourSource,file]);
  assert.deepEqual(broad.apiCommands,fullBrowserPlan.apiCommands);
  assert.deepEqual(broad.browserSpecs,fullBrowserPlan.browserSpecs);
}
for(const changed of [
  phaseText.replace('"first-quarter"','"other"'),phaseText.replace('.join("\\n\\n")','.join(" ")'),
  phaseText.replace(/"new-moon":\s*\[/u,'"new-moon": [calculate(),'),phaseText+'\nexport const fn=()=>true;',
  phaseText.replace(/("new-moon":\s*\[\s*)"[^"]+"/u,'$1""'),phaseText.replace('export const','export let')
]) {
  assert.notEqual(changed,phaseText);
  for (const from of [phaseText,null]) assert.equal(classifyCalendarPresentation(phaseSource,from,changed),undefined);
}
for(const changed of [
  hourText.replace('"other": "Jupiter"','"other": "Sun"'),hourText.replace('"aspect": "trine"','"aspect": "square"'),
  hourText.replace('"daytime"','"nighttime"'),hourText.replace('"Moon": {','"Unknown": {'),
  hourText.replace(/"preview": "[^"]+"/u,'"preview": compute()'),hourText+'\nexport const extra=42;'
]) {
  assert.notEqual(changed,hourText);
  assert.equal(classifyCalendarPresentation(hourSource,hourText,changed),undefined);
}
const rule='.planetary-summary button { gap: var(--space-2); }';
assert.deepEqual(classifyCalendarPresentation(hourCss,rule,rule.replace('space-2','space-4')),['hour']);
for(const unsafe of ['body { gap: 8px; }',rule+' body { display:none }',rule.replace('gap','display'),
  rule.replace('var(--space-2)','url(x)'),rule.replace('var(--space-2)','8px !important'),rule.replace('button','button, body'),
  rule+' @import "other.css";',rule.replace('var(--space-2)','8px; opacity:0')])
  assert.equal(classifyCalendarPresentation(hourCss,rule,unsafe),undefined);
assert.equal(classifyCalendarPresentation(hourCss,'body { gap: 0; }','body { gap: 2px; }'),undefined);
const schedule={EVENT_NAME:'schedule',GITHUB_REF:'refs/heads/main',HEAD_SHA:head};
const nightly=createAffectedPlan(revisionRange(schedule));
assert.deepEqual(nightly.files,[]);
const collectiveFiles=execFileSync('git',['ls-files','--','packages/astro-knowledge/data/transits/*.json'],{encoding:'utf8'})
  .trim().split('\n').filter(file=>file.split('/').length===5);
assert(collectiveFiles.length>1);
for(const files of [[collectiveFiles[0]],collectiveFiles]) {
  const collective=planFor(files);
  assert.deepEqual(collective.files,files);
  assert.deepEqual(collective.reasons,files.map(file=>`shared or unclassified dependency: ${file}`));
  for(const field of ['apiCommands','apiShards','browserSpecs','browserJobs','postgres','weeklyPostgres','variables','hourDetailOnly'])
    assert.deepEqual(collective[field],nightly[field],`Collective transit changes retain full ${field}`);
}
assert.deepEqual(nightly.browserSpecs,fullBrowserPlan.browserSpecs);
assert.deepEqual(nightly.apiCommands,fullBrowserPlan.apiCommands);
assert(nightly.postgres&&nightly.weeklyPostgres&&nightly.variables&&nightly.browserJobs.includes('visual-smoke'));
assert.throws(()=>revisionRange({...schedule,GITHUB_REF:'refs/heads/untrusted'}));
assert.throws(()=>revisionRange({...schedule,HEAD_SHA:'0'.repeat(40)}));
const jobCatalog=browserJobCatalog(process.cwd(),pkg.scripts,trackedSpecs);
for(const [name,independent,max] of [['studio-admin-flows','content-dashboard-admin-user-flows',8],['reader-surface-suites','calendar-event-sky-navigation',3]]) {
  const specs=jobCatalog[name],special='tests/visual/'+independent+'.spec.ts', normal=specs.filter(f=>f!==special);
  assert(specs.includes(special));assert(normal.length>=2);
  assert.deepEqual(fileShards([],specs,special,max),[]);
  assert.deepEqual(fileShards(normal.slice(0,1),specs,special,max),[1]);
  assert.deepEqual(fileShards(normal.slice(0,2),specs,special,max),[1,2]);
  for(const selection of [[special],nightly.browserSpecs])
    assert.deepEqual(fileShards(selection,specs,special,max),Array.from({length:max},(_,i)=>i+1));
}
console.log('PASS scoped Calendar writing, style and calculation guards, mixed release, complete shard sets and full nightly coverage');
const documentation=planFor(['docs/qa/example.md']);
assert.equal(documentation.apiCommands.length,0);assert.equal(documentation.browserJobs.length,0);
const browser=planFor(['tests/visual/studio-owner-publishing.spec.ts']);
assert.equal(browser.apiCommands.length,0);assert.deepEqual(browser.browserSpecs,['tests/visual/studio-owner-publishing.spec.ts']);
assert.deepEqual(browser.browserJobs,['studio-admin-flows']);assert.equal(browser.postgres,false);
const infrastructure=planFor(['.github/workflows/content-studio-api.yml','scripts/ci-test-plan.mjs','scripts/run-affected-playwright.mjs']);
assert.equal(infrastructure.apiCommands.length,0);assert.equal(infrastructure.browserJobs.length,0);
const browserWorkflow=planFor(['.github/workflows/visual-smoke.yml']);
assert(browserWorkflow.browserJobs.includes('studio-admin-flows'),'Changing the Studio Admin matrix must exercise its exact-head shards');
assert(browserWorkflow.browserSpecs.length>0,'Browser workflow topology cannot pass with every browser job skipped');
const styling=planFor(['apps/admin/src/studio-system.css']);
const writingUnit=planFor(['tests/astro-writing/daily-evidence.test.mjs']);
assert(writingUnit.apiCommands.some(command=>command.includes('tests/astro-writing/daily-evidence.test.mjs')),'Registered Node writing tests retain their complete API command');
assert.equal(writingUnit.browserSpecs.length,0,'A Node writing test alone does not change every browser surface');
assert(!writingUnit.reasons.some(reason=>reason.includes('unclassified')));
const benchmarkCheck=planFor(['scripts/check-horoscope-voice-benchmark.mjs']);
assert(benchmarkCheck.apiCommands.some(command=>command.includes('tests/astro-writing/horoscope-voice-review.test.mjs')),'The offline check keeps its complete subprocess contract');
assert.equal(benchmarkCheck.browserSpecs.length,0,'A registered offline check does not select unrelated browser journeys');
const unknownWritingUnit=planFor(['tests/astro-writing/unregistered-new-source.test.mjs']);
assert(unknownWritingUnit.reasons.some(reason=>reason.includes('unclassified')),'An unmapped writing test retains conservative coverage');
assert(unknownWritingUnit.browserSpecs.length>writingUnit.browserSpecs.length);
assert.equal(styling.apiCommands.length,0);assert(styling.browserJobs.length>1);
const budgetChecker=planFor(['scripts/check-admin-bundle-budgets.mjs']);
assert(!budgetChecker.apiCommands.some(command=>/test-calendar-daily-writing|test-horoscope-monthly/u.test(command)),'Budget changes retain their own API consumers without unrelated writers');
assert.deepEqual(budgetChecker.browserJobs,['visual-smoke'],'A budget checker change must execute the build preflight without unrelated browser journeys');
const buildProfiles=planFor(['scripts/release-build-preflight.mjs']);
assert(buildProfiles.apiCommands.some(command=>command.includes('test-release-build-preflight')),'The canonical launcher retains its profile-parity regression');
assert.deepEqual(buildProfiles.browserJobs,['visual-smoke']);
const natal=planFor(['src/shared/natalSectPlacement.ts','api/admin/natal-placement-preview.ts']);
assert(natal.apiCommands.some(command=>command.includes('test-natal-editorial-library')));
assert(natal.apiCommands.some(command=>command.includes('test-admin-natal-placement-preview-api')));
assert(natal.apiCommands.length<apiTestCommands(pkg).length,'A domain change must not select the whole API suite');
assert(natal.browserSpecs.includes('tests/visual/natal-friend-publication.spec.ts'));
assert(!natal.browserSpecs.includes('tests/visual/report-library-ui.spec.ts'));
const unknown=planFor(['new-unclassified-runtime.ts']);
assert.equal(unknown.apiCommands.length,apiTestCommands(pkg).length);assert(unknown.reasons.length);
const writing=planFor(['src/astro-writing/forecastProseDevelopment.cjs','scripts/assert-horoscope-request-evidence.mjs']);
assert(writing.apiCommands.some(command=>command.includes('test-lunation-saved-writing')),'Retain the lunar writer consumer');
assert(writing.apiCommands.some(command=>command.includes('test-horoscope-monthly')),'Retain the Monthly writer consumer');
assert(writing.apiCommands.length<apiTestCommands(pkg).length,'Indexed writing modules must use their actual API consumers');
assert(writing.browserSpecs.includes('tests/visual/horoscope-model-choice.spec.ts'),'Retain the forked actual-handler browser consumer');
assert(!writing.browserSpecs.includes('tests/visual/friends-loading-performance.spec.ts'),'A writer change must not select unrelated Friends loading');
const calendarSharedPaths=[
  'CalendarPassageProse.tsx','calendarLunationCopy.ts','calendarMoonCycle.ts','calendarMoonFallback.ts','calendarTransitionPhrases.ts'
].map(file=>`src/shared/features/calendar/${file}`);
for(const file of calendarSharedPaths) {
  const calendar=planFor([file]);
  for(const consumer of [
    'test-calendar-assembly-editing','test-calendar-passage-editor','test-calendar-season-phrase-api',
    'test-calendar-transition-phrases','test-lunation-timing-variables','test-studio-moon-timing',
    'test-composite-writeups-render'
  ]) assert(calendar.apiCommands.some(command=>command.includes(consumer)),`${file} must retain ${consumer}`);
  for(const spec of [
    'calendar-transition-phrases','calendar-passage-editor','calendar-template-preview','calendar-lunation-preview',
    'calendar-release','sky-forecast-studio','lazy-reveal','horoscope-header-navigation','sun-season-variants','reader-passage-edit','mobile-parity'
  ]) assert(calendar.browserSpecs.includes(`tests/visual/${spec}.spec.ts`),`${file} must retain ${spec}`);
  for(const spec of authSources) assert(calendar.browserSpecs.includes(spec),`${file} must retain ${spec}`);
  assert(calendar.browserJobs.includes('visual-smoke'),'Shared Calendar sources retain canonical browser builds');
  assert(calendar.postgres&&calendar.variables,'Calendar publication and variable contracts remain scheduled');
  assert.equal(calendar.weeklyPostgres,false,'A Calendar-only change does not schedule the Weekly database contract');
  assert(calendar.apiCommands.length<unknown.apiCommands.length);
  assert(calendar.browserSpecs.length<unknown.browserSpecs.length);
  if(file.endsWith('calendarLunationCopy.ts')||file.endsWith('calendarTransitionPhrases.ts')) {
    assert(calendar.apiCommands.some(command=>command.includes('test-weekly-cross-week-editorial')),'A Weekly API consumer of the shared Studio handler remains in scope');
  }
  assert(!calendar.browserSpecs.includes('tests/visual/friends-feed-exact.spec.ts'));
}
const unknownCalendar=planFor([...calendarSharedPaths,'src/shared/features/calendar/unmapped-shared-source.ts']);
assert.deepEqual(unknownCalendar.apiCommands,unknown.apiCommands,'An unclassified Calendar dependency retains broad API coverage');
assert.deepEqual(unknownCalendar.browserSpecs,unknown.browserSpecs,'An unclassified Calendar dependency retains broad reader coverage');
assert(unknownCalendar.weeklyPostgres);
const unknownWriter=planFor(['src/astro-writing/unmapped-source.cjs']);
assert.equal(unknownWriter.apiCommands.length,unknown.apiCommands.length,'Unmapped writing sources retain the conservative fallback');
assert.deepEqual(unknownWriter.browserSpecs,unknown.browserSpecs);
for(const file of ['src/astro-writing/horoscopeWriting.mjs','src/astro-writing/weeklyConcernDirection.mjs','src/astro-writing/horoscopeWriterModels.mjs']) {
  const weekly=planFor([file]);
  for(const consumer of ['test-weekly-cross-week-editorial','test-weekly-batch-editorial','test-horoscope-durable-batch']) {
    assert(weekly.apiCommands.some(command=>command.includes(consumer)),`${file} must retain the actual Weekly consumer ${consumer}`);
  }
}
const articleRenderers=planFor(['apps/web/src/features/sky/SkyDetailArticle.tsx']);
assert(articleRenderers.browserSpecs.includes('tests/visual/mobile-parity.spec.ts'),'An inline esbuild renderer must retain its actual SkyDetailArticle consumer');
const screenshotReference=planFor(['tests/visual/visual-regression-baseline.spec.ts-snapshots/client-friends-mobile-light-chromium-desktop-linux.png']);
assert.deepEqual(screenshotReference.browserSpecs,['tests/visual/visual-regression-baseline.spec.ts'],'A screenshot reference must retain the complete spec that compares it');
const incomplete=preflightInventory(screenshotReference);
assert.equal(incomplete.status,'INCOMPLETE');assert.equal(incomplete.counts.NOT_RUN,1);
const baselineReceipt={kind:'browser',name:screenshotReference.browserSpecs[0],status:'PASS',origin:'local',source:'synthetic execution receipt',revision:head,complete:true};
assert.throws(()=>preflightInventory(screenshotReference,[{...baselineReceipt,complete:false}]),/partial spec/);
assert.equal(preflightInventory(screenshotReference,[baselineReceipt]).status,'PASS');
const oldLocal={...baselineReceipt,revision:'a'.repeat(40)};
assert.throws(()=>preflightInventory(screenshotReference,[oldLocal]),/unchanged relevant inputs/,'An old local PASS cannot certify changed current inputs');
assert.equal(preflightInventory(screenshotReference,[{...oldLocal,relevantInputsUnchanged:true}]).status,'PASS');
assert.equal(preflightInventory(screenshotReference,[{...baselineReceipt,status:'PROTECTED_UNAVAILABLE'}]).status,'INCOMPLETE');
assert.equal(preflightInventory(screenshotReference,[{...baselineReceipt,status:'FAIL'}]).status,'FAIL');
assert.throws(()=>preflightInventory(screenshotReference,[{...baselineReceipt,origin:'hosted-unchanged'}]),/unchanged relevant inputs/);
for(const file of ['apps/web/src/features/friends/FriendChartsList.tsx','apps/web/src/styles/friends-route.css']) {
  const directory=planFor([file]);
  for(const spec of ['visual-regression-baseline','design-handoff-pages','connection-transit-separation']) {
    assert(directory.browserSpecs.includes(`tests/visual/${spec}.spec.ts`),`${file} must retain its rendered-output consumer ${spec}`);
  }
}
const friendsUiFiles=[
  'apps/web/src/features/friends/CompatibilityTab.tsx',
  'apps/web/src/features/friends/FriendProfileChartRail.tsx',
  'apps/web/src/features/friends/ManualChartsPanel.tsx',
  'apps/web/src/styles/friends-detail.css',
  'scripts/test-friend-placement-tables-render.mjs',
  'tests/visual/client-facing-user-flows.spec.ts'
];
const friendsUi=planFor(friendsUiFiles);
assert(friendsUi.apiCommands.length<5,'Friends presentation must not expand to the complete API catalog');
assert(friendsUi.apiCommands.includes('node --import tsx scripts/test-composite-writeups-render.mjs'),'Retain the actual SSR consumer of App');
assert.equal(friendsUi.postgres,false);assert.equal(friendsUi.weeklyPostgres,false);assert.equal(friendsUi.variables,false);
for(const name of ['client-facing-user-flows','friends-loading-performance','friends-pair-forecast','connection-transit-separation','natal-friend-publication']) {
  assert(friendsUi.browserSpecs.includes(`tests/visual/${name}.spec.ts`),`Missing Friends journey ${name}`);
}
for(const name of ['sky-live-clock','calendar-month-overview','horoscope-model-choice','studio-variable-crud','report-library-ui']) {
  assert(!friendsUi.browserSpecs.includes(`tests/visual/${name}.spec.ts`),`Unrelated journey ${name}`);
}
assert(friendsUi.browserSpecs.length<unknown.browserSpecs.length/3,'Friends UI must stay surface-scoped');
assert(!friendsUi.reasons.some(reason=>reason.startsWith('shared or unclassified')));
const friendsStyle=planFor(['apps/web/src/styles/friends-detail.css']);
assert.equal(friendsStyle.apiCommands.length,0);assert(friendsStyle.browserSpecs.includes('tests/visual/friends-pair-forecast.spec.ts'));
assert(!friendsStyle.browserSpecs.includes('tests/visual/sky-live-clock.spec.ts'));

// Replay the reader wrapper and Back button release against the current job
// catalog. Supply the old source directly so shallow checkouts work too.
const readerFile='apps/web/src/features/horoscopes/HoroscopeReader.tsx';
const planetFile='apps/web/src/features/horoscopes/PlanetaryHoroscope.tsx';
const horoscopeCss='apps/web/src/styles/horoscopes.css';
const readerSource=readFileSync(readerFile,'utf8'),planetSource=readFileSync(planetFile,'utf8');
const oldReader=readerSource.replace('className="horoscope-page"','className="learn-page horoscope-page"');
const oldPlanet=planetSource.replace(/<button className="sky-detail-back floating-back-button"[^>]*aria-description="([^"]+)"[^>]*>[\s\S]*?<\/button>/u,
  '<button className="horoscope-all-planets" type="button" onClick={onBack}><ChevronLeft aria-hidden="true"/>$1</button>');
const oldCss=readFileSync(horoscopeCss,'utf8')+'\n.horoscope-all-planets { display: inline-flex; }\n.horoscope-all-planets svg { width: var(--size-2); }';
assert.notEqual(oldReader,readerSource);assert.notEqual(oldPlanet,planetSource);
const uiBase=new Map([[readerFile,oldReader],[planetFile,oldPlanet],[horoscopeCss,oldCss]]);
const navigationSpecs=['horoscope-header-navigation','planetary-horoscope-navigation','dated-planetary-horoscopes']
  .map(name=>'tests/visual/'+name+'.spec.ts');
const wrapperSpecs=[navigationSpecs[0]],planetSpecs=[navigationSpecs[1]];
function assertDirectUi(plan,specs) {
  assert.deepEqual(plan.apiCommands,[]);
  assert.deepEqual(plan.apiShards,[]);
  assert.deepEqual(plan.browserSpecs,[...specs].sort());
  assert(!plan.postgres&&!plan.weeklyPostgres&&!plan.variables);
}
const previousUi=new Map(uiBase);
for(const file of navigationSpecs) {
  const current=readFileSync(file,'utf8');
  const prefix=current.includes("tag: '@ui-focus'")?current.slice(0,current.lastIndexOf('\nfor (const width')):current;
  previousUi.set(file,prefix.replaceAll("name:'Back',exact:true","name:'All planets',exact:true"));
}
const readerLayout=presentationPlan([...previousUi.keys()],previousUi);
assertDirectUi(readerLayout,[...wrapperSpecs,...planetSpecs]);
const declarationLines=(file,pattern)=>readFileSync(file,'utf8').split('\n').flatMap((line,i)=>pattern.test(line)?[i+1]:[]);
const wrapperLines=declarationLines(wrapperSpecs[0],/tag: '@ui-focus'/u);
const planetLines=declarationLines(planetSpecs[0],/tag: '@ui-focus'/u);
assert.equal(wrapperLines.length,1);assert.equal(planetLines.length,1);
assert.deepEqual(readerLayout.browserCases,{[wrapperSpecs[0]]:wrapperLines,[planetSpecs[0]]:planetLines});
assert.deepEqual(readerLayout.browserJobs,['horoscope-reader','design-handoff']);
const wrapperPair=['Horoscope container after Guide 390 light','Horoscope container after Guide 1440 dark'];
const backPair=['Planet detail Back button 390 dark','Planet detail Back button 1440 light'];
assert.deepEqual(readerLayout.browserVariants,{
  [wrapperSpecs[0]]:{[wrapperLines[0]]:wrapperPair},[planetSpecs[0]]:{[planetLines[0]]:backPair}
});
const profiles=workflowProfiles();
const scheduled=browserSchedule(readerLayout,profiles,(command,plan)=>{
  const [file]=commandFiles(command,plan.browserSpecs);
  return [Object.values(plan.browserVariants[file]).flat().map(title=>file+' › '+title)];
});
assert.deepEqual(scheduled.matrix,{});
assert.equal(scheduled.small.total,4);
const invocations=[];
runSmallBrowser(readerLayout,profiles,scheduled.small,(_node,args,{env})=>invocations.push({args,env}));
assert.deepEqual(invocations.map(c=>c.args[2]),['playwright.horoscope-reader.config.ts','playwright.design-handoff.config.ts']);
assert.equal(invocations[0].args.at(-1),'1/1');
assert.equal(invocations[0].env.VITE_MAPBOX_ACCESS_TOKEN,undefined);
assert.equal(invocations[1].env.VITE_MAPBOX_ACCESS_TOKEN,'viewport-synthetic-token');
assert.throws(()=>runSmallBrowser(readerLayout,profiles,scheduled.small,()=>{throw Error('worker failed');}),/worker failed/u);
if(process.env.VERIFY_SMALL_BROWSER==='true'&&process.env.GITHUB_OUTPUT)
  appendFileSync(process.env.GITHUB_OUTPUT,'small_fixture='+JSON.stringify(readerLayout)+'\n');
assert.throws(()=>validateTestPlan({...readerLayout,browserVariants:{[planetSpecs[0]]:{0:backPair}}}),/Invalid affected variants/);
assert.throws(()=>validateTestPlan({...readerLayout,browserVariants:{[planetSpecs[0]]:{[planetLines[0]]:['A','A']}}}),/Invalid affected variants/);
assert.deepEqual(planBrowserEvidence(readerLayout,{},{}),{});
const caseReceipt={...baselineReceipt,name:wrapperSpecs[0],caseLines:wrapperLines,variants:readerLayout.browserVariants[wrapperSpecs[0]]};
assert.equal(preflightInventory(readerLayout,[caseReceipt]).counts.PASS,1);
assert.throws(()=>preflightInventory(readerLayout,[{...caseReceipt,caseLines:undefined}]),/selected cases/u);
assert.throws(()=>preflightInventory(readerLayout,[{...caseReceipt,variants:undefined}]),/selected variations/u);
assert.throws(()=>preflightInventory({...readerLayout,browserCases:undefined,browserVariants:undefined},[caseReceipt]),/selected cases/u);
assert.throws(()=>preflightInventory(readerLayout,[{...caseReceipt,revision:oldLocal.revision,relevantInputsUnchanged:true}]),/tested revision/u);
assert.equal(readerLayout.reasons.filter(reason=>reason.startsWith('verified UI presentation: ')).length,3);
assert(!readerLayout.browserJobs.some(job=>job.includes('studio')));
// Neither edit needs a changed spec to find its own coverage.
const wrapperOnly=presentationPlan([readerFile],uiBase);
assertDirectUi(wrapperOnly,wrapperSpecs);
assert.deepEqual(wrapperOnly.browserCases,{[wrapperSpecs[0]]:wrapperLines});
assert.deepEqual(wrapperOnly.browserVariants[wrapperSpecs[0]][wrapperLines[0]],wrapperPair);
for(const file of [planetFile,horoscopeCss]) {
  const backOnly=presentationPlan([file],uiBase);
  assertDirectUi(backOnly,planetSpecs);
  assert.deepEqual(backOnly.browserCases,{[planetSpecs[0]]:planetLines});
  assert.deepEqual(backOnly.browserVariants[planetSpecs[0]][planetLines[0]],backPair);
}
const stylePlan=(file,pattern)=>presentationPlan([file],new Map([[file,previousStyle(file,pattern)]]));
assertDirectUi(stylePlan(horoscopeCss,/(\.horoscope-page\s*\{[^}]*?gap:\s*)([^;}]+)/u),
  [...wrapperSpecs,'tests/visual/design-handoff-pages.spec.ts']);
// The mobile harness uses the sign grid from the same stylesheet.
const signStyles=stylePlan(horoscopeCss,/(\.horoscope-signs\s*\{[^}]*?gap:\s*)([^;}]+)/u);
assert(signStyles.browserSpecs.includes('tests/visual/mobile-parity.spec.ts'));
assert(!signStyles.browserSpecs.some(spec=>planetSpecs.includes(spec)));
const friendCss='apps/web/src/styles/friends-detail.css';
const localStyles=presentationPlan([friendCss,readerFile,'tests/visual/sky-live-clock.spec.ts'],
  new Map([[friendCss,previousStyle(friendCss,/(\.friend-detail-page\s*\{[^}]*?padding:\s*)([^;}]+)/u)],[readerFile,oldReader]]));
assertDirectUi(localStyles,[...wrapperSpecs,'tests/visual/friends-pair-forecast.spec.ts',
  'tests/visual/friends-directory-handoff.spec.ts','tests/visual/sky-live-clock.spec.ts']);
assert.equal(localStyles.reasons.filter(reason=>reason.startsWith('verified UI presentation: ')).length,2);
const calendarStyles=stylePlan('apps/web/src/styles/calendar-subscribe.css',/(\.calendar-subscribe\s*\{[^}]*?gap:\s*)([^;}]+)/u);
assertDirectUi(calendarStyles,['tests/visual/calendar-subscriptions.spec.ts']);
for(const [file,token,checks] of [
  ['apps/web/src/features/sky/SkyDatePicker.tsx','date-picker-header',['date-picker-confirmation']],
  ['apps/admin/src/AdminFilterDisclosure.tsx','admin-filter-disclosure',['studio-filter-form-layout','content-dashboard-admin-user-flows']]
]) {
  const source=readFileSync(file,'utf8');
  const previous=source.replace('className="'+token+'"','className="'+token+' compact"');
  assert.notEqual(source,previous);
  assertDirectUi(presentationPlan([file],new Map([[file,previous]])),checks.map(name=>'tests/visual/'+name+'.spec.ts'));
}

const classifyLayout=(before,after,file=planetFile)=>classifyUiPresentation('horoscopes',file,before,after);
assert.deepEqual(classifyLayout(oldReader,readerSource,readerFile).changedClasses,new Set(),'The existing wrapper locator still works');
assert.deepEqual(classifyLayout(oldPlanet,planetSource).changedClasses,new Set(['horoscope-all-planets']));
assert(!classifyLayout(oldReader,readerSource.replace('role="group"','role="toolbar"'),readerFile));
for(const source of [null,undefined,planetSource,oldPlanet+'<',oldPlanet.replace('onClick={onBack}','onClick={next}'),
  oldPlanet.replace('type="button"','type="submit"'),oldPlanet.replace('onClick={onBack}','onClick={onBack} disabled'),
  oldPlanet.replace('aria-hidden="true"','aria-hidden="true" size={next()}'),oldPlanet.replace('onClick={onBack}','{...props}')]) {
  assert.equal(classifyLayout(source,planetSource),undefined,'Missing or executable edits require ordinary selection');
}
const localRule='.horoscope-page { color: red; }';
for(const rule of ['body',':root','.shared','.horoscope-page, body','.horoscope-page + main','.horoscope-page:has(+ div)']) {
  assert.equal(classifyLayout(localRule,rule+' { color: red; }',horoscopeCss),undefined,rule);
}
for(const source of ['.horoscope-page {','@import "shared.css";'+localRule,'.horoscope-page { --ink: red; }',
  '@media (min-width: 600px) { '+localRule+' }'])assert.equal(classifyLayout(localRule,source,horoscopeCss),undefined);
assert(classifyLayout(localRule,localRule.replace('red','blue'),horoscopeCss));
const separateRules=localRule+' body { margin: 0; } .horoscope-periods { padding: 1px; }';
assert.deepEqual(classifyLayout(separateRules,separateRules.replace('red','blue').replace('1px','2px'),horoscopeCss).classes,
  new Set(['horoscope-page','horoscope-periods']));
assert(!classifyLayout(separateRules,separateRules.replace('margin: 0','margin: 1px'),horoscopeCss));
const jsxClass='<div className="horoscope-page" />';
assert(!classifyLayout(jsxClass,jsxClass.replace('"horoscope-page"','{compute()}'),readerFile));
assert(!classifyLayout(jsxClass.replace('div','Panel'),jsxClass.replace('div','Panel').replace('horoscope-page',''),readerFile));
assert(classifyLayout(oldCss,readFileSync(horoscopeCss,'utf8'),horoscopeCss).classes.has('horoscope-all-planets'));
const mixedBehavior=presentationPlan([horoscopeCss,planetFile],new Map([[horoscopeCss,oldCss],[planetFile,oldPlanet.replace('onClick={onBack}','onClick={next}')]]));
assert(mixedBehavior.apiCommands.some(command=>command.includes('test-composite-writeups-render')));
assert(mixedBehavior.browserSpecs.includes('tests/visual/horoscope-model-choice.spec.ts'),'Keep mixed Studio to reader behavior');
assert(!mixedBehavior.browserSpecs.includes('tests/visual/horoscope-deletion.spec.ts'),'Studio-only navigation is a different application');
console.log('PASS scoped CSS and JSX, style removals, cross-screen unions and behavior fallback');

// Test literal changes against both parsed versions, without importing UI code.
const view='apps/web/src/features/friends/Example.tsx';
function edits(source,from,to,file=view) {
  assert.notEqual(source.replace(from,to),source,String(from));
  return onlyPresentationText(file,source,source.replace(from,to));
}
for(const [input,from,to] of [
  ['<p>We saved your chart.</p>','We saved your chart.','Chart saved.'],
  ['<img alt="Chart" />','Chart','Birth chart'],
  ['<input placeholder="City" />','City','Birth city'],
  ['<button aria-label={"Close"} />','Close','Dismiss'],
  ['<Panel buttonLabel="Share" />','Share','Send'],
  ['<p>{ready && "View"}</p>','View','Read'],
  ['<h2>{ok ? "Ready" : "Waiting"}</h2>','Waiting','Loading'],
  ['const label = ok ? "Delete" : "Cancel"','Delete','Remove'],
  ['const SAVE_LABEL = "Save"','Save','Keep'],
  ['const STEPS_TITLES = ["First","Next"]','First','Start'],
  ['const sectionLabels = { notes: "Notes" } as const','Notes','My notes'],
  ['const sections = [{ id: "sun", title: "Sun", paragraphs: ["One"] }]','One','First'],
  ['export function signTitle(name: string) { return "About"; }','About','Intro'],
  ['<p>Follow <a href="/help">these steps</a>.</p>','these steps','this guide'],
  ['<div title={`Read ${name} on ${date} now`} />',' on ',' by '],
  ['const card = {body: "Visit [help](/guide) for {{name}}."}','Visit','See']
])assert(edits(input,from,to),input);
for(const [input,from,to] of [
  ['<p>Ready</p>','Ready',' '],
  ['<p>Ready</p>','Ready','<b>Ready</b>'],
  ['<a href="/sky">Sky</a>','/sky','/you'],
  ['<p className="good">Saved</p>','good','bad'],
  ['<input value="delete" />','delete','remove'],
  ['<p data-testid="old">Saved</p>','old','new'],
  ['<option>Aries</option>','Aries','Leo'],
  ['<style>strong</style>','strong','small'],
  ['<p>{state === "saved" ? "Yes" : "No"}</p>','saved','done'],
  ['<p>{`Read ${name}`}</p>','name','date'],
  ['<p>{translate("sky.key")}</p>','sky.key','sky.value'],
  ['<button onClick={() => open("sky")}>Read</button>','sky','you'],
  ['const label = route("friends");','friends','settings'],
  ['const label = "Read"; open("friends");','Read"; open("friends','Go"; open("sky'],
  ['const sectionLabels = { notes: "Notes" }','notes','other'],
  ['const sections = [{ id: "a", label: "A" }]','"a"','"b"'],
  ['const section = {contentKey: "key-a"}','key-a','key-b'],
  ['const text = "Visit [help](/guide)"','/guide','/you'],
  ['const message = "Hi {{name}}"','name','other'],
  ['const heading = "Read %s"','%s','%d'],
  ['const title = "Visit https://example.org"','org','com'],
  ['fetch(url, {body:"query"})','query','reply'],
  ['import data from "./labels"','labels','config'],
  ['const label = "Old"','"Old"','"New']
])assert(!edits(input,from,to),input);
const wheelFile='apps/web/src/services/zodiacWheelFacts.ts';
assert(edits('const dignityLabels = { fall: "Fall" }','Fall','In fall',wheelFile));
assert(!edits('const points = new Set(["Moon"])','Moon','Sun',wheelFile));
assert(!edits('function wheelDegree(n: number) {return n + 1;}','1','2',wheelFile));
assert(!edits('const request = { body: "command" }','command','response'));
const jsonFile='apps/web/src/features/calendar/data/lunar-journal.entries.json';
const record='{"entries":[{"contentKey":"abc","title":"Sky","blocks":[{"text":"Hello"}]}]}';
assert(edits(record,'Hello','Hi',jsonFile));
assert(!edits(record,'abc','def',jsonFile));
assert(!edits(record,'Hello','Hi"',jsonFile));
assert(!edits('{"provenance":{"body":"Saved"}}','Saved','Other','apps/web/src/content/skyDailySummaryClauses.json'));
assert(!onlyPresentationText(view,undefined,'<p>New</p>'));
assert(!onlyPresentationText(view,'<p>Old</p>',undefined));
assert(!onlyPresentationText(view,'<p>Same</p>','<p>Same</p>'));
for(const file of [phaseSource,hourSource,'apps/web/src/services/ephemeris.ts','api/index.ts',
  'apps/web/src/content/fallbackArchitectureV3/bundle.ts','apps/web/src/content/cmsSurfaceOverrides.ts'])
  assert(!edits('const title = "Old"','Old','New',file),file);

const textAreas={
  'features/account/AccountView.tsx':'reader-viewport-containment',
  'features/articles/ArticlesExperience.tsx':'article-navigation-stability',
  'features/auth/SignupView.tsx':'reader-viewport-containment',
  'features/calendar/CalendarView.tsx':'calendar-day-summary',
  'features/friends/FriendRow.tsx':'friends-directory-handoff',
  'features/horoscopes/HoroscopeReader.tsx':'horoscope-reader-ux',
  'features/learn/LearnExperience.tsx':'astro-101-learn',
  'features/reports/Reports.tsx':'reports-handoff',
  'features/settings/GuestSettingsView.tsx':'reader-viewport-containment',
  'features/sky/SkyToday.tsx':'sky-daily-summary',
  'features/you/YouRoute.tsx':'you-transit-card-flow',
  'components/PortalTopbar.tsx':'header-navigation-overflow'
};
for(const [entry,journey] of Object.entries(textAreas)) {
  const file='apps/web/src/'+entry;
  assert(edits('<p>Before</p>','Before','After',file));
  assert(presentationJourneys(file).includes('tests/visual/'+journey+'.spec.ts'),file);
}
for(const file of execFileSync('git',['ls-files','apps/web/src','apps/admin/src','src/shared/components','src/shared/features'],{encoding:'utf8'}).trim().split('\n')) {
  for(const pin of presentationJourneys(file))assert(workflowSources.includes(pin),'Missing runnable journey for '+file+': '+pin);
}

// Use real modules, imports, registered API commands and browser jobs together.
const priorText=new Map();
for(const [file,from,to] of [
  [view.replace('Example','FriendChartDeleteDialog'),/>([^<>\n]+)<\/button>/u,'>Earlier $1</button>'],
  ['apps/web/src/features/settings/GuestSettingsView.tsx',/aria-label="/u,'aria-label="Earlier '],
  ['apps/web/src/content/learnIndexCatalog.ts',/label: "/u,'label: "Earlier '],
  ['apps/web/src/features/you/natalAspectPatternLabels.ts',/feel: "/u,'feel: "Earlier '],
  ['apps/admin/src/AdminAccessGate.tsx',/<h2>/u,'<h2>Earlier '],
  ['apps/web/src/content/skyDebilityCopy.ts',/helpTitle: "/u,'helpTitle: "Earlier '],
  ['apps/web/src/content/skyDailySummaryAssembly.json',/"opening": "/u,'"opening": "Earlier ']
]) {
  const actual=readFileSync(file,'utf8');
  assert(edits(actual,from,to,file),file);
  priorText.set(file,actual.replace(from,to));
}
const textPlan=createAffectedPlan({files:[...priorText.keys()],head,base:head},(_,__,file)=>priorText.get(file));
for(const file of priorText.keys()) {
  assert(textPlan.reasons.includes('Display text only: '+file),file);
  for(const pin of presentationJourneys(file))assert(textPlan.browserSpecs.includes(pin),pin);
}
assert(textPlan.browserJobs.includes('visual-smoke'));
assert(textPlan.apiCommands.includes('npm run test:reader-copy-boundary'));
assert(textPlan.apiCommands.some(command=>command.includes('test-content-studio-crud-contract')));
assert(textPlan.apiCommands.length<fullBrowserPlan.apiCommands.length);
assert(!textPlan.browserSpecs.includes('tests/visual/design-handoff-pages.spec.ts'));
assert(textPlan.browserSpecs.includes('tests/visual/mobile-parity.spec.ts'),'Keep the inline Friends delete dialog renderer');
assert(textPlan.browserSpecs.includes('tests/visual/calendar-workspace.spec.ts'),'Keep the direct summary catalog import');
assert(textPlan.apiCommands.includes('node --import tsx scripts/test-content-live-status.mts'));
assert(textPlan.apiCommands.includes('node scripts/test-content-live-status-node-runtime.mjs'));
assert(!textPlan.apiCommands.includes('node --import tsx scripts/test-horoscope-owner-publication.mts'));
assert(!textPlan.browserSpecs.includes('tests/visual/horoscope-writing.spec.ts'));
assert(textPlan.browserSpecs.length<fullBrowserPlan.browserSpecs.length/4);
assert(!textPlan.browserSpecs.includes('tests/visual/calendar-month-overview.spec.ts'));
const textMixed=createAffectedPlan({files:[view.replace('Example','FriendChartDeleteDialog'),
  'apps/web/src/services/ephemeris.ts'],head,base:head},(_,__,file)=>priorText.get(file));
assert.deepEqual(textMixed.browserSpecs,fullBrowserPlan.browserSpecs);
assert.deepEqual(textMixed.apiCommands,fullBrowserPlan.apiCommands);
console.log('PASS display text, templates, real reader and Studio journeys, protected data and mixed behavior');

// The shared key list is eligible only when all other surfaces are identical.
const keysFile='apps/web/src/content/cmsSurfaceOverrides.ts';
const keys=readFileSync(keysFile,'utf8');
const differentKey=keys.replace('cms/sky-debility/dignityDefinition','cms/sky-debility/alternate');
assert(onlySkyDignityKeys(differentKey,keys));
assert(onlySkyDignityKeys('import { skyDebilityFields } from "./skyDebilityCatalog";\n'+differentKey,keys));
assert(!onlySkyDignityKeys(undefined,keys));
assert(!onlySkyDignityKeys(keys,keys));
assert(!onlySkyDignityKeys(differentKey,keys.replace('cms/sky-retrograde-summary','cms/unrelated')));
assert(!onlySkyDignityKeys(differentKey,keys+'\nexport const other = true;'));
assert(!onlySkyDignityKeys(differentKey,keys+'{'));
const dignityPaths=['apps/web/src/content/skyDebilityCopy.ts','apps/web/src/features/sky/SkyDebilityCard.tsx','apps/web/src/styles/sky-debility.css',keysFile];
const topicFile=dignityPaths[0];
const topics=readFileSync(topicFile,'utf8');
const priorTopics=topics.replace(/(\n  Venus: )"[^"]+"/u,'$1"Earlier topic"');
assert(onlySkyTopicLabels(priorTopics,topics));
assert(!onlySkyTopicLabels(undefined,topics));
assert(!onlySkyTopicLabels(topics,topics));
for(const other of [
  topics.replace('Venus:','Other:'), topics.replace('Venus:','Sun:'),
  topics.replace(/  Venus: [^\n]+\n/u,''), topics.replace('Venus:', 'Extra: "X", Venus:'),
  topics.replace(/Venus: "[^"]+"/u, 'Venus: ""'),
  topics.replace(/Venus: "[^"]+"/u, 'Venus: makeTopic()'),
  topics.replace('skyDignitySummary =', 'differentSummary ='),
  topics.replace('publicationAllowsContent(', 'otherCheck('), topics+'{'
])assert(!onlySkyTopicLabels(priorTopics,other));
const labelPlan=createAffectedPlan({files:[topicFile,'scripts/test-sky-debility-presentation.mts',
  'tests/visual/sky-debility-reader.spec.ts','tests/visual/sky-debility-production.spec.ts'],head,base:head},()=>priorTopics);
assert(labelPlan.reasons.includes('Sky topic labels: '+topicFile));
for(const spec of ['handoff-v4-states','sky-dignity-visibility'])
  assert(labelPlan.browserSpecs.includes('tests/visual/'+spec+'.spec.ts'));
for(const spec of ['design-handoff-pages','sky-early-loading','sky-compiled-guest-readiness','mobile-parity'])
  assert(!labelPlan.browserSpecs.includes('tests/visual/'+spec+'.spec.ts'));
assert(labelPlan.browserJobs.includes('visual-smoke'));
assert(labelPlan.apiCommands.includes('npm run test:reader-copy-boundary'));
assert(labelPlan.apiCommands.some(command=>command.includes('test-content-studio-crud-contract')));
const mixedPlan=createAffectedPlan({files:[topicFile,dignityPaths[2]],head,base:head},()=>priorTopics);
assert(mixedPlan.browserSpecs.includes('tests/visual/design-handoff-pages.spec.ts'));
assert(mixedPlan.browserSpecs.includes('tests/visual/sky-early-loading.spec.ts'));

const dignityPlan=createAffectedPlan({files:dignityPaths,head,base:head},()=>differentKey);
assert.equal(dignityPlan.reasons.filter(reason=>reason.startsWith('Sky dignity reader:')).length,4);
for(const spec of ['sky-daily-summary','sky-dignity-visibility','sky-summary-studio','sky-anonymous-startup','sky-source-recovery','sky-live-clock','design-handoff-pages','handoff-v4-states','mobile-parity','generic-sky-key-dates','you-transit-card-flow'])
  assert(dignityPlan.browserSpecs.includes('tests/visual/'+spec+'.spec.ts'),spec);
assert(dignityPlan.browserJobs.includes('visual-smoke'));
for(const name of ['test:reader-copy-boundary','test-content-studio-crud-contract','test-calendar-planetary-studio'])
  assert(dignityPlan.apiCommands.some(command=>command.includes(name)),name);
assert(!dignityPlan.browserSpecs.includes('tests/visual/friends-feed-exact.spec.ts'));
const sharedKeysPlan=createAffectedPlan({files:[keysFile],head,base:head},()=>differentKey.replace('cms/sky-retrograde-summary','cms/unrelated'));
assert.deepEqual(sharedKeysPlan.browserSpecs,fullBrowserPlan.browserSpecs);
assert.deepEqual(sharedKeysPlan.apiCommands,fullBrowserPlan.apiCommands);
const dignityAndCalculation=planFor([...dignityPaths.slice(0,3),'apps/web/src/services/planetSignDignity.mjs']);
assert.deepEqual(dignityAndCalculation.browserSpecs,fullBrowserPlan.browserSpecs);
assert.deepEqual(dignityAndCalculation.apiCommands,fullBrowserPlan.apiCommands);

const skyUi=planFor(['apps/web/src/features/sky/SkyDatePicker.tsx']);
assert(skyUi.browserSpecs.includes('tests/visual/sky-live-clock.spec.ts'));
assert(!skyUi.browserSpecs.includes('tests/visual/horoscope-model-choice.spec.ts'));
const theme=planFor(['apps/web/src/styles/theme.css']);
assert.equal(theme.apiCommands.length,0);assert.deepEqual(theme.browserSpecs,unknown.browserSpecs,'Shared theme retains all browser surfaces');
const unmappedUi=planFor(['apps/web/src/components/NewUnmappedCard.tsx']);
assert.equal(unmappedUi.apiCommands.length,0);assert.deepEqual(unmappedUi.browserSpecs,unknown.browserSpecs,'An unmapped UI component retains broad browser coverage');
const globalUi=planFor(['apps/web/src/components/PageLoading.tsx']);
assert.deepEqual(globalUi.browserSpecs,unknown.browserSpecs,'Shared App UI retains all browser surfaces');
assert.throws(()=>revisionRange({PR_BASE_SHA:'bad',HEAD_SHA:head}));
assert.throws(()=>validateTestPlan({...browser,head:'b'.repeat(40)},{head}));
assert.throws(()=>validateTestPlan({...browser,apiCommands:['node scripts/not-registered.mjs'],apiShards:[3]},{commands:apiTestCommands(pkg)}));
assert.throws(()=>validateTestPlan({...natal,apiShards:[]}));
assert.throws(()=>validateTestPlan({...browser,browserSpecs:['../private.spec.ts']}));
assert.throws(()=>validateTestPlan({...browser,browserSpecs:[...browser.browserSpecs,...browser.browserSpecs]}));
checkAffectedApiGate('success','skipped',documentation);
checkAffectedApiGate('success','success',natal);
for(const result of ['failure','cancelled','skipped',undefined])assert.throws(()=>checkAffectedApiGate('success',result,natal));
for(const result of ['failure','cancelled','skipped'])assert.throws(()=>checkAffectedApiGate(result,'success',natal));
assert.throws(()=>checkAffectedApiGate('success','skipped',null));

const directory=realpathSync(mkdtempSync(path.join(tmpdir(),'affected-ci-contract-')));
const fixtureFiles=new Set();
const write=(name,text)=>{fixtureFiles.add(name);mkdirSync(path.dirname(path.join(directory,name)),{recursive:true});writeFileSync(path.join(directory,name),text);};
try {
  const output=path.join(directory,'scope-output.txt');
  const selector=fileURLToPath(new URL('./ci-affected-tests.mjs',import.meta.url));
  const cliEnv={PATH:process.env.PATH,HEAD_SHA:head,AFFECTED_BASE_SHA:head,GITHUB_OUTPUT:output};
  const empty=JSON.parse(execFileSync(process.execPath,[selector,'--json'],{env:cliEnv,encoding:'utf8'}));
  assert.equal(empty.apiCommands.length,0);assert.equal(empty.browserJobs.length,0);
  const outputs=Object.fromEntries(readFileSync(output,'utf8').trim().split('\n').map(line=>{const index=line.indexOf('=');return [line.slice(0,index),line.slice(index+1)];}));
  assert.equal(outputs.api_needed,'false');assert.equal(outputs.studio_admin_flows,'false');
  assert.equal(JSON.parse(outputs.test_plan).head,head);
  assert.notEqual(spawnSync(process.execPath,[selector,'--worktree'],{env:cliEnv,stdio:'pipe'}).status,0);
  assert.throws(()=>revisionRange({HEAD_SHA:'0'.repeat(40)}));
  const nightlyOut=path.join(directory,'nightly-output');
  execFileSync(process.execPath,[selector],{env:{...cliEnv,...schedule,GITHUB_OUTPUT:nightlyOut}});
  const scheduled=readFileSync(nightlyOut,'utf8');
  assert(scheduled.includes('studio_admin_shards=[1,2,3,4,5,6,7,8]'));
  assert(scheduled.includes('reader_surface_shards=[1,2,3]'));
  assert.notEqual(spawnSync(process.execPath,[selector,'--unknown'],{env:cliEnv,stdio:'pipe'}).status,0);
  write('src/shared.ts','export const value=1;');
  write('src/reexport.ts',"export {value} from './shared.js';");
  write('tests/worker.mts',"await import('../src/reexport.js'); const file=new URL('../apps/web/supabase/migrations/example.sql',import.meta.url);");
  write('tests/test.mjs',"require('./worker.mts');");
  write('tests/sql-only.mts',"const migrations=['example.sql'];");
  write('apps/web/supabase/migrations/example.sql','select 1;');
  const graph=createDependencyGraph(directory,['src/shared.ts','src/reexport.ts','tests/worker.mts','tests/test.mjs','tests/sql-only.mts','apps/web/supabase/migrations/example.sql']);
  assert(graph.reaches(['tests/test.mjs'],new Set(['src/shared.ts'])),'Transitive source and JS-to-TS resolution');
  assert(graph.reaches(['tests/test.mjs'],new Set(['apps/web/supabase/migrations/example.sql'])),'SQL dependency');
  assert(graph.reaches(['tests/sql-only.mts'],new Set(['apps/web/supabase/migrations/example.sql'])),'Literal migration catalog');
  write('tests/admin-directory.mts',"import fs from 'node:fs'; fs.readdirSync('api/admin');");
  write('tests/admin-directory-wrapper.mts',"import './admin-directory.mts';");
  write('tests/admin-directory-label.mts',"const label='api/admin';");
  write('api/admin/existing.ts',"import '../../src/shared';");
  const directoryGraph=createDependencyGraph(directory,[...fixtureFiles]);
  for(const entry of ['api/admin/new.ts','api/admin/removed.ts']) {
    assert(directoryGraph.reaches(['tests/admin-directory-wrapper.mts'],new Set([entry])),`${entry} must invalidate stale directory-consumer evidence even when absent from the current file list`);
  }
  assert(directoryGraph.reaches(['tests/admin-directory.mts'],new Set(['src/shared.ts'])),'Dynamically enumerated handler imports remain dependencies');
  assert(!directoryGraph.reaches(['tests/admin-directory.mts'],new Set(['api/other/new.ts'])),'Unrelated directories do not invalidate this consumer');
  assert(directoryGraph.reaches(['tests/admin-directory.mts'],new Set(['api/admin/new-directory/new.ts'])),'A new descendant can introduce a directory entry absent from the tracked file list');
  assert(!directoryGraph.reaches(['tests/admin-directory-label.mts'],new Set(['api/admin/new.ts'])),'A directory label is not a filesystem read');
  assert(!graph.reaches(['tests/test.mjs'],new Set(['src/other.ts'])));

  write('src/types-only.ts',"import type {Value} from './shared.js'; export {type Value as Other} from './shared.js';");
  write('src/metadata.ts',"export const sources=[{path:'src/shared.ts'}];");
  write('src/raw.ts',"import './shared.js';");
  write('tests/text.mts',"import{readFileSync}from'node:fs';readFileSync('../src/raw.ts','utf8');");
  write('apps/web/src/App.tsx',"import './features/friends/Card'; import './features/sky/Card';");
  write('apps/web/src/features/friends/Card.tsx',"import './card.css'; export const Card=()=> <div className='friend-detail-page'/>;");
  write('apps/web/src/features/friends/card.css',"@import './palette.css';");
  write('apps/web/src/features/friends/palette.css','');
  write('apps/web/src/features/sky/Card.tsx','export const Card=()=>null;');
  write('tests/visual/interpolated-renderer.spec.ts',"build({stdin:{resolveDir:process.cwd(),contents:`const fixture = ${42}; import {Card} from './apps/web/src/features/friends/Card';`}});");
  write('tests/visual/friends.spec.ts',"const route=`/#friends?chart=${'fixture'}`;");
  write('tests/visual/sky.spec.ts',"import '../../apps/web/src/App'; const route='/#sky';");
  write('tests/visual/admin.spec.ts',"import '../../apps/web/src/App'; const route='/admin/index.html';");
  write('tests/visual/admin-hash.spec.ts',"const route='/admin/content#friends';");
  write('tests/visual/mixed-hash.spec.ts',"const routes=['/admin/content#friends','/#friends'];");
  write('tests/helpers/locator.ts',"export const selector='.friend-detail-page > button';");
  write('tests/visual/selector.spec.ts',"import '../helpers/locator';");
  write('tests/visual/stylesheet-only.spec.ts',"import '../../apps/web/src/features/friends/card.css';");
  write('tests/visual/source-css.spec.ts',"readFileSync('apps/web/src/features/friends/palette.css');");
  write('tests/visual/text-only.spec.ts',"expect(page.locator('.friend-detail-page h1')).toHaveText(expected);");
  write('tests/visual/measure.spec.ts',"page.locator('.friend-detail-page').boundingBox();");
  write('tests/visual/unknown-route.spec.ts',"import '../../apps/web/src/App';");
  write('tests/visual/dynamic-route.spec.ts',"const route=`/#${name}`;");
  write('tests/ssr.mts',"server.ssrLoadModule('/src/features/friends/Card.tsx');");
  write('src/worker.ts',"import './shared.js';");
  write('src/worker-loader.ts',"new Worker(new URL('./worker.ts',import.meta.url));");
  write('src/process-shared.cjs','module.exports=1;');
  write('tests/process-helper.mts',"const value=require('../src/process-shared.cjs');");
  write('tests/forked.mjs',"fork(path.resolve('tests/process-helper.mts'),[]);");
  write('tests/spawned.mjs',"spawn(process.execPath,['--import','tsx',path.resolve('tests/process-helper.mts')]);");
  const uiGraph=createDependencyGraph(directory,[...fixtureFiles]);
  assert(uiGraph.reachesBrowser(['tests/visual/interpolated-renderer.spec.ts'],new Set(['apps/web/src/features/friends/Card.tsx']),true),'A real renderer import after a template interpolation remains an executable dependency');
  const friendCard=new Set(['apps/web/src/features/friends/Card.tsx']);
  assert(!uiGraph.reaches(['src/types-only.ts'],new Set(['src/shared.ts'])),'Type-only imports and exports do not execute a module');
  assert(!uiGraph.reaches(['src/metadata.ts'],new Set(['src/shared.ts'])),'Source path metadata is not an import');
  assert(uiGraph.reaches(['tests/text.mts'],new Set(['src/raw.ts'])),'Text reads depend on the exact file');
  assert(!uiGraph.reaches(['tests/text.mts'],new Set(['src/shared.ts'])),'Reading source text must not execute its imports');
  assert(uiGraph.reaches(['src/worker-loader.ts'],new Set(['src/shared.ts'])),'Worker URL imports remain transitive');
  assert(uiGraph.reaches(['tests/forked.mjs'],new Set(['src/process-shared.cjs'])),'Forked helpers retain their transitive CommonJS consumers');
  assert(uiGraph.reaches(['tests/spawned.mjs'],new Set(['src/process-shared.cjs'])),'Node subprocess helpers retain their transitive consumers');
  assert(uiGraph.reaches(['tests/ssr.mts'],friendCard),'Resolve Vite SSR /src modules');
  assert(!uiGraph.reaches(['tests/visual/friends.spec.ts'],friendCard),'Browser route evidence must not create API dependencies');
  assert(uiGraph.reachesBrowser(['tests/visual/friends.spec.ts'],friendCard,true),'A route journey covers its composed UI');
  assert(!uiGraph.reachesBrowser(['tests/visual/sky.spec.ts'],friendCard,true),'An App helper import must not render unrelated views');
  assert(!uiGraph.reachesBrowser(['tests/visual/admin.spec.ts'],friendCard,true),'Studio navigation must not render the public App');
  assert(!uiGraph.reachesBrowser(['tests/visual/admin-hash.spec.ts'],friendCard,true));
  assert(uiGraph.reachesBrowser(['tests/visual/mixed-hash.spec.ts'],friendCard,true));
  const classes=new Set(['friend-detail-page']);
  const layout={classes,changedClasses:new Set()},renamed={classes,changedClasses:classes};
  const palette=new Set(['apps/web/src/features/friends/palette.css']);
  for(const file of ['source-css','interpolated-renderer','measure','selector']) {
    assert(uiGraph.reachesStyle(['tests/visual/'+file+'.spec.ts'],palette,layout),file);
  }
  for(const file of ['stylesheet-only','text-only']) {
    assert(!uiGraph.reachesStyle(['tests/visual/'+file+'.spec.ts'],palette,layout),file);
  }
  assert(!uiGraph.reachesStyle(['tests/visual/text-only.spec.ts'],friendCard,layout));
  assert(uiGraph.reachesStyle(['tests/visual/text-only.spec.ts'],friendCard,renamed),'Class removal breaks text locators too');
  assert(uiGraph.reaches(['tests/visual/stylesheet-only.spec.ts'],palette),'Unverified CSS keeps its transitive imports');
  for(const file of ['selector','interpolated-renderer','dynamic-route','measure']) {
    assert(uiGraph.reachesStyle(['tests/visual/'+file+'.spec.ts'],friendCard,layout),file);
  }
  assert(!uiGraph.reachesStyle(['tests/visual/friends.spec.ts'],friendCard,layout),'Sharing a route alone is insufficient');
  assert(uiGraph.reachesBrowser(['tests/visual/unknown-route.spec.ts'],friendCard,true),'Unknown App journeys retain broad coverage');
  assert(uiGraph.reachesBrowser(['tests/visual/dynamic-route.spec.ts'],friendCard,true),'Dynamic route selection retains all possible surfaces');
  assert(uiGraph.reachesBrowser(['tests/visual/friends.spec.ts'],new Set(['apps/web/src/features/friends/palette.css']),true),'Follow stylesheet imports');
  for(const file of fixtureFiles)if(file.startsWith('tests/visual/')&&file.endsWith('.spec.ts'))rmSync(path.join(directory,file));

  const commands=['node scripts/a.mjs','node scripts/b.mjs'];
  write('package.json',JSON.stringify({type:'module',scripts:{'test:content-studio-api':commands.join(' && '),'qa:admin-bundle':''}}));
  write('scripts/a.mjs',"throw new Error('Unselected command executed');");
  write('scripts/b.mjs',"import{appendFileSync}from'node:fs';appendFileSync('executed.txt','B');");
  execFileSync('git',['init','--quiet'],{cwd:directory});
  execFileSync('git',['add','.'],{cwd:directory});
  execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--quiet','-m','Synthetic selection fixture'],{cwd:directory});
  const fixtureHead=execFileSync('git',['rev-parse','HEAD'],{cwd:directory,encoding:'utf8'}).trim();
  const fixturePlan={...documentation,head:fixtureHead,apiCommands:[commands[1]],apiShards:[3]};
  const runner=fileURLToPath(new URL('./run-content-studio-api-shard.mjs',import.meta.url));
  const run=()=>spawnSync(process.execPath,[runner,'--shard','3'],{cwd:directory,env:{PATH:process.env.PATH,CI_AFFECTED_TEST_PLAN:JSON.stringify(fixturePlan)},encoding:'utf8'});
  assert.equal(run().status,0);assert.equal(readFileSync(path.join(directory,'executed.txt'),'utf8'),'B');
  write('scripts/b.mjs','process.exit(7);');assert.equal(run().status,7,'Selected child failure must fail the shard');
  fixturePlan.head='b'.repeat(40);assert.notEqual(run().status,0,'Stale revision plan must fail before execution');

  const playwright=fileURLToPath(new URL('../node_modules/@playwright/test/index.mjs',import.meta.url));
  const log=path.join(directory,'browser.txt');
  const source=label=>`import {test} from ${JSON.stringify(playwright)};import{appendFileSync}from'node:fs';test('${label}',()=>appendFileSync(${JSON.stringify(log)},'${label}'));`;
  const aFile='tests/visual/a.spec.ts';
  const sameFile=source('A')+"\ntest('A2',()=>appendFileSync("+JSON.stringify(log)+",'A2'));";
  write(aFile,sameFile);write('tests/visual/b.spec.ts',source('B'));
  write('playwright.config.ts',`export default {testDir:'./tests/visual',reporter:'list',workers:1,outputDir:${JSON.stringify(path.join(directory,'results'))}};`);
  const edits=createCasePlanner(directory,()=>sameFile.replace("test('A',","test('A1',"));
  edits.edited(aFile);
  const selected={...documentation,browserSpecs:[aFile],browserJobs:['fixture'],...edits.finish()};
  assert.deepEqual(selected.browserCases,{[aFile]:[1]});
  const names=['A','A2'].map(title=>aFile+' › '+title);
  const locations=new Map(names.map((id,i)=>[id,i+1]));
  assert.deepEqual(affectedBrowserIdentities(names,selected,locations),[names[0]]);
  assert.throws(()=>affectedBrowserIdentities(names,selected),/Missing Playwright case/u);
  assert.throws(()=>affectedBrowserIdentities(names.slice(1),selected,locations),/Missing affected test/u);
  assert.deepEqual(affectedBrowserIdentities(names.slice(1),selected,locations,{filtered:true}),[]);
  for(const browserCases of [{},{[aFile]:[]},{[aFile]:[0]},{[aFile]:[1,1]},{[aFile]:[2,1]},{[collision[1]]:[1]}])
    assert.throws(()=>validateTestPlan({...selected,browserCases}));
  const fixture='tests/studio-auth/control.spec.ts';
  const controls=[
    "const find = p => p.locator('.admin-filter-disclosure');",
    "test('A', async ({page})=>find(page));",
    "test('B', async ({page})=>page.locator('.admin-access-gate'));",
    "test('C', async ({page})=>page.getByRole('button',{name:'A'}));"
  ].join('\n');
  const [control]=classifyUiPresentation('studio','a.tsx','<button type="button" className="admin-filter-disclosure">A</button>',
    '<button type="button" className="admin-filter-disclosure compact">A</button>').controls;
  write(fixture,controls);
  const scope=createCasePlanner(directory,()=>controls);
  scope.ui(fixture,control);
  assert.deepEqual(scope.finish(),{browserCases:{[fixture]:[2,4]}},'Follow helper and button name across the Studio and web runners');
  for(const prior of [null,controls.replace("'.admin-filter-disclosure'","'.other'")]) {
    const planner=createCasePlanner(directory,()=>prior);
    planner.ui(fixture,control);planner.edited(fixture);
    assert.deepEqual(planner.finish(),{});assert(planner.whole.has(fixture));
  }
  write(fixture,'test.describe.serial(()=>{\n'+controls+'\n});');
  const serial=createCasePlanner(directory,()=>null);
  serial.ui(fixture,control);
  assert.deepEqual(serial.finish(),{});assert(serial.whole.has(fixture));
  write(fixture,[
    'test.describe("A",()=>{',
    "test.beforeEach(({page})=>page.locator('.admin-filter-disclosure'));",
    "test('B',()=>{});",
    '});',
    "test('C',()=>{});"
  ].join('\n'));
  const hooks=createCasePlanner(directory,()=>null);
  hooks.ui(fixture,control);
  assert.deepEqual(hooks.finish(),{browserCases:{[fixture]:[3]}});
  const studioMatrix=[
    "const target = p => p.locator('.admin-filter-disclosure');",
    "test('A', async ({page})=>{ await target(page).click(); await expect(page.locator('.admin-access-gate')).toBeVisible(); });",
    "for (const width of [375, 768, 1280]) for (const theme of ['light','dark']) {",
    "test("+'`B ${width} ${theme}`'+", async ({page})=>{ const view=target(page); await expect(view).toHaveCSS('position','fixed'); });",
    "}",
    "test('C', async ({page})=>{ await page.getByRole('button',{name:'A'}).click(); });"
  ].join('\n');
  write(fixture,studioMatrix);
  const studioPlan=(layout,prior)=>{
    const planner=createCasePlanner(directory,()=>prior);
    planner.ui(fixture,layout);
    if(prior)planner.edited(fixture);
    return planner.finish();
  };
  const scoped=studioPlan(control);
  assert.deepEqual(scoped,{browserCases:{[fixture]:[4]},browserVariants:{[fixture]:{4:['B 375 light','B 1280 dark']}}});
  assert.deepEqual(studioPlan({...control,keepMatrix:true}),{browserCases:{[fixture]:[4]}});
  assert.deepEqual(studioPlan(control,studioMatrix.replace("'C'","'C1'")).browserCases[fixture],[4,6]);
  const variantPlan={...selected,browserSpecs:[fixture],...scoped};
  validateTestPlan(variantPlan);
  const rows=[375,768,1280].flatMap(w=>['light','dark'].map(t=>fixture+' › B '+w+' '+t));
  const rowLines=new Map(rows.map(name=>[name,4]));
  assert.deepEqual(affectedBrowserIdentities(rows,variantPlan,rowLines),[rows[0],rows[5]]);
  assert.throws(()=>affectedBrowserIdentities(rows.slice(1),variantPlan,rowLines),/Missing affected browser variation/);
  rmSync(path.join(directory,fixture));
  const mixed=structuredClone(previousUi);
  mixed.set(navigationSpecs[2],mixed.get(navigationSpecs[2]).replace('exact:true','exact:false'));
  assert(presentationPlan([...mixed.keys()],mixed).browserSpecs.includes(navigationSpecs[2]),'Retain independent locator option edits');
  for(const shard of ['1/2','2/2'])assert.equal(runAffectedPlaywright(['-c',path.join(directory,'playwright.config.ts'),`--shard=${shard}`],{plan:selected}),0);
  assert.equal(readFileSync(log,'utf8'),'A','Actual CLI shards run A once and omit both A2 in the same file and B');
  write('playwright.studio-admin-flows.config.ts',readFileSync(path.join(directory,'playwright.config.ts'),'utf8'));
  write('config/studio-admin-flow-test-durations.json',JSON.stringify({fallbackSeconds:1,durations:{}}));
  writeFileSync(log,'');
  const balanced=new URL('./balanced-browser-tests.mjs',import.meta.url).href;
  const cli=fileURLToPath(new URL('../node_modules/@playwright/test/cli.js',import.meta.url));
  const balancedPlan={...selected,head:fixtureHead};
  for(const shard of ['1/7','7/7']) {
    const code=`import{main}from ${JSON.stringify(balanced)};process.exitCode=main(['--config','playwright.studio-admin-flows.config.ts',${JSON.stringify(shard)}],{cli:${JSON.stringify(cli)}});`;
    const result=spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:directory,env:{PATH:process.env.PATH,CI_AFFECTED_TEST_PLAN:JSON.stringify(balancedPlan)},encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
  }
  assert.equal(readFileSync(log,'utf8'),'A','Balanced CLI omits the same-file neighbor and accepts proved empty shards');
  write('tests/studio-auth/a.spec.ts',source('AUTH_A'));
  write('playwright.fixture-auth.config.ts',`export default {testDir:'./tests/studio-auth',reporter:'list',workers:1,outputDir:${JSON.stringify(path.join(directory,'auth-results'))}};`);
  writeFileSync(log,'');
  const authSelected={...selected,browserSpecs:['tests/studio-auth/a.spec.ts'],browserCases:undefined};
  assert.equal(runAffectedPlaywright(['-c',path.join(directory,'playwright.fixture-auth.config.ts')],{plan:authSelected}),0);
  assert.equal(readFileSync(log,'utf8'),'AUTH_A','The actual affected CLI must execute the canonical auth file without running its same-basename visual neighbor');
  write('playwright.studio-admin-flows.config.ts',readFileSync(path.join(directory,'playwright.fixture-auth.config.ts'),'utf8'));
  writeFileSync(log,'');
  const authBalancedPlan={...authSelected,head:fixtureHead};
  for(const shard of ['1/7','7/7']) {
    const code=`import{main}from ${JSON.stringify(balanced)};process.exitCode=main(['--config','playwright.studio-admin-flows.config.ts',${JSON.stringify(shard)}],{cli:${JSON.stringify(cli)}});`;
    const result=spawnSync(process.execPath,['--input-type=module','-e',code],{cwd:directory,env:{PATH:process.env.PATH,CI_AFFECTED_TEST_PLAN:JSON.stringify(authBalancedPlan)},encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
  }
  assert.equal(readFileSync(log,'utf8'),'AUTH_A','Balanced selection preserves the complete canonical auth file and accepts only proved empty shards');
  write('tests/visual/a.spec.ts',`import{test}from ${JSON.stringify(playwright)};test('failed affected case',()=>{throw new Error('Synthetic selected failure');});`);
  assert.notEqual(runAffectedPlaywright(['-c',path.join(directory,'playwright.config.ts')],{plan:selected,execute:(...args)=>spawnSync(args[0],args[1],{stdio:'pipe'})}),0,'Browser failure must propagate');
} finally {rmSync(directory,{recursive:true,force:true});}
console.log('PASS affected selection: Friends and Sky UI scope; shared theme/App UI and unknown fallbacks; runtime versus type/text/metadata dependencies; routes, CSS, SSR, workers and SQL; stale/malformed/missing plans; required-gate failures; actual selected API/browser execution, sharded union and failure propagation.');
