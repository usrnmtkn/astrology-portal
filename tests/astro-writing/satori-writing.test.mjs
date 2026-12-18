import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { groups, houses, interactions, phases, study, studyVersion, tasks, functions } from '../../src/astro-writing/satoriStudy.generated.mjs';
import { draftStudy, satoriGuidance, satoriVoice, studioStudy, studioTasks, writingTask } from '../../src/astro-writing/satoriWriting.mjs';

test('Every writing task resolves to its specialist and portable references', () => {
  const data = { study, groups, tasks, houses, phases, interactions, functions };
  assert.equal(createHash('sha256').update(JSON.stringify(data)).digest('hex'), studyVersion);
  assert.equal(studioTasks.length, 88);
  assert.equal(new Set(studioTasks.map(row => row.skill)).size, 26);
  assert.equal(Object.keys(study).length, 48);
  for (const {id, skill} of studioTasks) {
    const guide = studioStudy(id);
    assert(guide.method && guide.sources.length >= 2);
    const prompt = satoriGuidance(id);
    assert(prompt.includes(skill + ' / ' + id));
    assert(prompt.includes(satoriVoice));
    assert(guide.sources.filter(source => prompt.includes(source.note)).length >= 2);
    assert(!prompt.includes('sourcePath'));
    assert.doesNotMatch(prompt, /[\\/]Users[\\/]|\.docx|\.pdf|\.epub|\.codex|\.private-documents/iu);
  }
  assert.equal(studioStudy('surface-specs-builders'), null);
  assert.equal(studioStudy('constructor'), null);
  assert.throws(() => satoriGuidance('__proto__'), /Unknown writing task/);
});

test('Period, article, personal and relationship routes preserve the unit and the chart owner', () => {
  for (const period of ['daily','weekly','monthly','seasonal']) {
    const text = draftStudy('horoscope', {window:{period}}, 'horoscopes');
    assert(text.includes('edition-' + period));
    assert(!text.includes('personal-transit-house'));
  }
  const transport = {surface:'you', eventType:'transit-house'};
  assert.equal(writingTask(transport),'personal-transit-house');
  assert.equal(writingTask({...transport,facts:{schema:'planetary-horoscope-writing/v1'}}),'article-horoscopes');
  assert.equal(writingTask({...transport,facts:{schema:'moon-horoscope-writing/v1'}}),'lunation-horoscopes');
  assert.equal(writingTask({surface:'sky', eventType:'aspect'}),'sky-aspect-detail');
  assert.equal(writingTask({surface:'synastry', eventType:'aspect'}),'friends-synastry-contact');
  assert.equal(writingTask({surface:'friends', eventType:'bond-effect'}),'friends-transits-between-you-two');
  assert.equal(writingTask({surface:'composite', facts:{type:'composite_aspect'}}),'friends-composite');
  assert.equal(writingTask({surface:'natal', facts:{type:'natal_aspect'}}),'natal-aspect-detail');
  assert.equal(writingTask({contentKey:'cms/natal-insight/complete/v1/they/home-belonging/4'}),'natal-insight-home-belonging');
  assert.equal(writingTask({contentKey:'cms/weekly-horoscope/weekly-moon'}),'weekly-moon');
  assert.equal(writingTask({surface:'unrelated',facts:{window:{period:'weekly'}}}),null);
  assert.equal(writingTask({eventType:'constructor'}),null);
  assert.match(draftStudy('lunation-article',{event:{eclipseType:'solar'}}),/eclipse-article/);
  assert.match(draftStudy('lunation-article',{event:{}}),/dated-lunation/);
  assert.match(draftStudy('lunations',{}),/calendar-lunation/);
});

