import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolveConfig } from 'vite';
import { parseAst } from 'rollup/parseAst';
import { rollup } from 'rollup';
import { internApplicationStringsPlugin, internJsonStringLiterals, internPublicJsonStringsPlugin } from './public-json-string-interning-plugin.mjs';

// Use the installed Vite JSON transform; no server, fixture serializer or copy rewrite.
const config = await resolveConfig({ configFile: false, envFile: false, json: { stringify: false }, plugins: [internPublicJsonStringsPlugin()] }, 'build');
const jsonPlugin = config.plugins.find(plugin => plugin.name === 'vite:json');
assert(config.plugins.indexOf(jsonPlugin) < config.plugins.findIndex(plugin => plugin.name === 'tldr-intern-public-json-strings'));
const transformJson = code => jsonPlugin.transform.handler.call({ error: message => { throw Error(message); }, warn: message => { throw Error(message); } }, code, '/fixture.json').code;
const evaluate = code => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
function compare(a, b, pairs = new WeakMap(), reverse = new WeakMap()) {
  if (!a || typeof a !== 'object') {
    assert(Object.is(a, b));
    return;
  }
  assert(b && typeof b === 'object');
  if (pairs.has(a)) { assert.equal(b, pairs.get(a)); return; }
  assert(!reverse.has(b), 'Distinct original objects must remain distinct');
  pairs.set(a, b); reverse.set(b, a);
  const originalPrototype = Object.getPrototypeOf(a);
  const changedPrototype = Object.getPrototypeOf(b);
  if ([null, Object.prototype, Array.prototype].includes(originalPrototype)) assert.equal(changedPrototype, originalPrototype);
  else compare(originalPrototype, changedPrototype, pairs, reverse);
  assert.deepStrictEqual(Reflect.ownKeys(b), Reflect.ownKeys(a));
  for (const key of Reflect.ownKeys(a)) {
    const left = Object.getOwnPropertyDescriptor(a, key);
    const right = Object.getOwnPropertyDescriptor(b, key);
    for (const flag of ['enumerable', 'configurable', 'writable', 'get', 'set']) assert.equal(right[flag], left[flag]);
    compare(left.value, right.value, pairs, reverse);
  }
}

const long = 'Synthetic repeated string with Unicode 🌙 é and separators \u2028\u2029. '.repeat(3);
const filterPlugin = internPublicJsonStringsPlugin();
const filterCode = transformJson(JSON.stringify({ first: long, second: long }));
for (const file of ['bundled-lunation-book-cards-v3.json', 'bundled-sky-core-rows-v3.json', 'initial-sky-core-transport-v1.json', 'deferred-reader-support-transport-v1.json', 'bundled-sky-placement-rows-v3.json', 'bundled-deferred-core-rows-v3.json', 'bundled-transit-core-authored-cards-v3.json', 'bundled-relationship-hook-rows-v3.json', 'bundled-relationship-authored-cards-v3.json']) {
  const id = `/repo/apps/web/src/content/fallbackArchitectureV3/${file}`;
  assert(filterPlugin.transform.call({ parse: parseAst }, filterCode, id));
  for (const suffix of ['?raw', '?url', '?import']) assert.equal(filterPlugin.transform.call({ parse: parseAst }, filterCode, id + suffix), undefined);
}
assert.equal(filterPlugin.transform.call({ parse: parseAst }, filterCode, '/repo/unrelated.json'), undefined);
assert.equal(filterPlugin.transform.call({ parse: parseAst }, filterCode, '/repo/apps/web/src/content/fallbackArchitectureV3/bundled-initial-reader-rows-v3.json'), undefined);
const skyRuntime = new URL('../packages/astro-knowledge/dist/sky-runtime-web.json', import.meta.url);
const skySource = await readFile(skyRuntime, 'utf8');
const skyOriginal = transformJson(skySource);
const skyResult = filterPlugin.transform.call({ parse: parseAst }, skyOriginal, skyRuntime.pathname);
assert(skyResult && skyResult.code.length < skyOriginal.length);
compare(await evaluate(skyOriginal), await evaluate(skyResult.code));
assert.equal(await readFile(skyRuntime, 'utf8'), skySource);
for (const suffix of ['?raw', '?url', '?import']) {
  assert.equal(filterPlugin.transform.call({ parse: parseAst }, skyOriginal, skyRuntime.pathname + suffix), undefined);
}
const fixtures = [
  JSON.stringify({ [long]: long, second: long, surrogate: '\ud800', repeatedSurrogate: '\ud800'.repeat(100) }),
  JSON.stringify({ a: { copy: long }, b: { copy: long }, $tldrJsonString0: [long, long], '0': long }),
  `{"a":${JSON.stringify(long)},"b":${JSON.stringify(long)},"negative":-0,"__proto__":{"own":true},"nested":{"__proto__":${JSON.stringify(long)}}}`,
];
for (const raw of fixtures) {
  const original = transformJson(raw);
  const changed = internJsonStringLiterals(original, parseAst);
  assert(changed);
  const before = await evaluate(original);
  const after = await evaluate(changed.code);
  compare(before, after);
  const keys = Object.keys(before);
  for (const key of keys) {
    if (key !== 'default') assert.equal(after[key] === after.default[key], before[key] === before.default[key]);
  }
  if (after.default.a && after.default.b && typeof after.default.a === 'object') assert.notEqual(after.default.a, after.default.b);
}
assert.equal(internJsonStringLiterals('export default "short";', parseAst), null);
const source = `export const unused=${JSON.stringify(long)}; export const used=${JSON.stringify(long)};`;
const transformed = internJsonStringLiterals(source, parseAst).code;
const bundle = await rollup({ input: 'entry', plugins: [{ name: 'fixture', resolveId: id => id, load: id => id === 'entry' ? 'export { used } from "data";' : transformed }] });
const output = await bundle.generate({ format: 'es' });
assert(!output.output[0].code.includes('unused'));
assert.equal((await evaluate(output.output[0].code)).used, long);
await bundle.close();
for (const file of ['bundled-lunation-book-cards-v3.json', 'bundled-sky-core-rows-v3.json', 'initial-sky-core-transport-v1.json', 'deferred-reader-support-transport-v1.json', 'bundled-sky-placement-rows-v3.json', 'bundled-deferred-core-rows-v3.json', 'bundled-transit-core-authored-cards-v3.json', 'bundled-relationship-hook-rows-v3.json', 'bundled-relationship-authored-cards-v3.json']) {
  const path = new URL(`../apps/web/src/content/fallbackArchitectureV3/${file}`, import.meta.url);
  const raw = await readFile(path);
  const digest = createHash('sha256').update(raw).digest('hex');
  const original = transformJson(raw.toString());
  const changed = filterPlugin.transform.call({ parse: parseAst }, original, `/repo/apps/web/src/content/fallbackArchitectureV3/${file}`);
  assert(changed);
  compare(await evaluate(original), await evaluate(changed.code));
  assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'), digest);
}
console.log('PASS actual Vite exports, values, own-key order, identities, Unicode, collisions, tree shaking and governed input digests');

