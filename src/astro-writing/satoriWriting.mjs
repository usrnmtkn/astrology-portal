import { functions, groups, houses, interactions, phases, study, studyVersion, tasks } from './satoriStudy.generated.mjs';

export const satoriVoice = 'Use direct, conversational American English. Write with warmth and candor. Trust the reader’s intelligence and sense of humor. Use natural contractions. Let a specific observation lead to why it makes sense or what it could change. A funny or affectionate detail can finish the thought. Avoid invented motives, stock reversals, em dashes and generic advice.';

// Adapt a specialist's editorial method to the single unit actually being drafted.
// Audit steps for an entire edition and instructions to consult local files stay out.
const focus = {
  'annual-profection': ['years','timing','Keep the selected person’s activated house, sign and annual ruler together. Preserve the distinction between year-long context and a daily trigger.'],
  'personal-lunation': ['timing','pace','Keep the shared phase separate from any verified trigger in the selected chart.'],
  'private-chart-reading': ['places','functions','Use only the verified personal factors in the question. Keep the relevant chart and time frame clear.'],
  'edition-daily': ['timing','period','Develop the selected daily driver in this audience’s house. Keep a short-lived contact proportionate to the day.'],
  'edition-weekly': ['pace','period','Connect the week’s developments through the supplied rising sign and houses. When the active chart ruler is established, show what its change means here.'],
  'edition-monthly': ['timing','period','One collective overview. Relate the month’s turning points in order without assigning personal houses.'],
  'edition-monthly-sign': ['houses','pace','Develop one rising sign’s month through the verified whole-sign houses. Follow the traditional ruler when active. Distinguish a turning point from a longer change and keep the month’s events in order.'],
  'edition-seasonal': ['season2','period','Follow the season’s learning theme. For a rising sign, develop the supplied house consequence. Keep any requested introduction shared.'],
  'planetary-visit': ['houses','houseforecast','Show what this planet does differently in this sign and where that change becomes recognizable for each requested audience.'],
  'article-horoscopes': ['houses','houseforecast','Stay with the parent event. Develop only the requested sign passage through the assigned house.'],
  'lunation-horoscopes': ['practice','lunarsigns','Keep this Moon’s date, phase, sign and supplied house together. Use an opposing concern only when the Full Moon geometry supports it.'],
  'calendar-daily-passage': ['moon','moons'],
  'calendar-lunation': ['practice','quarters','Keep a reusable phase and sign reading free of dated aspects, personal houses and assumed eclipses.'],
  'dated-lunation': ['practice','cycle','Make the opening work on its own in Calendar. Use the event-time ruler and close contacts only where they clarify this Moon.'],
  'eclipse-article': ['practice','cycle','Keep the verified eclipse tied to its solar or lunar phase and the actual collective event. Avoid predicting individual upheaval.'],
  'sky-opening': ['moon','skyspec','Lead with a shared experience. Follow the day’s actual sequence without assigning natal houses.'],
  'sky-placement-detail': ['functions','places','Describe the current expression of the body in its sign for a shared audience. Leave personal houses to the individual reading.'],
  'sky-visit-article': ['functions','places','Follow the dated visit. Distinguish first entry, re-entry and continuous stay only from supplied history.'],
  'sky-article-parts': ['functions','skyplan','Develop the requested part of the existing article. Keep the opening, neighboring sections and variable ownership intact.'],
  'sky-aspect-detail': ['aspect','angles','Show the interaction of two moving bodies in a shared experience. A pair theme alone cannot establish the effect of the exact angle.'],
  'sky-retrograde-summary': ['motion','stages','Distinguish the verified retrograde group from the personal-planet subset. Keep the outlook collective.'],
  'retrograde-cycle': ['motion','stages','Write about the supplied pass without extrapolating a return or a shadow date.'],
  'sky-debility-card': ['dignity','motion','Describe the specific challenge to expression in the supplied sign. Keep the condition separate from character.'],
  'moon-transition': ['moon','moons','Distinguish a continuation from a change of sign. Respect the actual local interval.'],
  'natal-sect': ['sect','rulers','Describe just the supported change to the established natal expression. Keep the base reading intact.'],
  'natal-placement-detail': ['places','placing','Explain the natal capacity in the requested sign or house, keeping its expression distinct from where it operates.'],
  'natal-placement-context': ['places','placing','Modify the base natal interpretation only for the supplied condition. Keep natal and current motion separate.'],
  'natal-empty-house': ['empty','unoccupied','Trace the verified ruler to its placement and develop one consequence for the original house.'],
  'natal-aspect-detail': ['pattern','axes','Show how both capacities operate within one person. Keep the specific geometry and give distinct consequences for each requested field.'],
  'natal-aspect-patterns': ['pattern','aspect','Develop the verified configuration as a whole. Use a focal planet only if established.'],
  'personal-transit-detail': ['transit','pace','Develop the temporary change in one familiar capacity. Write each requested perspective independently.'],
  'personal-return': ['transit','pace','Distinguish renewal of a cycle from another pass of the same return. Use only verified timing.'],
  'personal-transit-house': ['houses','visits','Explain why this temporary visit matters in the supplied area of life and to the selected person.'],
  'daily-at-a-glance': ['moon','transit','Develop the selected contact within its actual time span. Let the body add to the headline. Preserve the selected person.'],
  'friends-synastry-contact': ['social','compare','Show what each person contributes to this exchange. Keep the reader’s endpoint distinct from the other person’s.'],
  'friends-house-overlays': ['social','untimed','Follow the visitor’s planet into the house owner’s area of life and show how the visitor may respond.'],
  'friends-composite': ['unit','shared','Show how a shared capacity works for the pair. Leave the relationship type open unless supplied.'],
  'friends-pair-daily': ['social','untimed','Connect only the two supplied contributions to this day’s interaction. Keep each person’s perspective clear.'],
  'friends-transits-between-you-two': ['social','dynamic','Identify whose chart is activated and how the established exchange could temporarily change.'],
  'generated-reports': ['timing','style','Develop the consequences of the unit’s supported theme. Separate repeated patterns from dated changes and preserve exact attributions.'],
  'friend-transit-report': ['transit','pace','Develop the selected Friend’s experience over this interval. Leave private motives and the relationship’s future open.'],
  'you-transit-report': ['transit','pace','Relate the supplied personal contacts only where they explain each other. Develop the consequences over the actual interval.']
};