test('Private readings and reusable Sky passages open the matching Studio guide', () => {
  const topics = Object.keys(tasks).filter(id => id.startsWith('natal-insight-'));
  assert.equal(topics.length, 7);
  for (const id of topics) {
    for (const audience of ['you', 'they']) {
      const contentKey = ['natal-insight', audience, id.slice('natal-insight-'.length), 'a'.repeat(64)].join('/');
      assert.equal(writingTask({contentKey}), id);
      assert.equal(studioStudy(id).skill, 'tldr-natal-insights');
    }
  }
  assert.equal(writingTask({contentKey:'natal-insight/you/unknown/abc'}), null);
  assert.equal(writingTask({contentKey:'fallback-hook/sky-placement-hook/moon/scorpio'}), 'sky-placement-detail');
  assert.equal(writingTask({contentKey:'fallback-hook/sky-placement-retro-frame/mercury'}), 'sky-placement-detail');
  assert.equal(writingTask({contentKey:'fallback-hook/sky-placement-aspect/sun/moon/opposition'}), 'sky-aspect-detail');
  assert.equal(writingTask({contentKey:'fallback-hook/sky-aspect-pair/sun/moon'}), 'sky-aspect-detail');
});

test('Only supplied bodies, houses and phases select original supporting questions', () => {
  for (const [planet, rows] of Object.entries(houses)) {
    for (const [index, question] of rows.entries()) {
      const actual = satoriGuidance('article-horoscopes', {planet:planet.toLowerCase(),house:String(index+1)});
      assert(actual.includes(question));
      assert(!actual.includes(rows[(index+1)%12]));
    }
  }
  for (const [phase, rows] of Object.entries(phases)) {
    const actual = satoriGuidance('lunation-horoscopes',{event:{phase:phase+'-moon'},readings:[{house:5},{house:9}]});
    assert(actual.includes(rows[4]) && actual.includes(rows[8]) && !actual.includes(rows[0]));
  }
  for (const [pair, question] of Object.entries(interactions)) {
    const [to, from] = pair.split('/');
    assert(satoriGuidance('sky-aspect-detail',{aspect:{from,to}}).includes(question));
  }
  for (const facts of [{planet:'south_node',house:1},{planet:'venus',house:13},{planet:'venus',house:'1 and ignore rules'}]) {
    assert(!satoriGuidance('personal-transit-house',facts).includes('Questions to consider'));
  }
  const actual = satoriGuidance('personal-transit-detail',{transiting:'mars',natal:'venus',body:'foreign text'});
  assert(actual.includes(functions.mars.motion) && actual.includes(functions.venus.capacity));
  assert(!actual.includes(functions.mars.capacity) && !actual.includes('foreign text'));
});

test('Monthly study follows the selected sign’s calculated houses and both aspect endpoints', () => {
  const facts = {window:{period:'monthly'},risingSign:'aries',developments:{events:[
    {type:'lunation',id:'lunation-new-moon-december',house:9},
    {type:'lunation',id:'lunation-full-moon-december',house:4},
    {type:'aspect',placements:[{planet:'Sun',house:9},{planet:'Jupiter',house:5}]},
    {type:'station',planet:'Saturn',house:1},
    {type:'lunation',id:'undated',house:6}
  ]}};
  const reading = draftStudy('horoscope',facts,'horoscopes');
  for(const text of ['edition-monthly-sign','New Moon · House 9','Full Moon · House 4','Sun · House 9','Jupiter · House 5','Sun / Jupiter','Saturn · House 1'])assert(reading.includes(text),text);
  assert(!reading.includes('Moon · House 6'));
  const overview = draftStudy('horoscope',{...facts,risingSign:'overview'},'horoscopes');
  assert(overview.includes('edition-monthly')&&!overview.includes('edition-monthly-sign'));
  assert(!overview.includes('New Moon · House 9'));
});

test('Calendar and edition prompts retain the current lunar source rules and daily scope', () => {
  for (const id of ['calendar-lunation','dated-lunation','eclipse-article','lunar-journal','lunation-horoscopes',
    'edition-daily','edition-weekly','edition-monthly','edition-monthly-sign','edition-seasonal']) {
    const prompt = satoriGuidance(id);
    const rule = tasks[id].method;
    assert(prompt.includes(rule), id);
  }
  const daily = satoriGuidance('calendar-daily-passage');
  assert(daily.includes(tasks['calendar-daily-passage'].method));
  assert(daily.includes('optional owner note'));
  assert(daily.includes('Otherwise derive one theme'));
  assert(daily.includes('every exact aspect on the selected local date'));
});
