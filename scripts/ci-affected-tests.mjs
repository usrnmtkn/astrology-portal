import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync, existsSync, lstatSync, readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {browserContext,planBrowserEvidence} from './ci-browser-reuse.mjs';
import {presentationJourneys,presentationOnly} from './ci-presentation-text.mjs';
import {uiPresentation} from './ci-ui-presentation.mjs';
import {createCasePlanner} from './ci-browser-cases.mjs';
import {calendarPresentation,phaseSource,hourSource,baseSource,hourEditionOnly,unchangedOutsideHourDetail} from './ci-calendar-presentation.mjs';
import {apiCommandShards} from './run-content-studio-api-shard.mjs';
import {expandMatrixValues, expandNpmScripts, specsSelectedByConfig} from './test-browser-suite-coverage.mjs';
import {apiTestCommands,validateTestPlan,preflightInventory,hourEditionFile,hourDetailSpecs,hourDetailCommand} from './ci-test-plan.mjs';

const nonRuntime = /^(?:docs\/|README(?:\.[^/]+)?$|LICENSE(?:\.[^/]+)?$|AGENTS\.md$|CLAUDE\.md$)/u;
const infrastructure = /^(?:\.github\/workflows\/|scripts\/(?:ci-|test-ci-|check-affected-api-gate|check-browser-release-gate|test-browser-release-gate|test-browser-suite-coverage|test-content-studio-api-shards|run-content-studio-api-shard|run-affected-playwright|balanced-browser-tests|test-browser-balance)|config\/.*(?:durations|timings).*\.json$)/u;
const budget = /^scripts\/(?:(?:web|admin)-bundle-budgets\.json|check-(?:web|admin)-bundle-budgets\.mjs|release-build-preflight\.mjs)$/u;
// These two server registries aggregate unrelated content families. For a
// verified wording change, cover the registry itself without selecting every
// browser fixture that happens to initialize the Studio API.
const contentRegistries = ['api/_lib/content-live-status.ts','api/admin/generated-content-libraries.ts'];
const registryContracts = [
  'scripts/test-content-live-status.mts','scripts/test-content-live-status-node-runtime.mjs',
  'scripts/test-content-studio-crud-contract.mjs'
];
const webUi = /^apps\/web\/src\/(?:(?:features|components|routes)\/.*\.(?:[jt]sx|css)|styles\/.*\.css)$/u;
const sharedCalendarFiles = new Set([
  'CalendarPassageProse.tsx',
  'calendarLunationCopy.ts',
  'calendarMoonCycle.ts',
  'calendarMoonFallback.ts',
  'calendarTransitionPhrases.ts'
].map(name=>`src/shared/features/calendar/${name}`));
const calendarApiContracts = [
  'test-calendar-assembly-editing.mts',
  'test-calendar-passage-editor.mts',
  'test-calendar-season-phrase-api.mts',
  'test-calendar-subscriptions.mts',
  'test-calendar-hour-copy.mts',
  'test-calendar-transition-phrases.mts',
  'test-calendar-workspace.mts',
  'test-lunation-timing-variables.mts',
  'test-studio-moon-timing.mts'
].map(name=>`scripts/${name}`);
// Browser journeys can enter Calendar via a navigation control, a dynamic URL,
// or a Studio preview without importing the code they render.
const calendarBrowserContracts = [
  'calendar-moon-ui',
  'calendar-passage-editor',
  'calendar-release',
  'calendar-summary-studio',
  'calendar-template-preview',
  'calendar-transition-phrases',
  'calendar-workspace',
  'dated-sky-route-recovery',
  'horoscope-header-navigation',
  'lazy-reveal',
  'mobile-parity',
  'reader-passage-edit',
  'season-article',
  'sky-forecast-studio',
  'studio-inventory-loading',
  'studio-section-visibility',
  'studio-wide-readability',
  'sun-season-variants'
].map(name=>`tests/visual/${name}.spec.ts`).concat([
  'tests/studio-auth/studio-owner-login.spec.ts',
  'tests/studio-auth/unsaved-ingress-preview.spec.ts'
]);
// Dynamic Calendar entry points that import neither the component nor its copy.
// Direct executable, harness, fixture and stylesheet consumers are added below.
const presentationSpecs = {
  phase: ['calendar-api-loading','calendar-current-season','calendar-day-summary','calendar-journal-handoff',
    'calendar-moon-ui','calendar-reading-stability','calendar-lunar-ingresses','calendar-lunation-preview',
    'calendar-planetary-hours','visual-regression-baseline'],
  hour: ['calendar-planetary-hours','calendar-hour-subscriptions','calendar-subscriptions','visual-regression-baseline']
};
const presentationChecks = {
  phase: ['test-calendar-eclipse-classification','test-calendar-sky-events','test-studio-moon-timing'],
  hour: ['test-calendar-hour-copy','test-calendar-subscriptions']
};

// SkyOpeningView loads this card lazily. Placement articles, Studio and other
// App routes do not render it. Preserve the landing page, loading, recovery,
// date navigation, accessibility and layout checks plus actual module consumers.
// The dedicated sky-debility-summary workflow also runs every placement set,
// Studio's composition and draft journeys, and the deployed reader.
const dignityJourneys = [
  'sky-daily-summary','sky-dignity-visibility','sky-summary-paragraphs','sky-summary-supplied-copy',
  'sky-summary-studio','sky-summary-cold-hydration','sky-compiled-guest-readiness',
  'sky-early-loading','sky-loading-layout','sky-source-recovery','sky-live-clock',
  'sky-anonymous-startup','sky-direct-preparation-navigation','dated-sky-route-recovery',
  'sky-placement-date-labels','design-handoff-pages','handoff-v4-states','mobile-parity',
  'body-paragraph-type','visual-regression-baseline'
].map(name=>'tests/visual/'+name+'.spec.ts');

const topicSource = 'apps/web/src/content/skyDebilityCopy.ts';
const topicJourneys = ['handoff-v4-states','sky-dignity-visibility']
  .map(name=>'tests/visual/'+name+'.spec.ts');