const own = (object, key) => typeof key === 'string' && Object.hasOwn(object, key) ? object[key] : undefined;
const lower = value => typeof value === 'string' ? value.toLowerCase() : '';
const houseKeys = new Map(Object.keys(houses).map(key => [lower(key), key]));
const houseQuestion = (rows, house) => /^(?:[1-9]|1[0-2])$/.test(String(house)) && ['string','number'].includes(typeof house)
  ? rows?.[Number(house)-1] : undefined;

function chartFunctions(id, facts) {
  const role = (label, planet, field = 'capacity') => {
    const entry = own(functions, lower(planet));
    return entry ? label + ' · ' + lower(planet) + ' · ' + entry[field] : '';
  };
  if (['personal-transit-detail','personal-return'].includes(id)) {
    return [role('Moving', facts.transiting ?? facts.transitPlanet, 'motion'), role('Natal', facts.natal ?? facts.natalPlanet ?? facts.natalPoint)];
  }
  const a = facts.planetA ?? facts.aspect?.from;
  const b = facts.planetB ?? facts.aspect?.to;
  if (id === 'friends-synastry-contact') return [role('First endpoint', a), role('Second endpoint', b)];
  if (id === 'natal-aspect-detail') return [role('Natal', a), role('Natal', b)];
  if (id === 'friends-composite') return [role('Shared capacity', a ?? facts.planet), role('Shared capacity', b)];
  return [];
}

// Only attach study cues for a body and house already bound in this sign’s
// governed developments. A Moon phase must come from a calculated lunation.
function monthlyQuestions({developments}) {
  const cues = new Set();
  const placement = event => {
    const planet = houseKeys.get(lower(event.planet));
    const question = houseQuestion(houses[planet], event.house);
    if (question) cues.add(planet + ' · House ' + event.house + ' · ' + question);
  };
  for (const event of developments?.events ?? []) {
    if (event.type === 'lunation') {
      const phase = /^lunation-(new|full)-moon-/iu.exec(event.id)?.[1]?.toLowerCase();
      const question = houseQuestion(phases[phase], event.house);
      if (question) cues.add((phase === 'new' ? 'New' : 'Full') + ' Moon · House ' + event.house + ' · ' + question);
    } else if (event.type === 'aspect') {
      const [first,second] = event.placements ?? [];
      if (!first || !second) continue;
      placement(first);
      placement(second);
      const pair = own(interactions, [lower(first.planet),lower(second.planet)].sort().join('/'));
      if (pair) cues.add(first.planet + ' / ' + second.planet + ' · ' + pair);
    } else if (event.type === 'station' || (event.type === 'ingress' && lower(event.planet) !== 'moon')) placement(event);
  }
  for (const event of developments?.background ?? []) placement(event);
  return [...cues];
}

