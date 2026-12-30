import { expectSkyAspectBody } from "../helpers/sky-aspect-reading";
import { assertFinalSkyCopy } from '../../packages/astro-knowledge/scripts/collective-sky-copy.js';
import fs from 'node:fs';
import { expect, test } from '@playwright/test';
import { bundledPublications } from '../helpers/bundled-publications';

// Synthetic event facts exercise every approved identity on the real reader
// route. They are confined to this test and never enter production code.
const packet = JSON.parse(fs.readFileSync('packages/astro-knowledge/review/calendar-collective-pressure-pass-2026-09-07/candidate-payloads.json', 'utf8'));
const entries = Object.entries(packet.entries) as [string, { summary: string; body: string }][];

for (const [contentKey, previous] of entries) test(`Calendar renders approved ${contentKey} in full and after reload`, async ({ page }) => {
  test.setTimeout(120_000);
  // Keep the signed September inventory and verify its exact successor.
  const identity = contentKey.split('.').slice(2).join('-');
  const record = JSON.parse(fs.readFileSync(`packages/astro-knowledge/data/transits/${identity}.json`, 'utf8'));
  expect(record.id).toBe(identity);
  const copy = assertFinalSkyCopy(record, previous);
  // This corpus fixture needs an explicitly resolved publication plane, just
  // like other bundled-reader tests; an unavailable service is not an empty one.
  await bundledPublications(page);
  const dateKey = '2026-09-12';
  const events = entries.map(([key]) => {
    const [, , a, aspect, b] = key.split('.');
    return { id: key, type: 'aspect', primary: true, glyph: '☌', title: `${a} ${aspect} ${b}`, startsAt: `${dateKey}T12:00:00.000Z`, dateKey, planets: [a, b], aspect };
  });
  await page.route('**/api/calendar?**', route => route.fulfill({ json: {
    ok: true, calendar: {
      month: '2026-09', timeZone: 'America/New_York',
      location: { label: 'New York', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York' },
      days: Array.from({ length: 7 }, (_, i) => { const key = `2026-09-${String(7 + i).padStart(2, '0')}`; return { date: `${key}T12:00:00.000Z`, dateKey: key, inMonth: true, moonSign: 'Libra', moonSignGlyph: '♎', moonPhase: 'Waxing Crescent', illumination: 0.04, activeAspects: [], events: key === dateKey ? events : [] }; }), events
    }
  } }));
  await page.goto(`/#calendar?view=day&date=${dateKey}`);
  for (let load = 0; load < 2; load++) {
    const [, , a, aspect, b] = contentKey.split('.');
    const verb = { conjunction: 'conjoins', opposition: 'opposes', square: 'squares', trine: 'trines', sextile: 'sextiles' }[aspect];
    await page.getByRole('button', { name: new RegExp(`^${a}(?: Rx)? ${verb} ${b}(?: Rx)?$`, 'i') }).click();
    await expectSkyAspectBody(page, copy.body);
    await page.getByRole('button', { name: 'Close detail', exact: true }).click();
    if (load === 0) await page.reload();
  }
});
