import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {affectedTestPlan} from './ci-test-plan.mjs';
import {identities} from './balanced-browser-tests.mjs';

// Both hour specs use the root Chromium profile. One Playwright process owns
// one fresh webServer build and preview. Do not inherit a warm/remote server.
const plan=affectedTestPlan();
assert(plan?.hourDetailOnly,'Expected an exact-revision hour detail plan');
assert(!process.env.PLAYWRIGHT_BASE_URL && !process.env.PLAYWRIGHT_DIST_ROOT,'Use a fresh local Web build');
const args=['node_modules/@playwright/test/cli.js','test','-c','playwright.config.ts','--workers=2','--forbid-only',...plan.browserSpecs];
const report=JSON.parse(execFileSync(process.execPath,[...args,'--list','--reporter=json'],{encoding:'utf8',maxBuffer:10*1024*1024}));
assert.deepEqual(report.errors,[]);
const cases=identities(report);
for(const spec of plan.browserSpecs)assert(cases.some(test=>test.includes(spec+' ›')), 'Missing browser cases for '+spec);
execFileSync(process.execPath,args,{stdio:'inherit'});
execFileSync('npm',['run','qa:bundle'],{stdio:'inherit'});