// Only the seven label literals can differ. Keep keys, order, declarations,
// imports, condition copy and the publication resolver byte-for-byte intact.
export function onlySkyTopicLabels(before,after) {
  function outsideLabels(source) {
    if(typeof source!=='string')return;
    const ast=ts.createSourceFile(topicSource,source,ts.ScriptTarget.Latest,true);
    if(ast.parseDiagnostics.length)return;
    const declarations=ast.statements.filter(ts.isVariableStatement)
      .flatMap(statement=>[...statement.declarationList.declarations])
      .filter(declaration=>declaration.name.getText(ast)==='skyPlanetTopics');
    if(declarations.length!==1)return;
    const record=declarations[0].initializer;
    const planets=['Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn'];
    if(!record||!ts.isObjectLiteralExpression(record)||record.properties.length!==planets.length)return;
    const parts=[];
    let end=0;
    for(const [index,property] of record.properties.entries()) {
      if(!ts.isPropertyAssignment(property)||property.name.getText(ast)!==planets[index])return;
      const value=property.initializer;
      if(!ts.isStringLiteral(value)||!value.text.trim())return;
      parts.push(source.slice(end,value.getStart(ast)));
      end=value.end;
    }
    return JSON.stringify([...parts,source.slice(end)]);
  }
  const previous=outsideLabels(before);
  return previous!==undefined&&before!==after&&previous===outsideLabels(after);
}

const dignityFiles = new Set([
  topicSource,
  'apps/web/src/features/sky/SkyDebilityCard.tsx',
  'apps/web/src/styles/sky-debility.css'
]);
const cmsKeysFile = 'apps/web/src/content/cmsSurfaceOverrides.ts';

// Compare the entire shared key module except for this one arrow function
// and its two former Sky-only imports. No other key or import can change.
export function onlySkyDignityKeys(before,after) {
  function rest(source) {
    if(typeof source!=='string')return;
    const ast=ts.createSourceFile(cmsKeysFile,source,ts.ScriptTarget.Latest,true);
    if(ast.parseDiagnostics.length)return;
    const omit=[];
    for(const statement of ast.statements) {
      if(ts.isImportDeclaration(statement)&&[
        'import { skyDebilityFields } from "./skyDebilityCatalog";',
        'import { skyDebilityInterpretationKey } from "./skyDebilityInterpretation";'
      ].includes(statement.getText(ast)))omit.push(statement);
      if(!ts.isVariableStatement(statement))continue;
      for(const declaration of statement.declarationList.declarations) {
        if(declaration.name.getText(ast)!=='cmsSurfaceKeys'||!declaration.initializer)continue;
        const keys=ts.isAsExpression(declaration.initializer)?declaration.initializer.expression:declaration.initializer;
        if(!ts.isObjectLiteralExpression(keys))continue;
        for(const member of keys.properties) {
          if(ts.isPropertyAssignment(member)&&member.name.getText(ast)==='skyDebility'&&ts.isArrowFunction(member.initializer))omit.push(member.initializer);
        }
      }
    }
    if(omit.filter(ts.isArrowFunction).length!==1)return;
    for(const node of omit.reverse())source=source.slice(0,node.getFullStart())+source.slice(node.end);
    return source.trimStart();
  }
  const previous=rest(before);
  return previous!==undefined&&before!==after&&previous===rest(after);
}

const calendarBrowserFamily = /^tests\/visual\/(?:calendar-|dated-lunation-|lunation-)/u;
// Browser journeys load UI through routes rather than importing its components.
// Include every source in that surface, including children passed by App.tsx.
const uiSurfaces = [
  ['friends', /(?:features\/friends\/|routes\/FriendsRoute\.|components\/FriendsPageShell\.|styles\/friends(?:-|\.))/u],
  ['you|profile', /(?:features\/you\/|routes\/YouRoute\.|styles\/you-)/u],
  ['sky', /(?:features\/sky\/|routes\/SkyRoute\.|styles\/sky(?:-|\.))/u],
  ['calendar', /(?:features\/calendar\/|routes\/CalendarRoute\.|styles\/(?:lunar-calendar|calendar-))/u],
  ['horoscopes', /(?:features\/horoscopes\/|styles\/(?:horoscopes|weekly-horoscope)\.)/u],
  ['account', /(?:features\/account\/|styles\/account-)/u],
  ['settings', /(?:features\/settings\/|routes\/SettingsRoute\.|styles\/settings(?:-|\.))/u],
  ['learn|guide', /(?:features\/learn\/|styles\/learn\.)/u],
  ['signup|login|auth', /(?:features\/auth\/|styles\/auth\.)/u],
  ['reports?', /(?:features\/reports\/|components\/reports\/|routes\/ReportRoute\.|styles\/(?:reports?-|you-reports\.))/u]
];

export function configuredBrowserSpecs(source, specs) {
  const directory=path.posix.normalize(source.match(/\btestDir:\s*['"]([^'"]+)['"]/u)?.[1]??'tests/visual').replace(/\/$/u,'');
  const available=specs.filter(file=>path.posix.dirname(file)===directory);
  const names=specsSelectedByConfig(source,available.map(file=>path.posix.basename(file)));
  if(!names.length)return [];
  assert(/^tests\/(?:visual|studio-auth)$/u.test(directory),'Unsupported browser test directory');
  return names.map(name=>{
    const file=`${directory}/${name}`;
    assert(available.includes(file),`Configured browser source must be tracked: ${file}`);
    return file;
  });
}

