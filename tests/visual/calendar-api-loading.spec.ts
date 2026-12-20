import { expect, test } from '@playwright/test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import calendarHandler from '../../api/calendar';
import skyHandler from '../../api/sky';
import { bundledPublications } from '../helpers/bundled-publications';
import { readerResponse } from '../helpers/reader-response';

for (const width of [390, 1440]) for (const theme of ['light', 'dark'] as const) {
  test(`Calendar route retains a styled loader before its stylesheet arrives ${width} ${theme}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 1000 });
    await page.clock.setFixedTime(new Date('2026-10-02T16:00:00Z'));
    await page.emulateMedia({ colorScheme: theme });
    await page.addInitScript(theme => {
      localStorage.setItem('tldrastro:theme', theme);
      localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({ label: 'Synthetic New York', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York' }));
    }, theme);
    await bundledPublications(page);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/\/api\/(calendar|sky)\?/, async route => {
      const url = new URL(route.request().url());
      const recorder = { statusCode: 200, body: '', setHeader() {}, end(body: string) { this.body = body; } };
      await (url.pathname === '/api/calendar' ? calendarHandler : skyHandler)(
        { method: 'GET', url: url.href } as IncomingMessage, recorder as unknown as ServerResponse);
      await route.fulfill({ status: recorder.statusCode, contentType: 'application/json', body: recorder.body });
    });
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    let held = false;
    await page.route(/\/assets\/CalendarRoute-[^/]+\.css(?:\?|$)/, async route => {
      held = true; await gate; await route.continue();
    });
    try {
      await page.goto('/?date=2026-10-02#calendar?view=day&date=2026-10-02', { waitUntil: 'domcontentloaded' });
      await expect.poll(() => held).toBe(true);
      const loader = page.locator('.app-loading[aria-label="Loading calendar…"]');
      await expect(loader).toBeVisible();
      expect(await loader.evaluate(el => getComputedStyle(el).display)).toBe('grid');
      // Calendar cards depend on the held stylesheet and must not paint unstyled.
      await expect(page.locator('.calendar-day-panel')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/calendar-route-loader-${width}-${theme}.png` });
      release();
      const day = page.getByLabel('Selected lunar day', { exact: true });
      await expect(day.locator('.calendar-sky-card__body')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
      await expect(day.getByRole('button', { name: 'Mercury squares Mars', exact: true })).toBeVisible();
      expect(errors).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    } finally { release(); }
  });
}

for (const offlineRange of [false, true]) test(`Calendar loads complete facts with ${offlineRange ? 'local range recovery' : 'no calculation-engine download'}`, async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({width: 390, height: 844});
  await page.clock.setFixedTime(new Date('2026-10-02T16:00:00Z'));
  await bundledPublications(page);
  await page.addInitScript(() => localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({
    label: 'Synthetic New York', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York'
  })));
  const requests: URL[] = [], errors: string[] = [], overlays: any[] = [];
  page.on('request', request => {
    const url = new URL(request.url()); requests.push(url);
    if (url.pathname === '/api/content-reader') {
      const body = request.postDataJSON(); if (body.provider && !body.latestVersion) overlays.push(body);
    }
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/\/api\/(calendar|sky)\?/, async route => {
    const url = new URL(route.request().url());
    if (offlineRange && url.searchParams.get('mode') === 'range') {
      await route.fulfill({status: 503, json: {ok: false, error: 'Synthetic outage'}}); return;
    }
    // Both cold week and season requests can exceed the former 2.5s cutoff.
    // Healthy responses must finish without launching the local engine.
    if (url.pathname === '/api/calendar' && (!offlineRange || url.searchParams.get('mode') === 'range')) {
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
    const recorder = {statusCode: 200, body: '', setHeader() {}, end(body: string) {this.body = body;}};
    const handler = url.pathname === '/api/calendar' ? calendarHandler : skyHandler;
    await handler({method: 'GET', url: url.href} as IncomingMessage, recorder as unknown as ServerResponse);
    await route.fulfill({status: recorder.statusCode, contentType: 'application/json', body: recorder.body});
  });
  const rangeResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/calendar' && url.searchParams.get('mode') === 'range';
  });
  await page.goto('/?date=2026-10-02#calendar?view=day&date=2026-10-02');
  const day = page.getByLabel('Selected lunar day');
  await expect(day.locator('.calendar-sky-card__body')).toHaveAttribute('aria-busy', 'false', {timeout: 60_000});
  await expect(day.getByRole('button', {name: 'Mercury squares Mars', exact: true})).toBeVisible();
  // The September 10 New Moon in New York starts the cycle for October 2.
  await expect(day.locator('.calendar-sky-card__meta')).toContainText(/\bLunar day 23\b/);
  await expect.poll(() => requests.filter(url => url.pathname === '/api/calendar' && url.searchParams.get('mode') === 'range').length).toBeGreaterThan(0);
  expect((await rangeResponse).status()).toBe(offlineRange ? 503 : 200);
  if (offlineRange) await expect.poll(() => requests.some(url => url.pathname.endsWith('swisseph.data'))).toBe(true);
  // Let all seasonal work settle before assessing hidden downloads or errors.
  await expect(page.locator('.calendar-season-pill').first()).toContainText('Libra season');
  await page.waitForTimeout(1500);
  expect(requests.some(url => url.pathname.startsWith('/wasm/'))).toBe(offlineRange);
  expect(overlays.length).toBeGreaterThan(0);
  expect(overlays.every(body => body.scope === 'sky')).toBe(true);
  expect(requests.some(url => /fallback-content-calendar-/.test(url.pathname))).toBe(true);
  expect(requests.filter(url => /fallback-content-(?:deferred-core|transit|shared-placement|sky-placement-houses)-/.test(url.pathname))).toEqual([]);
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({path: `test-results/calendar-api-${offlineRange ? 'recovery' : 'healthy'}.png`, fullPage: true});
});

