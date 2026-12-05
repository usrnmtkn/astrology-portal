import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import postcss from 'postcss';
import { studioMarkupClasses, studioStylesheetClasses } from './studio-markup-classes.mjs';

// Audit the shipped Studio system, not disconnected historical stylesheets.
const stylesheet = 'apps/admin/src/studio-system.css';
const themeStylesheet = 'apps/admin/src/admin-theme.css';
const webThemeStylesheet = 'apps/web/src/styles/theme.css';
const tree = postcss.parse(await readFile(stylesheet, 'utf8'), { from: stylesheet });
const themeTree = postcss.parse(await readFile(themeStylesheet, 'utf8'), { from: themeStylesheet });
const webTheme = await readFile(webThemeStylesheet, 'utf8');
const findings = [];
const rules = new Map();
const conditions = new Set();
const imports = [];
const accessibilityRules = new Map([
  ['#root .admin-dashboard [hidden]', new Set(['display'])],
  ['#root .admin-dashboard *', new Set(['transition', 'scroll-behavior'])],
]);
tree.walkAtRules(rule => {
  if (rule.name === 'import') imports.push(rule.params);
  if (rule.name === 'media') {
    const condition = rule.params.replace(/\s+/g, '');
    if (conditions.has(condition)) findings.push(`Repeated responsive section: ${rule.params}`);
    conditions.add(condition);
  }
});
assert.deepEqual(imports, ['"./admin-theme.css"'], 'Studio imports only the canonical admin theme');
const themeImports = [];
themeTree.walkAtRules(rule => {
  if (rule.name === 'import') themeImports.push(rule.params);
});
assert.deepEqual(themeImports, ['"../../web/src/styles/theme.css"'], 'The admin theme layers Studio roles over the shared application primitives');
assert.doesNotMatch(webTheme, /:root\s+\.admin-dashboard\s*\{/, 'Reader theme must not own Studio-scoped tokens');
assert.doesNotMatch(webTheme, /--workspace-/, 'Reader theme must not own Studio workspace tokens');
assert.doesNotMatch(webTheme, /--studio-(?:variable|button|field|chip|nav|selection|sheet|rail|menu|memory|overlay|dialog|textarea|body|code|table|docked|disabled|motion|layer|scrim|warning|error|surface)/, 'Reader theme must not define Studio-specific tokens');
tree.walkRules(rule => {
  const context = [];
  for (let parent = rule.parent; parent.type !== 'root'; parent = parent.parent) context.unshift(`${parent.name} ${parent.params}`);
  for (const selector of postcss.list.comma(rule.selector)) {
    const key = `${context.join('|')}|${selector}`;
    if (rules.has(key)) findings.push(`Repeated selector: ${selector} (${context.join(', ') || 'base'})`);
    rules.set(key, rule.source.start.line);
  }
  const properties = new Set();
  rule.walkDecls(declaration => {
    if (properties.has(declaration.prop)) findings.push(`Repeated property: ${rule.selector} / ${declaration.prop}`);
    properties.add(declaration.prop);
    if (declaration.prop.startsWith('--')) findings.push(`Component-local token: ${declaration.prop}`);
    if (declaration.important && !(accessibilityRules.get(rule.selector)?.has(declaration.prop)
      && (declaration.prop === 'display' || context.includes('media (prefers-reduced-motion: reduce)')))) {
      findings.push(`Styling !important: ${rule.selector} / ${declaration.prop}`);
    }
  });
});
// Detect a component placed into two competing shared layout groups, even
// when the groups spell their selector lists differently.
const layouts = new Map();
const layoutProperties = new Set(['display', 'grid-template-columns', 'gap', 'align-items', 'align-content', 'flex-wrap', 'padding', 'border-radius']);
for (const rule of tree.nodes) {
  if (rule.type !== 'rule') continue;
  const group = rule.selector.match(/^#root \.admin-dashboard :(?:where|is)\(([^()]+)\)$/);
  const selectors = group ? postcss.list.comma(group[1]).map(selector => `#root .admin-dashboard ${selector}`) : postcss.list.comma(rule.selector);
  for (const selector of selectors) {
    if (!/^#root \.admin-dashboard \.[a-z-]+$/.test(selector)) continue;
    for (const declaration of rule.nodes) {
      if (!layoutProperties.has(declaration.prop)) continue;
      const key = `${selector}|${declaration.prop}`;
      if (layouts.has(key)) findings.push(`Competing component layout: ${selector} / ${declaration.prop}`);
      layouts.set(key, declaration.value);
    }
  }
}

async function sources(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sources(file));
    else if (/\.[jt]sx?$/.test(entry.name)) files.push(file);
  }
  return files;
}
const shippedClasses = studioStylesheetClasses([tree, themeTree, postcss.parse(webTheme)]);
const uncoveredClasses = new Map();
for (const file of await sources('apps/admin/src')) {
  const source = await readFile(file, 'utf8');
  for (const name of studioMarkupClasses(file, source)) {
    if (!shippedClasses.has(name) && !uncoveredClasses.has(name)) uncoveredClasses.set(name, file);
  }
  for (const match of source.matchAll(/(?:import\s*(?:\(\s*)?|from\s*)["']([^"']+\.css)["']/g)) {
    if (match[1] !== './studio-system.css') findings.push(`Noncanonical Studio stylesheet: ${file} → ${match[1]}`);
  }
  if (/\bstyle\s*=/.test(source)) findings.push(`Inline style bypass: ${file}`);
}
// Freeze existing layout hooks and legacy gaps. New uncovered classes fail CI,
// and resolved entries are removed as their styles or markup change.
const baseline = new Set(JSON.parse(await readFile(new URL('./studio-unstyled-class-baseline.json', import.meta.url), 'utf8')));
for (const [name, file] of uncoveredClasses) {
  if (!baseline.has(name)) findings.push(`Studio class without a shipped selector: .${name} in ${file}`);
}
for (const name of baseline) {
  if (!uncoveredClasses.has(name)) findings.push(`Remove resolved Studio class from the baseline: .${name}`);
}
for (const file of ['apps/admin/src/main.tsx', 'apps/web/src/main.tsx']) {
  const source = await readFile(file, 'utf8');
  assert.match(source, /studio-system\.css/, `${file} loads the canonical system`);
  assert.doesNotMatch(source, /["'][^"']*\/admin[^/"']*\.css["']/, `${file} must not load legacy admin styles`);
}
assert.deepEqual(findings, [], findings.join('\n'));
console.log(`Studio CSS architecture passed: ${rules.size} selectors; ${baseline.size} existing uncovered classes; no newly uncovered markup, duplicate rules/properties, legacy imports, inline styles, local tokens, or styling !important. Accessibility exceptions: hidden and reduced motion.`);
