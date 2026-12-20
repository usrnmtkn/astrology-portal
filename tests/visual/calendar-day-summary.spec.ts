import { expectSkyAspectBody } from "../helpers/sky-aspect-reading";
import { readerResponse } from '../helpers/reader-response';
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { bundledPublications } from '../helpers/bundled-publications';
const source = JSON.parse(readFileSync('apps/web/src/content/fallbackArchitectureV3/source-rows/fallback-source-rows-v3.json', 'utf8'));
const placementBody = source.hookRows.find((row: any) => row.contentKey === 'fallback-hook/sky-placement-lived/moon/libra').body_you as string;
const location = { label: 'New York, NY', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York' };
const facts = {
  '2026-09-12': [
    ['Moon', 'trine', 'Pluto', '2026-09-12T05:48:08.999Z'], ['Moon', 'trine', 'Uranus', '2026-09-12T10:03:07.999Z'],
    ['Mercury', 'trine', 'Pluto', '2026-09-12T15:59:04.999Z'], ['Moon', 'square', 'Lilith', '2026-09-12T23:40:39.999Z'],
    ['Saturn', 'square', 'Lilith', '2026-09-13T02:09:43.999Z']
  ],
  '2026-09-13': [
    ['Moon', 'sextile', 'Jupiter', '2026-09-13T05:07:49.999Z'], ['Moon', 'square', 'Mars', '2026-09-13T14:26:29.999Z'],
    ['Mercury', 'trine', 'Uranus', '2026-09-14T02:39:33.999Z']
  ]
};
for (const width of [390, 1440]) for (const theme of ['light', 'dark'] as const) for (const empty of [false, true]) {
  test(`Calendar Sun and Moon ${width} ${theme} ${empty ? "empty" : "populated"}`, async ({ page }) => {
    test.setTimeout(120_000);
    const dateKey = theme === 'light' ? '2026-09-12' : '2026-09-13';
    const events = (empty ? [] : facts[dateKey]).map(([from, aspect, to, startsAt], i) => ({ id: `calendar-summary-${i}`, type: 'aspect',
      title: `${from} ${aspect} ${to}`, startsAt, dateKey, planets: [from, to], aspect, glyph: '', primary: from !== 'Moon',
      fromMotion: from === 'Saturn' ? 'retrograde' : 'direct', toMotion: ['Pluto', 'Uranus', 'Lilith'].includes(to) ? 'retrograde' : 'direct' }));
    const day = { date: `${dateKey}T16:00:00Z`, dateKey, inMonth: true, moonSign: 'Libra', moonSignGlyph: '♎', moonPhase: 'Waxing Crescent', illumination: 4, activeAspects: [], events,
      voidOfCourse: dateKey.endsWith('13') ? { startsAt: '2026-09-13T14:26:29.999Z', until: '2026-09-14T06:43:00Z', nextSign: 'Scorpio', durationLabel: '16h 17m', remainingLabel: '4h' } : null };
    await page.clock.setFixedTime(new Date('2026-09-14T12:00:00Z'));
    await page.setViewportSize({ width, height: 1000 });
    await page.addInitScript(({ location, theme }) => {
      localStorage.setItem('tldrastro:selectedLocation', JSON.stringify(location));
      localStorage.setItem('tldrastro:theme', theme);
      localStorage.setItem('tldrastro:dyslexiaFont', 'false');
    }, { location, theme });
    await page.route('**/api/calendar?**', route => route.fulfill({ json: { ok: true, calendar: { month: '2026-09', timeZone: location.timeZone, location, days: [day], events } } }));
    await bundledPublications(page);
    await page.route('**/assets/fallback-content-sky-placement-*.js', async route => {
      await new Promise(resolve => setTimeout(resolve, 300));
      await route.continue();
    });
    await page.addInitScript(() => {
      const observed: string[] = [];
      (window as typeof window & { moonCopyObserved: string[] }).moonCopyObserved = observed;
      new MutationObserver(() => {
        const copy = document.querySelector('[data-guidance-key] p')?.textContent?.trim();
        if (copy && !observed.includes(copy)) observed.push(copy);
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    await page.goto(`/?date=${dateKey}#calendar?view=day&date=${dateKey}`);
    const card = page.getByLabel("Selected lunar day", { exact: true });
    const moon = card.locator("[data-guidance-key]").first();
    const sun = card.getByRole('region', { name: 'Sun in season', exact: true });
    await expect(sun.getByRole('link', { name: /Sun in Virgo at \d+°/ })).toBeVisible({ timeout: 60_000 });
    const sunClause = JSON.parse(readFileSync('apps/web/src/content/skyDailySummaryClauses.json', 'utf8')).sun.virgo;
    await expect(sun).toContainText(sunClause);
    await expect(moon.locator('p').first()).toBeVisible();
    expect(await moon.getAttribute("data-guidance-key")).not.toContain("sky-placement-lived");
    await expect(moon).not.toContainText(placementBody.split(/\n\n/)[0]);
    const firstMoonParagraph = (await moon.locator('p').first().innerText()).trim();
    expect(await page.evaluate(() => (window as typeof window & { moonCopyObserved: string[] }).moonCopyObserved))
      .toEqual([firstMoonParagraph]);
    await expect(moon.getByText(/Moon in Libra at \d+°/)).toHaveCount(0);
    await expect(card.getByRole('region', { name: 'Daily Calendar overview' })).toHaveCount(0);
    await expect(card.locator('mark')).toHaveCount(0);
    await expect(card.getByRole('region', { name: 'Exact today', exact: true })).toHaveCount(0);
    const primaryEvents = events.filter(event => event.primary);
    const extraSkyRequests: string[] = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname === '/api/sky' || url.pathname === '/api/sky-reader') extraSkyRequests.push(url.pathname);
    });
    if (empty) await expect(card.locator('.calendar-stoic-card')).toHaveCount(day.voidOfCourse ? 1 : 0);
    for (const event of primaryEvents) {
      const [from, to] = event.planets;
      const title = new RegExp(`${from}(?: Rx)? ${event.aspect}s ${to}(?: Rx)?`, 'i');
      const trigger = card.locator('.calendar-day-events').getByRole('button', { name: title });
      await expect(trigger).toHaveCount(1);
      await trigger.click();
      const copy = JSON.parse(readFileSync(`packages/astro-knowledge/data/transits/${from.toLowerCase()}-${event.aspect}-${to.toLowerCase()}.json`, 'utf8')).readerCopy;
      await expectSkyAspectBody(page, copy.body);
      await page.getByRole('button', { name: 'Close detail', exact: true }).click();
    }
    expect(extraSkyRequests, 'An event must not reload the selected day’s Sky snapshot').toEqual([]);
    expect(await card.locator('.calendar-sky-card__body').evaluate(el => [...el.querySelectorAll('section')].map(child => child.getAttribute('aria-label') || child.getAttribute('aria-labelledby'))))
      .toEqual(expect.arrayContaining(['Sun in season']));
    const overview = card.locator('.calendar-day-overview');
    const reading = card.locator('.calendar-sky-card__body');
    await expect(reading).toHaveCount(1);
    await expect(reading.locator('[data-guidance-key] p').first()).toBeVisible();
    const surface = (node: Element) => {
      const style = getComputedStyle(node);
      return [style.backgroundColor, style.borderRadius, style.boxShadow];
    };
    expect(await reading.evaluate(surface)).toEqual(await overview.locator(".calendar-sky-card__lockup").evaluate(surface));
    const topBox = (await overview.boundingBox())!;
    const readingBox = (await reading.boundingBox())!;
    if (width >= 1000) {
      expect(readingBox.x - topBox.x - topBox.width).toBeCloseTo(20, 0);
      expect(readingBox.width).toBeCloseTo(2 * topBox.width + 20, 0);
      expect(readingBox.y).toBeCloseTo(topBox.y, 0);
    } else {
      expect(readingBox.x).toBeCloseTo(topBox.x, 0);
      expect(readingBox.width).toBeCloseTo(topBox.width, 0);
      expect(topBox.y - readingBox.y - readingBox.height).toBeCloseTo(12, 0);
    }
    // December 18 owner reference: dashed Check in card under the season on Day.
    const checkIn = overview.locator(".calendar-entry-button");
    await expect(checkIn).toHaveAccessibleName("Check in");
    await expect(checkIn).toHaveAccessibleDescription("Record your mood and sleep for this day");
    await expect(checkIn.locator("strong")).toHaveText("Check in");
    await expect(checkIn.locator("small")).toHaveText("Record your mood and sleep for this day");
    await expect(checkIn).toHaveCSS("border-top-style", "dashed");
    await expect(checkIn).toHaveCSS("background-color", await reading.evaluate(el => getComputedStyle(el).backgroundColor));
    const bounds = await checkIn.evaluate(el => {
      const [star, copy, arrow] = Array.from(el.children, child => child.getBoundingClientRect());
      const card = el.getBoundingClientRect();
      const hint = el.querySelector("small")!;
      return {
        last: el === el.parentElement!.lastElementChild,
        aligned: card.left < star.left && star.right < copy.left && copy.right < arrow.left && arrow.right < card.right,
        fits: hint.scrollWidth <= hint.clientWidth + 1 && hint.scrollHeight <= hint.clientHeight + 1,
        width: card.width, left: card.left
      };
    });
    expect(bounds).toMatchObject({ last: true, aligned: true, fits: true });
    expect(bounds.width).toBeCloseTo(topBox.width, 0);
    expect(bounds.left).toBeCloseTo(topBox.x, 0);
    await expect(checkIn.locator("svg.calendar-checkin-card__star.is-empty")).toBeVisible();
    await expect(checkIn.locator("svg:last-child")).toBeVisible();
    const sunEnd = await sun.locator('p').last().boundingBox();
    const moonStart = await moon.locator('p').first().boundingBox();
    expect(moonStart!.y).toBeGreaterThan(sunEnd!.y);
    const moonParagraphs = moon.locator('p');
    if (await moonParagraphs.count() > 1) {
      const moonNext = await moonParagraphs.nth(1).boundingBox();
      expect(moonStart!.y - sunEnd!.y - sunEnd!.height)
        .toBeCloseTo(moonNext!.y - moonStart!.y - moonStart!.height, 1);
    }
    const typography = (el: Element) => {
      const style = getComputedStyle(el);
      return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.letterSpacing];
    };
    const lead = await sun.locator('p').first().evaluate(typography);
    const body = await moon.locator('p').first().evaluate(typography);
    expect(lead[0]).toBe(body[0]);
    expect(lead[2]).toBe(body[2]);
    expect(parseFloat(lead[1])).toBeGreaterThan(parseFloat(body[1]));
    await expect(overview.locator('.calendar-sky-card__visual svg')).toHaveCount(1);
    expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await card.screenshot({ path: `test-results/calendar-summary-${width}-${theme}${empty ? '-empty' : ''}.png` });
    await sun.getByRole('link').click();
    await expect(page).toHaveURL(new RegExp(`date=${dateKey}#sky/placement/sun/virgo`));
  });
}

test('Calendar and Sky preserve formatted summary lists and placement links', async ({ page }) => {
  test.setTimeout(90_000);
  const dateKey = '2026-09-12';
  const row = { id: 'format-summary', content_key: 'cms/sky-daily-summary/sun/virgo', surface: 'sky', mode: 'card',
    updated_at: '2026-09-12T12:00:00.000Z',
    status: 'LIVE', lane: 'serving', review_state: null, headline: 'QA summary',
    body: 'QA opening.\n\n- **First QA item**\n- *Final QA item*',
    source_snapshot: { contentType: 'mustache-template', contentSystem: 'cms-surface-override', allowedSlots: [] } };
  await page.clock.setFixedTime(new Date(`${dateKey}T16:00:00Z`));
  await page.addInitScript(location => localStorage.setItem('tldrastro:selectedLocation', JSON.stringify(location)), location);
  await bundledPublications(page);
  await page.route('**/api/content-reader', route => route.fulfill({ json: readerResponse([row]) }));
  await page.route('**/content-studio-last-known-good.json', route => route.fulfill({ json: {
    schema: 'content-studio-last-known-good-v2', rowCount: 1, rows: [row], publications: []
  } }));
  await page.route('**/api/calendar?**', route => route.fulfill({ json: { ok: true, calendar: {
    month: '2026-09', timeZone: location.timeZone, location, events: [], days: [{ date: `${dateKey}T16:00:00Z`, dateKey,
      inMonth: true, moonSign: 'Libra', moonSignGlyph: '♎', moonPhase: 'Waxing Crescent', illumination: 4, activeAspects: [], events: [], voidOfCourse: null }]
  } } }));
  for (const route of [`?date=${dateKey}#calendar?view=day&date=${dateKey}`, `?date=${dateKey}#sky`]) {
    await page.goto(`/${route}`);
    const summary = route.includes('#calendar') ? page.getByRole('region', { name: 'Sun in season', exact: true }) : page.getByLabel('Daily sky summary', { exact: true });
    await expect(summary).toContainText('QA opening.', { timeout: 60_000 });
    await expect(summary.locator('ul > li strong')).toHaveText('First QA item');
    await expect(summary.locator('ul > li em')).toHaveText('Final QA item');
    await expect(summary.locator('a[href$="#sky/placement/sun/virgo"]')).toHaveText(/Sun in Virgo at \d+°/);
    await expect(summary.locator('p ul, p ol')).toHaveCount(0);
  }
});

for (const scenario of [
  { width: 390, theme: 'light', zone: 'America/New_York', date: '2026-09-21', wrongDate: '2026-09-22', meta: 'Mon · Sep 21 · 1:14 PM' },
  { width: 1440, theme: 'dark', zone: 'America/New_York', date: '2026-09-21', wrongDate: '2026-09-22', meta: 'Mon · Sep 21 · 1:14 PM' },
  { width: 390, theme: 'dark', zone: 'Asia/Tokyo', date: '2026-09-22', wrongDate: '2026-09-21', meta: 'Tue · Sep 22 · 2:14 AM' }
]) {
  test(`Calendar Moon ingress complete copy and exact date ${scenario.width} ${scenario.zone}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.clock.setFixedTime(new Date('2026-09-21T16:00:00Z'));
    await page.setViewportSize({ width: scenario.width, height: 1000 });
    await page.addInitScript(({ location, scenario }) => {
      localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({ ...location, timeZone: scenario.zone }));
      localStorage.setItem('tldrastro:theme', scenario.theme);
    }, { location, scenario });
    await bundledPublications(page);
    // Calendar facts come through the real API/worker path, with a browser zone
    // independent of the selected location. No synthetic ingress facts are used.
    const preview = 'Once the Moon enters Aquarius, finishing the task may matter less than understanding why the same problem keeps showing up...';
    const expected = 'Once the Moon enters Aquarius, finishing the task may matter less than understanding why the same problem keeps showing up. A little distance can make the pattern easier to see.';
    await page.goto(`/?date=${scenario.date}#calendar?view=day&date=${scenario.date}`);
    const card = page.locator('.calendar-stoic-card').filter({ has: page.getByText('Moon enters Aquarius', { exact: true }) });
    await expect(card).toBeVisible({ timeout: 90_000 });
    await expect(card.locator('.calendar-stoic-card__excerpt')).toHaveText(preview);
    const guidance = page.getByRole('region', { name: 'Moon guidance', exact: true });
    const expand = page.getByRole("button", {name:"Read full daily overview"});
    if (await expand.isVisible()) await expand.click();
    await expect(guidance).toContainText(expected);
    expect((await guidance.innerText()).trim().length).toBeGreaterThan(expected.length);
    await expect(guidance).not.toContainText('before it enters Aquarius tomorrow');
    expect(await card.locator('.calendar-stoic-card__excerpt').evaluate(el => ({
      clipped: el.scrollHeight > el.clientHeight + 1, clamp: getComputedStyle(el).webkitLineClamp
    }))).toEqual({ clipped: false, clamp: 'none' });
    const strip = page.getByRole('region', { name: 'Selected week', exact: true });
    // At 16:00 UTC the Moon is still in Capricorn in both locations.
    const selected = strip.locator(`[data-calendar-date="${scenario.date}"]`);
    await expect(selected.locator('.is-enter .astro-glyph')).toHaveText("♑\uFE0E");
    await expect(selected).toHaveAccessibleName(/Moon in Capricorn.*Moon enters Aquarius/);
    await expect(page.locator('h2.calendar-moon-sign__title')).toHaveText('Capricorn');
    await card.screenshot({ path: `test-results/calendar-moon-ingress-${scenario.width}-${scenario.zone.replace('/', '-')}.png` });
    await card.click();
    const detail = page.locator('.sky-detail-article');
    await expect(detail.locator('#sky-detail-title')).toHaveText('Moon enters Aquarius');
    await expect(detail.locator('.sky-detail-body')).toContainText(expected);
    await expect(detail).toContainText(scenario.zone === 'Asia/Tokyo' ? 'September 22, 2026 at 2:14 AM' : 'September 21, 2026 at 1:14 PM');
    await page.getByRole('button', { name: 'Close detail', exact: true }).click();
    await page.reload();
    await expect(card.locator('.calendar-stoic-card__excerpt')).toHaveText(preview, { timeout: 60_000 });
    await strip.locator(`[data-calendar-date="${scenario.wrongDate}"]`).click();
    await expect(card).toHaveCount(0);
    await page.getByRole('tab', { name: 'Week', exact: true }).click();
    const group = page.locator(`#calendar-day-group-${scenario.date}`);
    await expect(group.getByRole('button', { name: /Moon enters Aquarius/ })).toBeVisible();
    await expect(page.locator(`#calendar-day-group-${scenario.wrongDate}`).getByRole('button', { name: /Moon enters Aquarius/ })).toHaveCount(0);
    await group.getByRole('button', { name: /Moon enters Aquarius/ }).click();
    await expect(detail.locator('#sky-detail-title')).toHaveText('Moon enters Aquarius');
    await expect(detail.locator('.sky-detail-body')).toContainText(expected);
    await expect(detail).toContainText(scenario.zone === 'Asia/Tokyo' ? 'September 22, 2026 at 2:14 AM' : 'September 21, 2026 at 1:14 PM');
    await page.getByRole('button', { name: 'Close detail', exact: true }).click();
    await page.getByRole('tab', { name: 'Month', exact: true }).click();
    const monthDay = page.locator(`.lunar-calendar-day[data-calendar-date="${scenario.date}"]`);
    // Returning to the selected date at the same instant keeps the pre-ingress sign.
    await expect(monthDay.locator('.is-enter .astro-glyph')).toHaveText("♑\uFE0E", { timeout: 60_000 });
    await monthDay.click();
    await expect(card.locator('.calendar-stoic-card__excerpt')).toHaveText(expected);
    await page.clock.setFixedTime(new Date('2026-09-21T18:00:00Z'));
    await page.goto(`/?date=${scenario.date}#calendar?view=day&date=${scenario.date}`);
    await page.reload();
    await expect(selected.locator('.is-enter .astro-glyph')).toHaveText("♒\uFE0E", { timeout: 60_000 });
    await expect(page.locator('h2.calendar-moon-sign__title')).toHaveText('Aquarius');
    await card.click();
    await expect(detail.locator('#sky-detail-title')).toHaveText('Moon enters Aquarius');
    await expect(detail.locator('.sky-detail-body')).toContainText(expected);
    await expect(detail).toContainText(scenario.zone === 'Asia/Tokyo' ? 'September 22, 2026 at 2:14 AM' : 'September 21, 2026 at 1:14 PM');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

for (const scenario of [
  { date: '2026-10-27', nextDate: '2026-10-28', sign: 'Taurus', glyph: '♉', nextSign: 'Gemini', nextGlyph: '♊' },
  { date: '2026-10-29', nextDate: '2026-10-30', sign: 'Gemini', glyph: '♊', nextSign: 'Cancer', nextGlyph: '♋' }
]) for (const width of [390, 1440]) for (const theme of ['light', 'dark'] as const) {
  test(`Calendar keeps Moon-sign details before a late sign change ${scenario.sign} ${width} ${theme}`, async ({ page }) => {
    test.setTimeout(120_000);
    const dateKey = scenario.date;
    const record = JSON.parse(readFileSync('apps/web/src/content/fallbackArchitectureV3/source-rows/transit-synastry-rows-v1.json', 'utf8'))
      .authoredCards.find((row: any) => row.contentKey === `authored/calendar-weekly-moon/${scenario.sign.toLowerCase()}`);
    const transitionKey = 'authored/calendar-moon-context/lateIngress';
    const transitionBody = 'The emotional tone shifts overnight as the Moon changes signs, so you will likely feel the difference by tomorrow.';
    const event = { id: 'qa-late-moon-ingress', type: 'ingress', planet: 'Moon', fromSign: scenario.sign, toSign: scenario.nextSign, sign: scenario.nextSign,
      title: `Moon enters ${scenario.nextSign}`, startsAt: `${scenario.nextDate}T01:10:00Z`, dateKey, glyph: '', primary: false };
    const day = { date: `${dateKey}T16:00:00Z`, dateKey, inMonth: true, moonSign: scenario.sign, moonSignGlyph: scenario.glyph,
      moonPhase: 'Waning Gibbous', illumination: 97, activeAspects: [], events: [event] };
    const nextDay = { ...day, date: `${scenario.nextDate}T16:00:00Z`, dateKey: scenario.nextDate, moonSign: scenario.nextSign, moonSignGlyph: scenario.nextGlyph, illumination: 94, events: [] };
    await page.clock.setFixedTime(new Date(`${dateKey}T13:44:00Z`));
    await page.setViewportSize({ width, height: 1000 });
    await page.addInitScript(({ location, theme }) => {
      localStorage.setItem('tldrastro:selectedLocation', JSON.stringify(location));
      localStorage.setItem('tldrastro:theme', theme);
    }, { location, theme });
    await bundledPublications(page);
    await page.route('**/api/calendar?**', route => route.fulfill({ json: { ok: true,
      calendar: { month: '2026-10', timeZone: location.timeZone, location, days: [day, nextDay], events: [event] } } }));
    const rows = [record, { contentKey: transitionKey, content_role: 'full_copy', review_status: 'approved_reuse', body: transitionBody }]
      .map((source: any, index: number) => ({ id: `qa-moon-detail-${index}`, content_key: source.contentKey, updated_at: '2026-10-27T12:00:00Z', status: 'LIVE', lane: 'serving', review_state: null,
        surface: 'sky', mode: 'in_depth', event_type: 'fallback-hook', provider: 'tldrastro-fallback-architecture-v3', body: source.body,
        sections: { packageRecord: source }, source_snapshot: { sourcePackage: 'tldrastro-fallback-architecture-v3', content_role: 'full_copy', review_status: 'approved_reuse' } }));
    await page.route('**/api/content-reader', route => {
      const keys = new Set(route.request().postDataJSON().keys ?? []);
      return route.fulfill({ json: readerResponse(rows.filter(row => keys.has(row.content_key))) });
    });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`/?date=${dateKey}#calendar?view=day&date=${dateKey}`);
    const guidance = page.getByRole('region', { name: 'Moon guidance', exact: true });
    for (let load = 0; load < 2; load++) {
      await expect(guidance).toContainText("The Moon stays in " + scenario.sign + " for most of today and enters " + scenario.nextSign + " at 9:10 PM EDT.", { timeout: 60_000 });
      const expand = page.getByRole("button", {name:"Read full daily overview"});
      if (await expand.isVisible()) await expand.click();
      await expect(guidance).toContainText(transitionBody);
      await expect(guidance).not.toContainText(record.body);
      await expect(page.locator('.calendar-day-overview .calendar-sky-card__lockup h2')).toHaveText([
        scenario.date === "2026-10-27" ? "Full Moon" : "Waning Gibbous", scenario.sign
      ]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      if (load === 0) await page.reload();
    }
    expect(errors).toEqual([]);
    await page.getByLabel('Selected lunar day', { exact: true }).screenshot({ path: `test-results/calendar-moon-sign-before-transition-${scenario.sign}-${width}-${theme}.png` });
  });
}
