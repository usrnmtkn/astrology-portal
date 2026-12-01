import {HOROSCOPE_SIGNS, HOROSCOPE_PERIODS, validateHoroscopeWindow} from '../../../../src/shared/horoscopeWindow.mjs';
export {HOROSCOPE_SIGNS, HOROSCOPE_PERIODS, validateHoroscopeWindow};
export const HOROSCOPE_EDITION_PREFIX = 'horoscope/';
export const HOROSCOPE_EDITION_SCHEMA = 'horoscope-edition/v1';
/** Stable across PostgreSQL jsonb and browser transport; never alters saved strings. */
export function horoscopeCanonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(horoscopeCanonicalJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + horoscopeCanonicalJson(value[key])).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
}
export const horoscopeSignLabel = sign => sign[0].toUpperCase() + sign.slice(1);
export function horoscopeEditionKey(window) {
  return `${HOROSCOPE_EDITION_PREFIX}${window.period}/${window.startsAt.replace(/[^0-9]/gu, '')}/${window.timeZone}`;
}
/** Previously saved editions remain readable without rewriting their content. */
export function isHoroscopeEditionKey(key, window) {
  return key === horoscopeEditionKey(window) || key === `${HOROSCOPE_EDITION_PREFIX}${window.period}/${window.startsAt.replace(/[^0-9]/gu, '')}`;
}
export function validHoroscopeTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > 100) return false;
  try { new Intl.DateTimeFormat('en', {timeZone:value}); return true; } catch { return false; }
}
export function canonicalHoroscopeTimeZone(value) {
  if (!validHoroscopeTimeZone(value)) throw new Error('Choose a valid time zone.');
  return new Intl.DateTimeFormat('en', {timeZone:value}).resolvedOptions().timeZone;
}
/** Monthly readers may use the published New York overview when their zone has none. */
export function horoscopeReaderTimeZones(period, timeZone) {
  const local = canonicalHoroscopeTimeZone(timeZone);
  return [...new Set([local, ...(period === 'monthly' ? ['America/New_York'] : [])])];
}
/** An overview is a shared reading, never an extra zodiac sign. Legacy seasons keep their twelve units. */
export function horoscopeReadingSigns(edition) {
  if (edition.window.period === 'monthly') return ['overview'];
  return [...(edition.window.period === 'seasonal' && edition.passages.some(p => p.sign === 'overview') ? ['overview'] : []), ...HOROSCOPE_SIGNS];
}
export function horoscopeOverviewHeadline(window) {
  return window.period === 'seasonal' ? `${horoscopeSignLabel(window.seasonSign)} Season`
    : new Intl.DateTimeFormat('en-US', {month:'long',year:'numeric',timeZone:window.timeZone}).format(new Date(window.startsAt)) + ' Overview';
}
export function validateHoroscopeEdition(value, complete = false) {
  if (!value || value.schema !== HOROSCOPE_EDITION_SCHEMA || !Array.isArray(value.passages)) throw new Error('Invalid horoscope edition.');
  const window = validateHoroscopeWindow(value.window);
  const units = horoscopeReadingSigns({...value,window});
  if (value.passages.length !== units.length) throw new Error(window.period === 'monthly' ? 'A monthly edition needs one shared overview.' : 'An edition needs all twelve zodiac signs and its included introduction.');
  const seen = new Set();
  for (const passage of value.passages) {
    if (!passage || !units.includes(passage.sign) || seen.has(passage.sign)
      || typeof passage.headline !== 'string' || typeof passage.body !== 'string' || passage.headline.length > 200 || passage.body.length > 20000
      || Object.keys(passage).some(key => !['sign','headline','body'].includes(key))) throw new Error('Keep one headline and complete passage for each reading.');
    if (complete && (!passage.headline.trim() || !passage.body.trim() || /\{\{|\}\}/u.test(passage.headline + passage.body))) throw new Error('Finish every reading and resolve prompt variables before publishing.');
    seen.add(passage.sign);
  }
  if (Object.keys(value).some(key => !['schema','window','passages'].includes(key))) throw new Error('Keep drafting instructions outside the reader edition.');
  return {schema:HOROSCOPE_EDITION_SCHEMA, window, passages:units.map(sign => {
    const passage = value.passages.find(p => p.sign === sign);
    return {sign, headline:passage.headline, body:passage.body};
  })};
}
export function emptyHoroscopeEdition(window) {
  const signs = window.period === 'monthly' ? ['overview'] : [...(window.period === 'seasonal' ? ['overview'] : []), ...HOROSCOPE_SIGNS];
  return validateHoroscopeEdition({schema:HOROSCOPE_EDITION_SCHEMA, window, passages:signs.map(sign => ({sign,headline:'',body:''}))});
}
export function horoscopeEditionBody(edition) {
  return edition.passages.map(p => `## ${horoscopeSignLabel(p.sign)}\n\n${p.headline}\n\n${p.body}`).join('\n\n');
}
export function horoscopeEditionFromRow(row) {
  try {
    const edition = validateHoroscopeEdition(row?.sections?.horoscopeEdition, true);
    if (row.status !== 'LIVE' || row.lane !== 'serving' || row.review_state != null || row.surface !== 'sky' || row.mode !== 'article'
      || !isHoroscopeEditionKey(row.content_key,edition.window) || row.body !== horoscopeEditionBody(edition)) return null;
    return edition;
  } catch { return null; }
}
function horoscopeEditionEntryAt(rows, period, at, timeZone) {
  const time = Date.parse(at);
  const zones = timeZone ? horoscopeReaderTimeZones(period, timeZone) : null;
  const values = rows.map(row => ({row, edition:horoscopeEditionFromRow(row)})).filter(({edition}) => edition
    && edition.window.period === period && (!zones || zones.includes(canonicalHoroscopeTimeZone(edition.window.timeZone)))
    && Date.parse(edition.window.startsAt) <= time && time < Date.parse(edition.window.endsAt));
  const preferredZone = zones?.find(zone => values.some(({edition}) => canonicalHoroscopeTimeZone(edition.window.timeZone) === zone));
  const preferred = preferredZone ? values.filter(({edition}) => canonicalHoroscopeTimeZone(edition.window.timeZone) === preferredZone) : values;
  // Overlapping editions need editorial resolution, never an arbitrary winner.
  if (preferred.length > 1) throw new Error('More than one horoscope edition covers this period. Please try again later.');
  return preferred[0] ?? null;
}
export function horoscopeEditionAt(rows, period, at, timeZone) {
  return horoscopeEditionEntryAt(rows, period, at, timeZone)?.edition ?? null;
}