export function browserJobCatalog(root, scripts, specs, titleFilters) {
  const workflow = readFileSync(path.join(root,'.github/workflows/visual-smoke.yml'),'utf8');
  const source = workflow.slice(workflow.indexOf('jobs:\n')+6);
  const configs = readdirSync(root).filter(file => /^playwright\..*\.config\.ts$/u.test(file));
  const jobs = {};
  const sections = [...source.matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|^env:|$(?![\s\S]))/gmu)];
  for (const [,name,body] of sections) {
    if (['scope','browser-release-gate','small-browser'].includes(name)) continue;
    const text = expandNpmScripts(expandMatrixValues(body),scripts);
    const selected = new Set(specs.filter(file => text.includes(file)));
    for (const config of configs.filter(file => text.includes(file))) {
      // Explicit paths restrict a config's testMatch. They are already
      // present in selected above. A second unrestricted use still counts.
      const calls=text.split('\n').filter(line=>line.includes(config));
      if(calls.every(line=>/tests\/(?:visual|studio-auth)\/[\w.-]+\.spec\.ts/u.test(line)))continue;
      for (const spec of configuredBrowserSpecs(readFileSync(path.join(root,config),'utf8'),specs)) selected.add(spec);
    }
    jobs[name] = [...selected].sort();
    // A secondary profile can select a few named journeys in a shared
    // spec. Only prune simple literal alternatives on a single command.
    const commands=text.match(/node scripts\/run-affected-playwright\.mjs\b/gu);
    const include=text.match(/-c playwright\.[\w-]+\.config\.ts\s+--grep '([\w :|-]+)'/u);
    if(titleFilters&&commands?.length===1&&include&&name==='mobile-parity')
      titleFilters.set(name,include[1].split('|'));
  }
  assert(Object.keys(jobs).length >= 10,'Browser workflow catalog is incomplete');
  return jobs;
}

// An inline table of [route, selector] pairs already supplies concrete
// locators. Keep an unresolved hash as a possible match on every surface.
function hasRouteSelectors(template) {
  const route=template.templateSpans[0].expression;
  if(!ts.isIdentifier(route))return false;
  const loop=ts.findAncestor(template,ts.isForOfStatement);
  if(!loop||!ts.isArrayLiteralExpression(loop.expression)||!ts.isVariableDeclarationList(loop.initializer)||
    !(loop.initializer.flags&ts.NodeFlags.Const))return false;
  const pattern=loop.initializer.declarations[0].name;
  if(!ts.isArrayBindingPattern(pattern)||pattern.elements[0]?.name?.getText()!==route.text)return false;
  return loop.expression.elements.every(row=>ts.isArrayLiteralExpression(row)&&row.elements.length>=2&&
    ts.isStringLiteralLike(row.elements[0])&&ts.isStringLiteralLike(row.elements[1])&&row.elements[1].text.startsWith('.'));
}

// A text-only assertion still depends on a renamed DOM class. Changing the
// stylesheet cannot change textContent. Keep visibility, innerText, geometry
// and locators saved for later use as potential style consumers.
function readsOnlyText(node) {
  const call=node.parent;
  if(!ts.isCallExpression(call)||!ts.isPropertyAccessExpression(call.expression)||call.expression.name.text!=='locator')return false;
  for(let p=call.parent;ts.isPropertyAccessExpression(p)||ts.isCallExpression(p);p=p.parent) {
    if(!ts.isCallExpression(p)||!ts.isPropertyAccessExpression(p.expression))continue;
    const method=p.expression.name.text;
    if(method==='textContent'||method==='allTextContents')return true;
    if(method==='toHaveText'||method==='toContainText')return p.arguments.length===1;
    if(!/^getBy|^locator$/u.test(method))return false;
  }
  return false;
}