for (const scenario of [
  { date: '2026-12-17', timeZone: 'America/New_York', latitude: 43.07, longitude: -70.76, noon: '17:00:00.000Z', sun: 'Sagittarius', offline: false, dated: true },
  { date: '2026-10-09', timeZone: 'America/New_York', latitude: 40.7128, longitude: -74.006, noon: '16:00:00.000Z', sun: 'Libra', offline: false },
  { date: '2026-11-01', timeZone: 'America/New_York', latitude: 40.7128, longitude: -74.006, noon: '17:00:00.000Z', sun: 'Scorpio', offline: false },
  { date: '2026-03-08', timeZone: 'Asia/Tokyo', latitude: 35.6762, longitude: 139.6503, noon: '03:00:00.000Z', sun: 'Pisces', offline: false },
  { date: '2026-10-09', timeZone: 'America/New_York', latitude: 40.7128, longitude: -74.006, noon: '16:00:00.000Z', sun: 'Libra', offline: true }
]) test(`Published Calendar passage uses ${scenario.offline ? 'offline recovery' : 'API facts'} on ${scenario.date} in ${scenario.timeZone}`, async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date(`${scenario.date}T12:00:00Z`));
  await bundledPublications(page);
  await page.addInitScript(location => localStorage.setItem('tldrastro:selectedLocation', JSON.stringify(location)), {
    label: 'Synthetic passage location', latitude: scenario.latitude, longitude: scenario.longitude, timeZone: scenario.timeZone
  });
  const row = { id: 'qa-published-passage', content_key: scenario.dated
    ? 'calendar-passage/daily/' + scenario.date + '/' + encodeURIComponent(scenario.timeZone) : 'calendar-passage/daily/shared',
    body: 'Synthetic passage under {{sunSign}}.\n\nSecond sentence. Third sentence. Fourth sentence. Fifth sentence.\n\nComplete synthetic ending.', status: 'LIVE', lane: 'serving',
    review_state: null, surface: 'sky', mode: 'in_depth', provider: 'manual', updated_at: '2026-01-01T00:00:00Z' };
  await page.route('**/api/content-reader', route => {
    const query = route.request().postDataJSON();
    const seasonKey = 'article/manual/sagittarius-season-2026';
    if (scenario.dated && query.keys?.includes(seasonKey)) {
      return route.fulfill({ json: readerResponse([{ ...row, content_key: seasonKey, id: 'qa-season-article',
        mode: 'article', headline: 'Season article fixture',
        body: '## Opening heading\n\nFirst sentence. Second sentence. Third sentence.\n\nComplete season ending.' }]) });
    }
    const matches = (!query.keys || query.keys.includes(row.content_key)) && (!query.ids || query.ids.includes(row.id))
      && (!query.prefix || row.content_key.startsWith(query.prefix)) && (!query.provider || query.provider === row.provider);
    return route.fulfill({ json: readerResponse(matches ? [row] : []) });
  });
  const requests: URL[] = [], errors: string[] = [];
  page.on('request', request => requests.push(new URL(request.url())));
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/\/api\/(calendar|sky)\?/, async route => {
    const url = new URL(route.request().url());
    if (scenario.offline && url.pathname === '/api/sky' && url.searchParams.get('detail') === 'core') {
      return route.fulfill({ status: 503, json: { ok: false, error: 'Synthetic passage API outage' } });
    }
    const recorder = { statusCode: 200, body: '', setHeader() {}, end(body: string) { this.body = body; } };
    const handler = url.pathname === '/api/calendar' ? calendarHandler : skyHandler;
    await handler({ method: 'GET', url: url.href } as IncomingMessage, recorder as unknown as ServerResponse);
    return route.fulfill({ status: recorder.statusCode, contentType: 'application/json', body: recorder.body });
  });
  await page.goto(`/?date=${scenario.date}#calendar?view=day&date=${scenario.date}`);
  const day = page.getByLabel('Selected lunar day', { exact: true });
  await expect(day).toContainText(`Synthetic passage under ${scenario.sun}.`, { timeout: 60_000 });
  await expect(day).toContainText('Fifth sentence.');
  if (scenario.dated) {
    const lead = day.getByText('Synthetic passage under Sagittarius.', { exact: true });
    const ending = day.getByText('Complete synthetic ending.', { exact: true });
    await expect(lead).toBeInViewport();
    await expect(ending).toBeHidden();
    await expect(day.locator('.calendar-sky-card__element')).toHaveCount(0);
    const button = day.getByRole('button', { name: 'Read full daily overview' });
    await button.click();
    await expect(ending).toBeVisible();
    await day.getByRole('button', { name: 'Collapse daily overview' }).press('Enter');
    await expect(ending).toBeHidden();
    const phase = day.locator('.calendar-day-overview .calendar-sky-card__lockup');
    const preview = phase.locator('.calendar-phase-preview');
    await expect(preview).toContainText('waxing square');
    await expect(phase.locator('.calendar-sky-card__title')).toHaveText('First Quarter');
    await expect(phase.locator('.calendar-moon-sign__title')).toHaveText('Pisces');
    await expect(phase.locator('.calendar-moon-sign__body')).toContainText('Moon in Pisces');
    // At 7 AM local the Moon is still in Pisces, even though it enters
    // Aries later on the selected date.
    await expect(page.locator('.lunar-week-day.is-selected')).toHaveAccessibleName(/Moon in Pisces/);
    await expect(page.locator('.lunar-week-day.is-selected .lunar-week-day__sign')).toContainText('♓');
    await expect(preview).not.toContainText("Working with your Sagittarius New Moon intention");
    // The exact quarter takes precedence over the 55% daily estimate.
    const disc = phase.locator('.calendar-sky-card__visual path');
    await expect(disc).toHaveAttribute('d', 'M12 2A10 10 0 0 1 12 22Z');
    await expect(disc).not.toHaveAttribute('transform', /scale/);
    const open = phase.getByRole('button', { name: 'Read First Quarter Moon in Pisces' });
    await expect(open.locator('svg')).toBeVisible();
    await open.press('Enter');
    const detail = page.getByRole('dialog', { name: 'First Quarter Moon in Pisces' });
    await expect(detail.locator('h2')).toHaveText(['First Quarter', 'Pisces']);
    await expect(detail).toContainText('Moon in Pisces square Sun in Sagittarius');
    await expect(detail).toContainText('Dec 17');
    await expect(detail).toContainText('into the lunar cycle');
    await expect(detail).not.toContainText(/(?:Previous|Next) ·|Full Moon in Cancer|Dec 23/);
    await page.keyboard.press('Escape');
    await expect(detail).toHaveCount(0);
    await expect(preview).toBeVisible();
  }
  const cores = requests.filter(url => url.pathname === '/api/sky' && url.searchParams.get('detail') === 'core');
  expect(cores).toHaveLength(7);
  expect(new Set(cores.map(url => url.searchParams.get('at'))).size).toBe(7);
  expect(cores.every(url => url.searchParams.get('at')?.endsWith(scenario.noon)
    && url.searchParams.get('timeZone') === scenario.timeZone)).toBe(true);
  expect(requests.some(url => url.pathname.startsWith('/wasm/'))).toBe(scenario.offline);
  await page.reload();
  await expect(day).toContainText(`Synthetic passage under ${scenario.sun}.`, { timeout: 60_000 });
  await day.getByRole("button", { name: "Read full daily overview" }).click();
  await expect(day).toContainText('Complete synthetic ending.');
  expect(requests.some(url => url.pathname.startsWith('/wasm/'))).toBe(scenario.offline);
  const season = day.locator('.calendar-day-overview .calendar-season-pill');
  if (scenario.dated) {
    await expect(season).toHaveAttribute('href', '/#articles/article%2Fmanual%2Fsagittarius-season-2026');
    await expect(season.locator('.calendar-season-preview')).toHaveText('First sentence. Second sentence.');
    await season.press('Enter');
    await expect(page.locator('h1.article-title')).toHaveText('Season article fixture');
    await expect(page.locator('.learn-article-body')).toContainText('First sentence. Second sentence. Third sentence.');
    await expect(page.locator('.learn-article-body')).toContainText('Complete season ending.');
  } else {
    await expect(season.locator('.calendar-season-preview')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

for (const width of [390, 1440]) test(`Calendar reveals downstream actions with the complete reading at ${width}px`, async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width, height: 1000 });
  await page.clock.setFixedTime(new Date('2026-10-02T16:00:00Z'));
  await bundledPublications(page);
  await page.addInitScript(() => localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({
    label: 'Synthetic New York', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York'
  })));
  await page.route(/\/api\/(calendar|sky)\?/, async route => {
    const url = new URL(route.request().url());
    const response = { statusCode: 200, body: '', setHeader() {}, end(body: string) { this.body = body; } };
    await (url.pathname === '/api/calendar' ? calendarHandler : skyHandler)(
      { method: 'GET', url: url.href } as IncomingMessage, response as unknown as ServerResponse);
    await route.fulfill({ status: response.statusCode, contentType: 'application/json', body: response.body });
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/assets\/fallback-content-calendar-[^/]+\.js$/, async route => { await gate; await route.continue(); });
  try {
    await page.goto('/?date=2026-10-02#calendar?view=day&date=2026-10-02', { waitUntil: 'domcontentloaded' });
    const day = page.getByLabel('Selected lunar day', { exact: true });
    await expect(day.locator('.calendar-sky-card__body')).toHaveAttribute('aria-busy', 'true');
    await expect(day.locator('.calendar-entry-button, .calendar-day-events, .calendar-season-transits')).toHaveCount(0);
    release();
    await expect(day.locator('.calendar-sky-card__body')).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 });
    await expect(day.getByRole('button', { name: "Check in", exact: true })).toBeVisible();
    await expect(day.getByRole('button', { name: 'Mercury squares Mars', exact: true })).toBeVisible();
    await day.getByRole('button', { name: "Check in", exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  } finally { release(); }
});