function questions(id, facts) {
  if (id === 'edition-monthly-sign') return monthlyQuestions(facts);
  if (id === 'sky-aspect-detail') {
    const pair = [lower(facts.aspect?.from), lower(facts.aspect?.to)].sort().join('/');
    return [own(interactions, pair)].filter(Boolean);
  }
  const lunar = id === 'lunation-horoscopes';
  if (!lunar && !['planetary-visit','article-horoscopes','personal-transit-house'].includes(id)) return [];
  const phase = lower(facts.event?.phase).replace(/-moon$/, '');
  const rows = lunar ? own(phases, phase) : own(houses, houseKeys.get(lower(facts.planet ?? facts.transiting)));
  const entries = Array.isArray(facts.readings) ? facts.readings.slice(0, 12) : [facts];
  return [...new Set(entries.flatMap(entry => {
    const question = houseQuestion(rows, entry?.house);
    return question ? ['House ' + entry.house + ' · ' + question] : [];
  }))];
}

// These labels and source names are for Studio only. The model receives original
// technique notes. Evidence eligibility, owner examples and facts stay separate.
export function studioStudy(id) {
  const task = own(tasks, id);
  if (!task) return null;
  const keys = own(focus, id)?.slice(0, 2) ?? groups[task.skill];
  if (id === 'edition-seasonal') keys.unshift('season1');
  const sources = keys.map(key => study[key]);
  return { ...task, sources, voice: satoriVoice };
}
export const studioTasks = Object.entries(tasks).map(([id, { title, skill }]) => ({ id, title, skill }));

export function satoriGuidance(id, facts = {}) {
  const task = own(tasks, id);
  if (!task) throw new Error('Unknown writing task.');
  const selected = own(focus, id);
  const keys = selected ? selected.slice(0, 2) : groups[task.skill].slice(0, 2);
  if (id === 'edition-seasonal' && ['aries','taurus','gemini','cancer','leo','virgo'].includes(lower(facts?.window?.seasonSign))) {
    keys[0] = 'season1';
  }
  if (!keys.every(key => groups[task.skill].includes(key))) throw new Error('Mismatched specialist sources for ' + id);
  const cues = questions(id, facts ?? {});
  // The reviewed Calendar and edition methods include primary-source and period
  // rules. Short audience cues supplement them and cannot displace them.
  const useMethod = id.startsWith("edition-") ||
    ["calendar-lunation", "dated-lunation", "eclipse-article", "lunation-horoscopes"].includes(id);
  const method = useMethod && selected?.[2]
    ? task.method + "\nApply only to the requested passage. " + selected[2]
    : selected?.[2] ?? task.method;
  return [
    'SATORI STUDY · ' + task.skill + ' / ' + id,
    'Private editorial context only. The current task, facts, approved meanings, owner examples and scoped corrections govern. Keep study wording and labels out of the answer.',
    satoriVoice, method, ...keys.map(key => study[key].note),
    ...chartFunctions(id, facts ?? {}).filter(Boolean),
    ...(cues.length ? ['Questions to consider only where supported by the supplied meaning', ...cues] : [])
  ].join('\n');
}

// Bind versioned notes as well as the active routing/voice policy to new plans.
export const satoriPolicy = { version: 2, studyVersion, voice: satoriVoice, focus };