export function createDependencyGraph(root, files) {
  const known = new Set(files), cache = new Map(), referenceCache = new Map(), directoryCache = new Map(), browserCache = new Map(), browserRoutes = new Set();
  const selectors=new Map(),textSelectors=new Map(),renderedClasses=new Map(),dynamicRoutes=new Set();
  const surfaces = uiSurfaces.map(([routes,source])=>({
    route: new RegExp(`(?:#(?:${routes})|^(?:https?:\\/\\/[^/]+)?\\/(?:${routes}))(?=[/?&]|$)`,'u'),
    sources: files.filter(file=>file.startsWith('apps/web/src/')&&source.test(file.slice('apps/web/src/'.length)))
  }));
  const names = new Map();
  for (const file of files.filter(file=>file.endsWith('.sql'))) names.set(path.basename(file),file);
  function subprocessEntry(node) {
    for(let value=node;value.parent;value=value.parent) {
      const call=value.parent;
      if(!ts.isCallExpression(call))continue;
      const method=ts.isIdentifier(call.expression)?call.expression.text
        :ts.isPropertyAccessExpression(call.expression)?call.expression.name.text:null;
      const argument=call.arguments.indexOf(value);
      if(method==='fork'&&argument===0
        ||['spawn','spawnSync','execFile','execFileSync'].includes(method)&&argument>=0&&argument<=1)return true;
    }
    return false;
  }
  function resolveReferences(file, value) {
    if (names.has(value)) return [names.get(value)];
    if (value === '@tldr/astro-knowledge') return ['packages/astro-knowledge/src/index.ts'];
    if (!value.startsWith('.') && !value.startsWith('/src/') && !/^(?:api|apps|src|tests|scripts|packages|config)\//u.test(value)) return [];
    const candidates = value.startsWith('/src/') ? [`apps/web${value}`,`apps/admin${value}`]
      : [value.startsWith('.') ? path.posix.normalize(path.posix.join(path.posix.dirname(file),value)) : value];
    return candidates.flatMap(candidate=>{
      const stem = candidate.replace(/\.[cm]?js$/u,'');
      const resolved=[candidate,...['.ts','.tsx','.mts','.mjs','.js','.json','/index.ts','/index.tsx','/index.js'].map(ext=>stem+ext)].find(candidate=>known.has(candidate));
      return resolved?[resolved]:[];
    });
  }
  function dependencies(file) {
    if (cache.has(file)) return cache.get(file);
    const dependencies = new Set(),references=new Set(),directories=new Set();cache.set(file,dependencies);referenceCache.set(file,references);directoryCache.set(file,directories);
    if (!/\.(?:css|[cm]?[jt]sx?)$/u.test(file) || !existsSync(path.join(root,file))) return dependencies;
    const source=readFileSync(path.join(root,file),'utf8');
    if(file.endsWith('.css')) {
      for(const [,value] of source.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+)["']/gu)) {
        for(const dependency of resolveReferences(file,value))dependencies.add(dependency);
      }
      return dependencies;
    }
    if (!/\.[cm]?[jt]sx?$/u.test(file)) return dependencies;
    const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest,true);
    const browserSource=/^tests\/(?:visual|helpers|studio-auth)\//u.test(file);
    if(browserSource) {
      selectors.set(file,new Set());
      textSelectors.set(file,new Set());
    }
    function recordMarkup(node) {
      if(!ts.isJsxAttribute(node)||node.name.getText()!=='className'||!node.initializer)return;
      if(!renderedClasses.has(file))renderedClasses.set(file,new Set());
      for(const token of node.initializer.getText().matchAll(/[a-zA-Z_][\w-]*/gu))renderedClasses.get(file).add(token[0]);
    }
    function visit(node) {
      recordMarkup(node);
      if(browserSource) {
        if(ts.isTemplateExpression(node)&&node.head.text.endsWith('/#')&&!hasRouteSelectors(node))dynamicRoutes.add(file);
        if(ts.isStringLiteralLike(node)||ts.isTemplateLiteralToken(node)||ts.isRegularExpressionLiteral(node)) {
          const tokens=(readsOnlyText(node)?textSelectors:selectors).get(file);
          for(const match of node.text.matchAll(/(?:^|[.\s])([a-zA-Z_][\w-]*-[\w-]+)\b/gu))tokens.add(match[1]);
        }
      }
      // Browser component harnesses compile real imports in stdin.contents.
      // Parse that program, rather than treating its code as inert fixture text.
      const parent=node.parent;
      if((ts.isStringLiteralLike(node)||ts.isTemplateExpression(node))&&ts.isPropertyAssignment(parent)
        &&parent.name.getText(ast)==='contents'&&ts.isPropertyAssignment(parent.parent.parent)
        &&parent.parent.parent.name.getText(ast)==='stdin'
        &&parent.parent.properties.some(property=>ts.isPropertyAssignment(property)&&property.name.getText(ast)==='resolveDir'&&property.initializer.getText(ast)==='process.cwd()')) {
        const program=ts.isTemplateExpression(node)?node.head.text+node.templateSpans.map(span=>'__interpolated__'+span.literal.text).join(''):node.text;
        const inline=ts.createSourceFile('stdin.tsx',program,ts.ScriptTarget.Latest,true);
        const imports=node=>{
          recordMarkup(node);
          if(ts.isStringLiteralLike(node)&&(ts.isImportDeclaration(node.parent)||ts.isExportDeclaration(node.parent)
            ||ts.isCallExpression(node.parent)&&node.parent.expression.kind===ts.SyntaxKind.ImportKeyword)) {
            for(const dependency of resolveReferences('stdin.tsx',node.text))dependencies.add(dependency);
          }
          ts.forEachChild(node,imports);
        };
        imports(inline);
      }
      if(ts.isImportDeclaration(node)) {
        const clause=node.importClause;
        if(clause?.isTypeOnly||clause&&!clause.name&&clause.namedBindings&&ts.isNamedImports(clause.namedBindings)
          &&clause.namedBindings.elements.length&&clause.namedBindings.elements.every(element=>element.isTypeOnly))return;
      }
      if(ts.isExportDeclaration(node)&&(node.isTypeOnly||node.exportClause&&ts.isNamedExports(node.exportClause)
        &&node.exportClause.elements.length&&node.exportClause.elements.every(element=>element.isTypeOnly)))return;
      if (ts.isStringLiteralLike(node)) {
        const parent=node.parent;
        const call=ts.isCallExpression(parent)?parent:null;
        const method=call&&(ts.isIdentifier(call.expression)?call.expression.text:ts.isPropertyAccessExpression(call.expression)?call.expression.name.text:null);
        if(method==='readdirSync'&&call.arguments.length===1&&call.arguments[0]===node) {
          const directory=path.posix.normalize(node.text);
          if(/^(?:api|apps|src|tests|scripts|packages|config)(?:\/[\w.-]+)*$/u.test(directory)) {
            // Enumerated handlers may be read or imported dynamically. Membership
            // also depends on removed entries absent from the current file list.
            directories.add(directory);
            for(const entry of known)if(entry.startsWith(`${directory}/`))dependencies.add(entry);
          }
        }
        const module=ts.isImportDeclaration(parent)||ts.isExportDeclaration(parent)||ts.isExternalModuleReference(parent)
          ||call&&(call.expression.kind===ts.SyntaxKind.ImportKeyword||['require','ssrLoadModule'].includes(method));
        const worker=ts.isNewExpression(parent)&&ts.isIdentifier(parent.expression)&&parent.expression.text==='URL'
          &&ts.isNewExpression(parent.parent)&&ts.isIdentifier(parent.parent.expression)&&['Worker','SharedWorker'].includes(parent.parent.expression.text);
        for(const dependency of resolveReferences(file,node.text)) {
          if(module||worker||subprocessEntry(node))dependencies.add(dependency);
          // Text/fixture reads depend on these bytes, not on their imports.
          else if(/^(?:scripts|tests)\//u.test(file)||call||ts.isNewExpression(parent))references.add(dependency);
        }
      }
      ts.forEachChild(node,visit);
    }
    visit(ast);
    return dependencies;
  }
  function browserDependencies(file) {
    if(browserCache.has(file))return browserCache.get(file);
    const result=new Set();browserCache.set(file,result);
    if(!/^tests\/(?:visual|helpers)\/.*\.[cm]?[jt]sx?$/u.test(file)||!existsSync(path.join(root,file)))return result;
    const ast=ts.createSourceFile(file,readFileSync(path.join(root,file),'utf8'),ts.ScriptTarget.Latest,true);
    const addRoutes=value=>{
      // Studio and the public app share hash names. Ignore only this URL:
      // a later reader visit in the same journey still counts.
      if(/^(?:https?:\/\/[^/]+)?\/admin(?:[/?#.]|$)/u.test(value)) {
        browserRoutes.add(file);
        return;
      }
      for(const surface of surfaces)if(surface.route.test(value)||value.endsWith('/#')) {
        browserRoutes.add(file);
        for(const source of surface.sources)result.add(source);
      }
    };
    function visit(node) {
      if(ts.isStringLiteralLike(node))addRoutes(node.text);
      if(ts.isTemplateExpression(node)) {
        addRoutes(node.head.text);
        for(const span of node.templateSpans)addRoutes(span.literal.text);
      }
      ts.forEachChild(node,visit);
    }
    visit(ast);
    return result;
  }
  function reaches(roots, changed, browser=false, ui=false, presentation=false, layout) {
    const routeKnown=browser&&roots.some(file=>{browserDependencies(file);return browserRoutes.has(file);});
    const scopedCss=layout&&[...changed].some(file=>file.endsWith('.css'));
    const seen = new Set(), pending=[...roots];
    while(pending.length) {
      const file=pending.pop();
      // A harness can bundle an entire stylesheet for a single widget. Match
      // verified rules to selectors and rendered markup. Explicit source reads
      // below still depend on the whole file.
      if(scopedCss&&file.endsWith('.css'))continue;
      if(changed.has(file))return true;
      if(seen.has(file))continue;seen.add(file);
      if(presentation==='text'&&contentRegistries.includes(file))continue;
      // Route evidence supplies the rendered children. Importing an App helper
      // does not mean a Sky journey renders every Friends and Calendar view.
      if((presentation||ui&&routeKnown)&&file==='apps/web/src/App.tsx')continue;
      pending.push(...dependencies(file));
      if(layout&&(dynamicRoutes.has(file)||
        [...layout.classes].some(name=>selectors.get(file)?.has(name)||scopedCss&&renderedClasses.get(file)?.has(name))||
        [...layout.changedClasses].some(name=>textSelectors.get(file)?.has(name))))return true;
      if([...directoryCache.get(file)??[]].some(directory=>[...changed].some(entry=>entry.startsWith(`${directory}/`))))return true;
      if([...referenceCache.get(file)??[]].some(reference=>changed.has(reference)))return true;
      if(browser)pending.push(...browserDependencies(file));
    }
    return false;
  }
  return {reaches,
    // Importing an unrelated App export (e.g. a Friends renderer) does not
    // display these cards. The card journeys are pinned independently.
    reachesCard:(roots,changed)=>reaches(roots,changed,false,false,true),
    reachesStyle:(roots,changed,layout)=>reaches(roots,changed,false,false,true,layout),
    reachesText:(roots,changed)=>reaches(roots,changed,false,false,'text'),
    reachesBrowser:(roots,changed,ui=false)=>reaches(roots,changed,true,ui),
    appImports:file=>dependencies('apps/web/src/App.tsx').has(file)};
}

export function commandSources(command,scripts,seen=new Set()) {
  const result=new Set(command.match(/(?:api|apps|src|tests|scripts|packages)\/[\w./-]+\.[cm]?[jt]sx?/gu)??[]);
  for(const [,name] of command.matchAll(/npm run ([\w:-]+)/gu)) {
    if(seen.has(name))continue;seen.add(name);
    for(const file of commandSources(scripts[name]??'',scripts,seen))result.add(file);
  }
  return [...result];
}

export function createAffectedPlan({root=process.cwd(),files,head,base,previousPackage,nightly=false},readBase,graphFor=createDependencyGraph) {
  assert(Array.isArray(files),'Changed files must be resolved before test selection');
  files=[...new Set(files)].sort();
  const pkg=JSON.parse(readFileSync(path.join(root,'package.json'),'utf8'));
  const commands=apiTestCommands(pkg);
  apiCommandShards(commands.join(' && '));
  const tracked=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
  const universe=[...new Set([...tracked,...files])];
  const specs=tracked.filter(file=>/^tests\/(?:visual|studio-auth)\/[^/]+\.spec\.ts$/u.test(file)&&existsSync(path.join(root,file)));
  const titleFilters=new Map();
  const jobs=browserJobCatalog(root,pkg.scripts,specs,titleFilters);
  const runnableSpecs=new Set(Object.values(jobs).flat());
  const graph=graphFor(root,universe);
  const cases=createCasePlanner(root,file=>(readBase??baseSource)(root,base,file));
  const selected=cases.whole,api=new Set(),reasons=[];
  assert.equal(typeof nightly,'boolean');
  let all=nightly,build=nightly,sharedCalendar=false,hourDetailOnly=false;
  if(nightly)reasons.push('scheduled full regression on main');
  for(const file of files) {
    if(file==='.github/workflows/visual-smoke.yml') {
      runnableSpecs.forEach(spec=>selected.add(spec));
      build=true;
      reasons.push('browser workflow topology');
      continue;
    }
    if(nonRuntime.test(file)||infrastructure.test(file))continue;
    // A collective transit JSON file always reaches the full-catalog fallback.
    // Keep each reason without walking the same dependency graph per passage.
    if(/^packages\/astro-knowledge\/data\/transits\/[^/]+\.json$/u.test(file)) {
      all=true;
      reasons.push(`shared or unclassified dependency: ${file}`);
      continue;
    }
    if(budget.test(file)){
      build=true;
      for(const command of commands)if(graph.reaches(commandSources(command,pkg.scripts),new Set([file])))api.add(command);
      continue;
    }
    if(/^tests\/(?:visual|studio-auth)\//u.test(file)) {
      const snapshot=file.match(/^(tests\/(?:visual|studio-auth)\/[\w.-]+\.spec\.ts)-snapshots\//u)?.[1];
      if(snapshot&&runnableSpecs.has(snapshot))selected.add(snapshot);
      else if(runnableSpecs.has(file))cases.edited(file);
      continue;
    }
    if(file==='package.json') {
      assert(previousPackage,'Package changes require the base package manifest');
      const withoutScripts=value=>Object.fromEntries(Object.entries(value).filter(([key])=>key!=='scripts'));
      if(JSON.stringify(withoutScripts(pkg))!==JSON.stringify(withoutScripts(previousPackage))){all=true;reasons.push('package metadata or dependencies');continue;}
      const changedNames=new Set([...new Set([...Object.keys(pkg.scripts),...Object.keys(previousPackage.scripts??{})])].filter(name=>pkg.scripts[name]!==previousPackage.scripts?.[name]));
      if([...changedNames].some(name=>!/^(?:test|qa|privacy)(?::|$)/u.test(name))){all=true;reasons.push('build or runtime script');continue;}
      const prior=new Set(apiTestCommands(previousPackage));
      for(const command of commands)if(!prior.has(command)||[...changedNames].some(name=>name!=='test:content-studio-api'&&command.includes(`npm run ${name}`)))api.add(command);
      continue;
    }
    const changed=new Set([file]);
    const dignity=(dignityFiles.has(file)||file===cmsKeysFile)&&existsSync(path.join(root,file))&&
      (file!==cmsKeysFile||onlySkyDignityKeys((readBase??baseSource)(root,base,file),readFileSync(path.join(root,file),'utf8')));
    const labelsOnly=dignity&&file===topicSource&&lstatSync(path.join(root,file)).isFile()&&
      onlySkyTopicLabels((readBase??baseSource)(root,base,file),readFileSync(path.join(root,file),'utf8'));
    const styling=/^apps\/(?:admin|web)\/.*\.css$/u.test(file);
    const surface=webUi.test(file)&&uiSurfaces.find(([,source])=>source.test(file.slice('apps/web/src/'.length)));
    const owner=/^apps\/admin\/src\/.*\.(?:[jt]sx|css)$/u.test(file)?'studio':surface?.[0];
    // A verified static button caption belongs to its control. Other display
    // text still goes through the editorial checks, including mixed changes.
    const layout=!dignity&&owner&&uiPresentation(root,base,file,owner,readBase);
    if(layout) {
      if(!layout.specs.every(spec=>runnableSpecs.has(spec))) {
        all=true;reasons.push('missing UI presentation contract: '+file);continue;
      }
      if(!styling)for(const command of commands)if(graph.reachesCard(commandSources(command,pkg.scripts),changed))api.add(command);
      // Resolve each control independently. An unmatched control must not
      // disappear just because another edit matched a case in the same file.
      for(const control of layout.controls)for(const spec of runnableSpecs) {
        if(control.specs.has(spec)||graph.reachesStyle([spec],changed,control))cases.ui(spec,control);
      }
      reasons.push('verified UI presentation: '+file);
      continue;
    }
    const textOnly=!labelsOnly&&presentationOnly(root,base,file,readBase);
    if(dignity||textOnly) {
      if(textOnly&&sharedCalendarFiles.has(file))sharedCalendar=true;
      const registered=textOnly&&graph.reachesCard(contentRegistries,changed);
      const required=registered?registryContracts:dignity?['scripts/test-content-studio-crud-contract.mjs']:[];
      const contracts=[commands.find(command=>command==='npm run test:reader-copy-boundary'),
        ...required.map(test=>commands.find(command=>commandSources(command,pkg.scripts).includes(test)))];
      const journeys=labelsOnly?topicJourneys:textOnly?presentationJourneys(file):dignityJourneys;
      if(contracts.some(command=>!command)||!journeys.every(spec=>runnableSpecs.has(spec))) {
        all=true;reasons.push((dignity?'missing Sky dignity contract: ':'missing presentation contract: ')+file);continue;
      }
      for(const contract of contracts)api.add(contract);
      const reaches=registered?graph.reachesText:graph.reachesCard;
      for(const command of commands)if(reaches(commandSources(command,pkg.scripts),changed))api.add(command);
      for(const spec of journeys)selected.add(spec);
      for(const spec of runnableSpecs)if(reaches([spec],changed))selected.add(spec);
      build=true;
      reasons.push((labelsOnly?'Sky topic labels: ':textOnly?'Display text only: ':'Sky dignity reader: ')+file);
      continue;
    }
    const features=calendarPresentation(root,base,file,readBase);
    if(features) {
      // A local copy or CSS token cannot execute a different route. Keep actual
      // imports and complete feature journeys, including desktop/mobile and reload.
      const specs=features.flatMap(key=>presentationSpecs[key]).map(name=>'tests/visual/'+name+'.spec.ts');
      const contracts=file.endsWith('.css')?[]:features.flatMap(key=>presentationChecks[key]);
      const required=contracts.map(name=>commands.find(command=>commandSources(command,pkg.scripts).includes('scripts/'+name+'.mts')));
      if(!specs.every(spec=>runnableSpecs.has(spec))||required.some(command=>!command)) {
        all=true;reasons.push('missing Calendar contract: '+file);continue;
      }
      for(const command of required)api.add(command);
      for(const command of commands)if(graph.reachesCard(commandSources(command,pkg.scripts),changed))api.add(command);
      for(const spec of specs)selected.add(spec);
      for(const spec of runnableSpecs)if(graph.reachesCard([spec],changed))selected.add(spec);
      build=true;
      reasons.push('verified Calendar '+(file.endsWith('.css')?'style values':'prose')+': '+file);
      continue;
    }
    if(['api/_lib/calendar-hour-timing.ts','api/_lib/calendar-planetary-planning.ts',
        'src/shared/features/calendar/calendarPlanetaryHours.ts','apps/web/src/services/ephemeris.ts'].includes(file)) {
      all=true;reasons.push('astrology calculations or timing: '+file);continue;
    }
    if(file===phaseSource||file===hourSource) {
      all=true;reasons.push('unverified Calendar reading structure: '+file);continue;
    }
    let apiKnown=false;
    if(!styling)for(const command of commands)if(graph.reaches(commandSources(command,pkg.scripts),changed)){api.add(command);apiKnown=true;}
    let browserKnown=false;
    for(const spec of runnableSpecs)if(graph.reachesBrowser([spec],changed,webUi.test(file))){selected.add(spec);browserKnown=true;}
    const known=apiKnown||browserKnown;
    if(sharedCalendarFiles.has(file)&&existsSync(path.join(root,file))&&apiKnown&&browserKnown) {
      const contracts=new Set(calendarApiContracts);
      const consumers=commands.filter(command=>{
        const sources=commandSources(command,pkg.scripts).filter(source=>calendarApiContracts.includes(source));
        for(const source of sources)contracts.delete(source);
        return sources.length>0;
      });
      if(!contracts.size&&calendarBrowserContracts.every(spec=>runnableSpecs.has(spec))) {
        consumers.forEach(command=>api.add(command));
        calendarBrowserContracts.forEach(spec=>selected.add(spec));
        for(const spec of runnableSpecs)if(calendarBrowserFamily.test(spec))selected.add(spec);
        sharedCalendar=true;
        build=true;
        reasons.push(`shared Calendar consumers: ${file}`);
        continue;
      }
    }
    if(/^playwright\..*\.config\.ts$/u.test(file)) {
      if(file==='playwright.config.ts')for(const spec of runnableSpecs)selected.add(spec);
      else for(const spec of configuredBrowserSpecs(readFileSync(path.join(root,file),'utf8'),specs))selected.add(spec);
      continue;
    }
    if(file.startsWith('apps/admin/')) {
      build=true;
      const narrow=/(?:Natal|natal|EmptyHouse|emptyHouse|houseTransit)/u.test(file);
      for(const spec of runnableSpecs)if(narrow?/natal|empty-house|house-transit|house-natal|content-dashboard-admin/u.test(spec):['studio-admin-flows','studio-preview-suites','sky-placement-studio'].some(job=>jobs[job]?.includes(spec)))selected.add(spec);
      continue;
    }
    if(webUi.test(file)) {
      const shared=!surface&&(styling||graph.appImports(file));
      if(shared||!browserKnown) {
        runnableSpecs.forEach(spec=>selected.add(spec));
        build=true;reasons.push(`shared or unmapped UI: ${file}`);
      }
      continue;
    }
    if(/^src\/shared\/natal/u.test(file)) {for(const spec of runnableSpecs)if(/natal|content-dashboard-admin/u.test(spec))selected.add(spec);continue;}
    if(file.startsWith('api/')) {if(!known){all=true;reasons.push(`unmapped API source: ${file}`);}continue;}
    if(/^src\/astro-writing\/|^scripts\/assert-/u.test(file)) {
      if(!known){all=true;reasons.push(`unmapped writing or assertion source: ${file}`);}
      continue;
    }
    if(/^scripts\/test-/u.test(file))continue;
    if(/^scripts\/check-/u.test(file)&&known)continue;
    // Registered Node writing tests select their actual command consumers.
    // An unknown test still reaches the conservative fallback below.
    if(/^tests\/astro-writing\/.*\.test\.[cm]?[jt]s$/u.test(file)&&known)continue;
    if(file.startsWith('tests/helpers/')){if(!known){all=true;reasons.push(`unmapped test dependency: ${file}`);}continue;}
    if(file.startsWith('apps/web/supabase/migrations/')) {if(!known){all=true;reasons.push(`unmapped migration: ${file}`);}continue;}
    all=true;reasons.push(`shared or unclassified dependency: ${file}`);
  }
  // Narrow only after collecting every consumer of the source AND helper.
  // A new API or browser dependency must keep its ordinary coverage.
  if(!all && files[0]===hourSource &&
      (files.length===1 || (files.length===2 && files[1]===hourEditionFile &&
        hourEditionOnly(root,base,hourEditionFile,readBase))) &&
      unchangedOutsideHourDetail((readBase??baseSource)(root,base,hourSource),readFileSync(path.join(root,hourSource),'utf8'))) {
    // The event archive excludes daily guidance. Feed exports do not
    // include ritual/schedule paragraphs. The baseline sees only preview.
    const otherSpecs = ['calendar-2027-approved-copy','calendar-subscriptions','visual-regression-baseline']
      .map(name=>'tests/visual/'+name+'.spec.ts');
    if (hourDetailSpecs.every(spec=>selected.has(spec)) &&
        [...selected].every(spec=>hourDetailSpecs.includes(spec)||otherSpecs.includes(spec)) &&
        api.size===2 && api.has(hourDetailCommand) && api.has('node --import tsx scripts/test-calendar-subscriptions.mts')) {
      otherSpecs.forEach(spec=>selected.delete(spec));
      api.delete('node --import tsx scripts/test-calendar-subscriptions.mts');
      hourDetailOnly=true;
    }
  }
  if(all){commands.forEach(command=>api.add(command));runnableSpecs.forEach(spec=>selected.add(spec));build=true;}
  const apiCommands=commands.filter(command=>api.has(command));
  const postgres=all||sharedCalendar||files.some(file=>!/^tests\/(?:visual|studio-auth)\//u.test(file)&&/content.*publication|generated-content\.ts$|content_studio|private_revisions.*\.sql$|test-content-studio-publication-concurrency/u.test(file));
  const weeklyPostgres=all||files.some(file=>/weekly.*checkpoint|test-weekly-checkpoint-postgres/u.test(file));
  const variables=all||sharedCalendar||files.some(file=>/studio[-/]variable|studioVariable/u.test(file));
  const shards=apiCommands.length?apiCommandShards(apiCommands.join(' && ')): [[],[],[]];
  const apiShards=shards.flatMap((commands,index)=>commands.length||index===0&&(postgres||weeklyPostgres||variables)?[index+1]:[]);
  const caseScope=cases.finish();
  const browserSpecs=[...selected].sort();
  const needed=(job,file)=>{
    if(!selected.has(file))return false;
    const filter=titleFilters.get(job),variants=caseScope.browserVariants?.[file];
    if(!filter||!variants||!Object.keys(jobs).some(other=>!titleFilters.has(other)&&jobs[other].includes(file)))return true;
    return caseScope.browserCases[file].some(line=>!variants[line]||
      variants[line].some(title=>filter.some(part=>title.includes(part))));
  };
  const browserJobs=hourDetailOnly?['build-preflight']:Object.entries(jobs).filter(([job,specs])=>job==='visual-smoke'&&build||specs.some(spec=>needed(job,spec))).map(([job])=>job);
  const plan={schema:'affected-tests/v1',base,head,files,apiCommands,apiShards,postgres,weeklyPostgres,variables,browserSpecs,...caseScope,browserJobs,reasons,hourDetailOnly};
  return validateTestPlan(plan,{head,commands});
}

// Match balanceTestFiles: only explicitly independent files can use more
// workers than there are files. The runner still verifies exact case coverage.
export function fileShards(selected,jobSpecs,independent,maximum) {
  const files=jobSpecs.filter(file=>selected.includes(file));
  const count=files.includes(independent)?maximum:Math.min(maximum,files.length);
  return Array.from({length:count},(_,i)=>i+1);
}

export function revisionRange(env=process.env) {
  const head=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  assert(!env.HEAD_SHA||env.HEAD_SHA===head,'Selection requires the checked-out revision');
  if(env.EVENT_NAME==='schedule'){
    assert(env.GITHUB_REF==='refs/heads/main','Scheduled regression requires checked-out main');
    return {base:head,head,files:[],nightly:true};
  }
  let base=env.PR_BASE_SHA||env.PUSH_BASE_SHA||env.AFFECTED_BASE_SHA;
  if(!base||/^0+$/u.test(base))base=execFileSync('git',['rev-parse',env.EVENT_NAME==='workflow_dispatch'?'HEAD^':'origin/main'],{encoding:'utf8'}).trim();
  assert(/^[a-f0-9]{40}$/iu.test(base)&&/^[a-f0-9]{40}$/iu.test(head),'Invalid revision range');
  if(env.PR_BASE_SHA)base=execFileSync('git',['merge-base',base,head],{encoding:'utf8'}).trim();
  const files=execFileSync('git',['diff','--no-renames','--name-only','-z',base,head],{encoding:'utf8'}).split('\0').filter(Boolean);
  const previousPackage=files.includes('package.json')?JSON.parse(execFileSync('git',['show',`${base}:package.json`],{encoding:'utf8'})):undefined;
  return {base,head,files,previousPackage};
}

// Planning only. Never supply a dirty checkout as CI evidence or reuse it for admission.
export function workingRange() {
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trimEnd();
  const head=git('rev-parse','HEAD'),base=git('merge-base','origin/main',head);
  const paths=(...args)=>git(...args).split('\0').filter(Boolean);
  const files=[...new Set([...paths('diff','--no-renames','--name-only','-z',base,'--'),
    ...paths('ls-files','--others','--exclude-standard','-z')])];
  const previousPackage=files.includes('package.json')?JSON.parse(git('show',base+':package.json')):undefined;
  return {files,head,base,previousPackage};
}

export function currentBrowserJobs() {
  const catalogSpecs=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(file=>/^tests\/(?:visual|studio-auth)\/[^/]+\.spec\.ts$/u.test(file)&&existsSync(file));
  return browserJobCatalog(process.cwd(),JSON.parse(readFileSync('package.json','utf8')).scripts,catalogSpecs);
}

if(import.meta.url===pathToFileURL(process.argv[1]??'').href) {
  if(process.argv[2]==='--worktree'){
    assert(process.argv.length===3&&!process.env.GITHUB_OUTPUT,'A working copy can only be used for local planning');
    const preview=createAffectedPlan(workingRange());
    console.log(JSON.stringify({mode:'local estimate only',base:preview.base,head:preview.head,files:preview.files,
      reasons:preview.reasons,apiCount:preview.apiCommands.length,browserCount:preview.browserSpecs.length,browserCases:preview.browserCases,
      browserVariants:preview.browserVariants,browserJobs:preview.browserJobs,postgres:preview.postgres,weeklyPostgres:preview.weeklyPostgres,variables:preview.variables},null,2));
    process.exit(0);
  }
  assert(process.argv.length===2||process.argv.length===3&&process.argv[2]==='--json'||process.argv.length===4&&process.argv[2]==='--preflight-report','Usage: node scripts/ci-affected-tests.mjs [--worktree | --json | --preflight-report receipts.json]');
  const plan=createAffectedPlan(revisionRange());
  if(process.argv[2]==='--preflight-report') {
    const report=preflightInventory(plan,JSON.parse(readFileSync(process.argv[3],'utf8')).receipts);
    console.log(JSON.stringify(report));
    process.exitCode=report.status==='PASS'?0:1;
  } else {
  const outputs={test_plan:JSON.stringify(plan),hour_detail_only:String(plan.hourDetailOnly),api_needed:String(plan.apiShards.length>0),api_shards:JSON.stringify(plan.apiShards)};
  const jobs=currentBrowserJobs();
  const matrices=specs=>({
    studio_admin_shards:JSON.stringify(fileShards(specs,jobs['studio-admin-flows'],'tests/visual/content-dashboard-admin-user-flows.spec.ts',8)),
    reader_surface_shards:JSON.stringify(fileShards(specs,jobs['reader-surface-suites'],'tests/visual/calendar-event-sky-navigation.spec.ts',3))
  });
  Object.assign(outputs,matrices(plan.browserSpecs));
  if(process.argv.length===2 && process.env.CI_BROWSER_EVIDENCE==='true' && process.env.GITHUB_OUTPUT){
    const {marker,receipt}=planBrowserEvidence(plan,browserContext(),jobs,createAffectedPlan);
    if(marker)outputs.browser_evidence=marker;
    if(receipt){
      outputs.test_plan=JSON.stringify({...plan,browserReuse:receipt});
      Object.assign(outputs,matrices(plan.browserSpecs.filter(spec=>!receipt.specs.includes(spec))));
      console.log(JSON.stringify({verifiedBrowserRun:receipt.run,reusedBrowserFiles:receipt.specs}));
    }
  }
  for(const job of Object.keys(jobs))outputs[job.replaceAll('-','_')]=String(plan.browserJobs.includes(job));
  const lines=Object.entries(outputs).map(([key,value])=>`${key}=${value}`).join('\n')+'\n';
  if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,lines);
  console.log(JSON.stringify(process.argv[2]==='--json'?plan:{head:plan.head,changedFiles:plan.files.length,apiCommands:plan.apiCommands.length,apiShards:plan.apiShards,browserSpecs:plan.browserSpecs.length,browserJobs:plan.browserJobs,reasons:plan.reasons}));
  }
}