const applicationPlugin = internApplicationStringsPlugin();
const moduleUrl = `data:text/javascript,export const imported=${encodeURIComponent(JSON.stringify(long))}`;
const applicationCode = `import { imported } from ${JSON.stringify(moduleUrl)}; export { imported }; export const sourceA=${JSON.stringify(moduleUrl)}; export const sourceB=${JSON.stringify(moduleUrl)}; export default {first:${JSON.stringify(long)},second:${JSON.stringify(long)}};`;
const appChunk = { name: 'App', modules: { '/repo/apps/web/src/App.tsx': {} } };
const applicationResult = applicationPlugin.renderChunk.call({ parse: parseAst }, applicationCode, appChunk, { format: 'es' });
assert(applicationResult);
compare(await evaluate(applicationCode), await evaluate(applicationResult.code));
for (const chunk of [{ name: 'memory-graph-renderer', modules: appChunk.modules },
  { name: 'vendor', modules: { '/repo/node_modules/vendor/index.js': {} } },
  { name: 'mixed', modules: { ...appChunk.modules, '/repo/node_modules/ogl/index.js': {} } }]) {
  assert.equal(applicationPlugin.renderChunk.call({ parse: parseAst }, applicationCode, chunk, { format: 'es' }), null);
}
assert.equal(applicationPlugin.renderChunk.call({ parse: parseAst }, applicationCode, appChunk, { format: 'cjs' }), null);
const repeatedKey = 'synthetic/complete-source-identity/one';
const shorterCode = `export default {first:${JSON.stringify(repeatedKey)},second:${JSON.stringify(repeatedKey)}};`;
assert.equal(internJsonStringLiterals(shorterCode, parseAst), null, 'The general application threshold remains unchanged.');
const shortData = filterPlugin.transform.call({ parse: parseAst }, shorterCode, '/repo/apps/web/src/content/fallbackArchitectureV3/initial-sky-core-transport-v1.json');
assert(shortData);
compare(await evaluate(shorterCode), await evaluate(shortData.code));
assert.equal(applicationPlugin.renderChunk.call({ parse: parseAst }, shorterCode, appChunk, { format: 'es' }), null);
assert.equal(applicationPlugin.renderChunk.call({ parse: parseAst }, shorterCode,
  { name: 'other', modules: { '/repo/apps/web/src/features/Other.tsx': {} } }, { format: 'es' }), null);
const dynamicCode = `export const first=${JSON.stringify(moduleUrl)},second=${JSON.stringify(moduleUrl)}; export const load=()=>import(${JSON.stringify(moduleUrl)});`;
const dynamicResult = applicationPlugin.renderChunk.call({ parse: parseAst }, dynamicCode, appChunk, { format: 'es' });
assert(dynamicResult);
assert(dynamicResult.code.includes(`import(${JSON.stringify(moduleUrl)})`), 'Native dynamic imports remain literal for deployment asset tagging.');
const dynamicBefore = await evaluate(dynamicCode), dynamicAfter = await evaluate(dynamicResult.code);
assert.equal(dynamicAfter.first, dynamicBefore.first);
assert.equal(dynamicAfter.second, dynamicBefore.second);
assert.equal((await dynamicAfter.load()).imported, (await dynamicBefore.load()).imported);
console.log('PASS application chunk imports, complete string values, ES-module boundary and pinned renderer exclusions');
