/**
 * Owner-run, offline sync. Only the audited original editorial notes are portable.
 * Never read source books, manuscript passages, example banks or skill instructions.
 * Inspect the resulting diff before adopting a new snapshot.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const [mode, root] = process.argv.slice(2);
assert(['--check', '--write'].includes(mode) && root, 'Use --check or --write followed by the local skills directory.');
const read = (skill, file) => readFileSync(join(root, skill, 'references', file), 'utf8');
const { families, surfaces, sources } = JSON.parse(read('tldr-astro-writing', 'catalog.json'));
const { placements, phaseQuestions } = JSON.parse(read('satori-horoscopes', 'placements.json'));
const pairs = read('satori-horoscopes', 'pairs.md');
const map = (rows, project) => Object.fromEntries(Object.entries(rows).map(([key, value]) => [key, project(value, key)]));
const plain = text => {
  assert(typeof text === 'string' && text.length > 0 && text.length < 800 &&
    !/[\r\n<>]|https?:|\/Users\/|\.pdf\b|\.docx\b|\.epub\b|\.codex/i.test(text), 'Only concise original study notes are eligible.');
  return text;
};

// Replace local research steps with usable distinctions. Original files stay local.
const portable = {
  houses: 'Read the temporary concern through the actual transiting body and occupied house. The planet describes the activity and the house identifies the area of life.',
  pattern: 'Start with both planetary functions and the verified geometry. A general pair theme alone cannot establish an angle-specific outcome.',
  transit: 'The moving planet sets the pace. The natal endpoint describes the familiar capacity being affected. Preserve direction, timing and the scope of the exact contact.',
  shared: 'Start with chart purpose, luminaries, concentrations and close contacts. Treat the composite as a unit and preserve its construction method.',
  season1: 'Develop the season’s concerns in the supplied solar house for the selected rising sign. Keep the introduction collective.',
  season2: 'Distinguish the whole season from a shorter development within it. Follow the actual ingress window.',
  visits: 'An extended house visit develops over time. Distinguish the long concern from a particular pass or temporary change in motion.',
  placing: 'Distinguish the planet’s function, its expression in the sign, and the difference between using and overusing that capacity.',
  rulers: 'Keep the topic of the ruled house distinct from the place where its ruler acts. Connect them only through established rulership.',
  angles: 'Show how the two functions cooperate or compete in one situation. Preserve the actual angle and duration.',
  style: 'Use eligible owner writing and current scoped corrections for voice. Keep the circumstances of examples out of this reading.'
};
const study = map(sources, ({ title, use, root }, id) => ({
  reference: plain(root === 'writing' ? 'Ritual and the Moon' : id === 'style' ? 'Owner voice phrasebook' : title),
  note: plain(portable[id] ?? use)
}));
const groups = map(families, ({ sources: ids, variants }, skill) => {
  assert(/^tldr-[a-z-]+$/.test(skill) && ids.every(key => Object.hasOwn(study, key)));
  assert(variants.every(id => surfaces[id].skill === skill));
  return ids;
});
const tasks = map(surfaces, ({ title, method, skill }, id) => {
  assert(families[skill].variants.includes(id) && /^[a-z0-9-]+$/.test(id));
  return { skill, title: plain(title), method: plain(method) };
});
const houses = map(placements, entries => entries.map(entry => plain(entry.question)));
const phases = map(phaseQuestions, entries => entries.map(plain));
const interactions = {};
for (const [, a, b, question] of pairs.matchAll(/^\| (\w+) \/ (\w+) \| ([^|]+) \| \d+ \|$/gm)) {
  interactions[[a, b].sort().join('/').toLowerCase()] = plain(question);
}
assert.equal(Object.keys(groups).length, 26);
assert.equal(Object.keys(tasks).length, 88);
assert.equal(Object.keys(study).length, 48);
assert.equal(Object.keys(houses).length, 10);
assert.equal(Object.keys(phases).length, 2);
assert([...Object.values(houses), ...Object.values(phases)].every(rows => rows.length === 12));
assert.equal(Object.keys(interactions).length, 45);
// Only original role summaries from the four Satori chart study guides.
const functions = {};
for (const skill of ['personal-transits', 'natal-aspects', 'synastry', 'composite']) {
  const table = read('satori-' + skill, 'lookup.md').split('## Planet functions')[1].split('\n## ')[0];
  const rows = table.split('\n').filter(line => /^\| (?!Body )\w+ \|/.test(line));
  assert.equal(rows.length, 10);
  for (const row of rows) {
    const [, planet, capacity, motion] = row.split('|').map(item => item.trim());
    const key = planet.toLowerCase();
    if (skill === 'personal-transits') functions[key] = { capacity: plain(capacity), motion: plain(motion) };
    else assert.equal(functions[key].capacity, capacity);
  }
}
const data = { study, groups, tasks, houses, phases, interactions, functions };
const version = createHash('sha256').update(JSON.stringify(data)).digest('hex');
const destination = fileURLToPath(new URL('../src/astro-writing/satoriStudy.generated.mjs', import.meta.url));
const output = '// Original study notes. Regenerate with scripts/sync-satori-study.mjs.\n'
  + 'export const studyVersion = ' + JSON.stringify(version) + ';\n'
  + Object.entries(data).map(([key, value]) => 'export const ' + key + ' = {\n'
    + Object.entries(value).map(([id, v]) => '  ' + JSON.stringify(id) + ': ' + JSON.stringify(v)).join(',\n') + '\n};\n').join('');
if (mode === '--write') writeFileSync(destination, output);
else assert(readFileSync(destination, 'utf8') === output, 'Study snapshot differs. Review the source changes before syncing.');
console.log('Verified 88 tasks, 26 skills, 48 source notes, 120 placements, 24 Moon questions and 45 pairs.');