export function horoscopeReadingEdition(rows, period, at, timeZone, editionId) {
  if (!editionId) return horoscopeEditionEntryAt(rows, period, at, timeZone);

  const edition = horoscopeEditionFromRow(rows.find(row => row.id === editionId));
  if (!edition) return null;
  // Explicit edition links retain the first source whose window matches.
  const { period: editionPeriod, startsAt, timeZone: editionZone } = edition.window;
  const row = rows.find(candidate => {
    const window = horoscopeEditionFromRow(candidate)?.window;
    return window?.period === editionPeriod && window.startsAt === startsAt && window.timeZone === editionZone;
  });
  return { edition, row };
}
export function horoscopeWindowLabel(window) {
  const format = new Intl.DateTimeFormat('en-US', {month:'long',day:'numeric',year:'numeric',timeZone:window.timeZone});
  const first = format.format(new Date(window.startsAt));
  const last = format.format(new Date(Date.parse(window.endsAt) - 1));
  return first === last ? first : `${first} – ${last}`;
}

/** A held writer candidate was never copied into the edition. Recover it only
 * from this rejection's own saved generation, never from the current draft. */
export function horoscopeRejectionPassage(rejection, sign) {
  const passage = rejection.passages?.find(p => p.sign === sign);
  if (!passage) return null;
  if (passage.body?.trim()) return passage;
  const candidate = rejection.generation?.candidateHolds?.[sign]?.candidate;
  return candidate?.body?.trim() ? {sign, headline:candidate.headline, body:candidate.body} : null;
}