test('Direct Calendar starts both modules while App is pending and keeps the base styles first', async ({ page }) => {
  await bundledPublications(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const requested = new Set<string>();
  page.on('request', request => {
    const match = new URL(request.url()).pathname.match(/^\/assets\/(App|CalendarRoute|LunarCalendar)-[^/]+\.js$/);
    if (match) requested.add(match[1]);
  });
  await page.route(/\/assets\/App-[^/]+\.js(?:\?|$)/, async route => {
    await held;
    await route.continue();
  });
  try {
    await page.goto('/#calendar?view=day', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => [...requested].sort()).toEqual(['App', 'CalendarRoute', 'LunarCalendar']);
  } finally {
    release();
  }
  await expect(page.getByRole('region', { name: 'Lunar calendar', exact: true })).toBeVisible();
  const styles = await page.locator('link[rel="stylesheet"]').evaluateAll(links =>
    links.map(link => new URL((link as HTMLLinkElement).href).pathname));
  const base = styles.findIndex(path => path.startsWith('/assets/styles-'));
  expect(base).toBeGreaterThanOrEqual(0);
  expect(styles.findIndex(path => path.startsWith('/assets/CalendarRoute-'))).toBeGreaterThan(base);
  expect(styles.findIndex(path => path.startsWith('/assets/lunar-calendar-'))).toBeGreaterThan(base);
});

test('A continuing Moon phase shows the published opening and current sky without adjacent phase rows', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.setFixedTime(new Date('2026-12-19T16:10:00Z'));
  await page.addInitScript(() => {
    localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({
      label: 'Synthetic New York', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York'
    }));
  });
  await bundledPublications(page);
  const key = 'cms/calendar-day/phase/waxing-gibbous';
  const signKey = 'cms/calendar-day/moon/aries';
  const signText = 'Separate transiting sign reading.';
  const opening = 'First phase sentence. Second phase sentence.';
  const ending = 'Extended phase reading.';
  await page.route('**/api/content-reader', route => {
    const query = route.request().postDataJSON();
    const rows = [key, signKey].filter(k => query.keys?.includes(k)).map(k => ({
      id: 'qa-' + k, content_key: k, body: k === key ? opening + '\n\n' + ending : signText,
      status: 'LIVE', lane: 'serving', review_state: null, surface: 'sky',
      mode: 'in_depth', provider: 'manual', updated_at: '2026-01-01T00:00:00Z'
    }));
    return route.fulfill({ json: readerResponse(rows) });
  });
  await page.goto('/?date=2026-12-19#calendar?view=day&date=2026-12-19');
  const card = page.locator('.calendar-day-overview .calendar-sky-card__lockup');
  await expect(card.locator('.calendar-phase-preview')).toHaveText(opening, { timeout: 60_000 });
  await expect(card.locator('.calendar-kind-label')).toHaveText(['Moon Phase', 'Moon Sign']);
  await expect(card.locator('h2')).toHaveText(['Waxing Gibbous', 'Aries']);
  await expect(card.locator('.calendar-moon-sign__body')).toHaveText(signText);
  await expect(card.locator('.calendar-moon-sign .astro-glyph')).toHaveText('♈\uFE0E');
  await card.getByRole('button', { name: 'Read Waxing Gibbous Moon in Aries' }).click();
  const detail = page.getByRole('dialog', { name: 'Waxing Gibbous Moon in Aries' });
  await expect(detail).toContainText(opening);
  await expect(detail).toContainText(ending);
  await expect(detail.locator('h2')).toHaveText(['Waxing Gibbous', 'Aries']);
  await expect(detail.locator('section').last()).toContainText(signText);
  await expect(detail).toContainText('Dec 19, 11:10 AM · Sun in Sagittarius · Moon in Aries');
  await expect(detail).not.toContainText(/(?:Previous|Next) ·/);
});

