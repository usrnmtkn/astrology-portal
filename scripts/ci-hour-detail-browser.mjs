import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {affectedTestPlan,freshBrowserSpecs} from './ci-test-plan.mjs';
import {identities} from './balanced-browser-tests.mjs';

// Both hour specs use the root Chromium profile. One Playwright process owns
// one fresh webServer build and preview. Do not inherit a warm/remote server.
const plan=affectedTestPlan();
assert(plan?.hourDetailOnly,'Expected an exact-revision hour detail plan');
assert(!process.env.PLAYWRIGHT_BASE_URL && !process.env.PLAYWRIGHT_DIST_ROOT,'Use a fresh local Web build');
const specs=freshBrowserSpecs(plan);
if(specs.length){
  const args=['node_modules/@playwright/test/cli.js','test','-c','playwright.config.ts','--workers=2','--forbid-only',...specs];
  const report=JSON.parse(execFileSync(process.execPath,[...args,'--list','--reporter=json'],{encoding:'utf8',maxBuffer:10*1024*1024}));
  assert.deepEqual(report.errors,[]);
  const cases=identities(report);
  for(const spec of specs)assert(cases.some(test=>test.includes(spec+' ›')), 'Missing browser cases for '+spec);
  execFileSync(process.execPath,args,{stdio:'inherit'});
} else {
  // Playwright normally owns this authenticated build through webServer.
  // A fully verified list still needs a fresh bundle for this revision.
  execFileSync('npm',['run','build:web'],{stdio:'inherit',env:{...process.env,VITE_ENABLE_NATAL_ASPECT_PATTERNS:'true'}});
}
execFileSync('npm',['run','qa:bundle'],{stdio:'inherit'});