const events = {
  'natal-twelfth-ruler-reading':'natal-undoing', 'sky-article-edition':'sky-visit-article',
  'moon-horoscope-writing-draft':'lunation-horoscopes', 'sky-article-edition-workspace':'sky-visit-article',
  'circle-feed':'friends-pair-daily', 'daily-sky':'sky-opening', 'daily-overview':'sky-opening', 'collective-aspect-card':'sky-aspect-detail',
  'sky-aspect':'sky-aspect-detail', 'current-aspect':'sky-aspect-detail', 'sky-placement':'sky-placement-detail',
  'sky-ingress-essay':'sky-visit-article', 'seasonal-current':'sky-visit-article', 'seasonal-weather':'sky-visit-article',
  'lunar-cycle':'moon-transition', 'lunar-weather':'moon-transition', 'retrograde':'retrograde-cycle',
  'lunation':'dated-lunation', 'new-moon':'dated-lunation', 'full-moon':'dated-lunation',
  'natal-placement':'natal-placement-detail', 'natal-aspect':'natal-aspect-detail', 'natal-sect':'natal-sect',
  'synastry-contact':'friends-synastry-contact', 'synastry-aspect':'friends-synastry-contact',
  'house-overlay':'friends-house-overlays', 'composite-aspect':'friends-composite', 'composite-placement':'friends-composite',
  'relationship-timing':'friends-transits-between-you-two', 'bond-effect':'friends-transits-between-you-two',
  'friend-transit-reading':'friend-transit-report', 'transit-to-natal':'personal-transit-detail',
  'transit-aspect':'personal-transit-detail', 'transit-house':'personal-transit-house',
  'daily-glance-source':'daily-at-a-glance', 'daily-at-a-glance':'daily-at-a-glance'
};
const prefixes = [
  ['fallback-hook/sky-placement-aspect/', 'sky-aspect-detail'], ['fallback-hook/sky-aspect-', 'sky-aspect-detail'],
  ['fallback-hook/sky-placement-', 'sky-placement-detail'],
  ['sky/article/', 'sky-visit-article'], ['sky/article-template/', 'sky-article-parts'],
  ['cms/sky-daily-summary/', 'sky-summary-parts'], ['cms/natal-empty-house/', 'natal-empty-house'],
  ['cms/natal-planet-in-sign/', 'natal-placement-detail'], ['cms/natal-planet-in-house/', 'natal-placement-detail'],
  ['cms/natal-aspect/', 'natal-aspect-detail'], ['cms/natal-twelfth-', 'natal-undoing'],
  ['cms/sky-retrograde-summary', 'sky-retrograde-summary'], ['cms/sky-debility/', 'sky-debility-card'],
  ['cms/calendar-day/', 'sky-calendar-day-cards'], ['cms/weekly-horoscope/weekly-moon', 'weekly-moon'],
  ['cms/weekly-horoscope/', 'sky-horoscopes'], ['cms/lunation-article/', 'dated-lunation'],
  ['authored/calendar-weekly-moon/', 'weekly-moon'], ['authored/calendar-moon-continuation-', 'moon-transition'],
  ['authored/transit-return/', 'personal-return'], ['cms/personal-transit-aspect', 'personal-transit-detail'],
  ['authored/transit-house-', 'personal-transit-house'], ['authored/career-transit-house/', 'personal-transit-house'],
  ['authored/career-placement/', 'natal-placement-detail'], ['authored/career-transit/', 'personal-transit-detail'],
  ['authored/transit-aspect/', 'personal-transit-detail'], ['authored/transit-house/', 'personal-transit-house'],
  ['authored/sky-lunation-macro/', 'calendar-lunation'], ['sky.aspect.', 'sky-aspect-detail'],
  ['sky.placement.', 'sky-placement-detail'], ['cms/natal-planet-sect/', 'natal-sect'],
  ['authored/natal-aspect/', 'natal-aspect-detail'], ['authored/natal-placement/', 'natal-placement-detail'],
  ['authored/synastry-', 'friends-synastry-contact'], ['authored/composite-', 'friends-composite']
];
export function writingTask(input = {}) {
  if (!input || typeof input !== 'object') return null;
  const facts = input.facts ?? {};
  if (facts.schema === 'moon-horoscope-writing/v1') return 'lunation-horoscopes';
  if (facts.schema === 'planetary-horoscope-writing/v1') return 'article-horoscopes';
  const period = input.sections?.horoscopeEdition?.window?.period ??
    (input.family === 'horoscope' ? facts.window?.period : undefined);
  if (period === 'monthly' && facts.risingSign && facts.risingSign !== 'overview') return 'edition-monthly-sign';
  if (['daily','weekly','monthly','seasonal'].includes(period)) return 'edition-' + period;
  if (facts.schema === 'tldrastro-friends-bond-effect-v1') return 'friends-transits-between-you-two';
  if (facts.schema === 'tldrastro-personal-transit-house-v1') return 'personal-transit-house';
  const key = lower(input.contentKey ?? input.templateKey);
  if (key.startsWith('cms/natal-insight/') || /^natal-insight\/(?:you|they)\//u.test(key)) {
    const topic = key.split('/').find(segment => own(tasks, 'natal-insight-' + segment));
    if (topic) return 'natal-insight-' + topic;
  }
  const prefix = prefixes.find(([start]) => key.startsWith(start));
  if (prefix) return prefix[1];
  for (const field of [input.eventType, facts.blockType, input.blockType, facts.type, input.family]) {
    const type = lower(field).replaceAll('_', '-');
    if (type === 'condition-modifier') return input.surface === 'natal' ? 'natal-placement-context' : 'sky-debility-card';
    if (type === 'aspect' && input.surface === 'sky') return 'sky-aspect-detail';
    if (type === 'aspect' && input.surface === 'synastry') return 'friends-synastry-contact';
    if (own(events,type)) return events[type];
  }
  if (input.surface === 'composite') return 'friends-composite';
  if (input.surface === 'year_ahead') return 'generated-reports';
  return null;
}

export function draftStudy(family, facts, surface) {
  const id = family === 'lunations' ? 'calendar-lunation'
    : family === 'lunation-article' ? (facts?.event?.eclipseType ? 'eclipse-article' : 'dated-lunation')
    : ['fast-mover-article','slow-mover-article'].includes(family) ? 'sky-visit-article'
    : writingTask({family, facts, surface});
  return id ? satoriGuidance(id, facts) : '';
}