test('The 78% waxing Moon shows the gibbous reading after the Aries to Taurus ingress', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.setFixedTime(new Date('2026-12-19T23:21:00Z'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({
    label: 'Synthetic New York', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York'
  })));
  await bundledPublications(page);
  await page.goto('/?date=2026-12-19#calendar?view=day&date=2026-12-19');
  const card = page.locator('.calendar-day-overview .calendar-sky-card__lockup');
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expect(card.locator('h2')).toHaveText(['Waxing Gibbous', 'Taurus'], { timeout: 60_000 });
    await expect(card.locator('.calendar-sky-card__meta')).toContainText('78% lit');
    await expect(card.locator('.calendar-phase-preview')).toContainText('As the Moon waxes toward her opposition');
    await expect(page.locator('.lunar-week-day.is-selected')).toHaveAccessibleName(/Waxing Gibbous.*Moon in Taurus/);
    await card.getByRole('button', { name: 'Read Waxing Gibbous Moon in Taurus' }).click();
    const detail = page.getByRole('dialog', { name: 'Waxing Gibbous Moon in Taurus' });
    await expect(detail.locator('h2')).toHaveText(['Waxing Gibbous', 'Taurus']);
    await expect(detail).toContainText('Give yourself time to experiment before the Full Moon.');
    await expect(detail).not.toContainText('First Quarter');
    await page.keyboard.press('Escape');
  }
});
