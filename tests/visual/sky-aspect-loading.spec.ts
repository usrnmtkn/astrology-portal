import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import skyHandler from '../../api/sky';
import { defaultLocation } from '../../apps/web/src/services/ephemeris';
import { bundledSkyPublications } from '../helpers/bundled-publications';
import { readerResponse } from '../helpers/reader-response';
import { expectSkyAspectBody } from '../helpers/sky-aspect-reading';

const key = 'sky.aspect.moon.opposition.neptune';
const hash = '#sky/aspect/moon/opposition/neptune/at/2026-12-30T05%3A30%3A48.999Z';
const snapshot = JSON.parse(readFileSync('apps/web/public/content-studio-last-known-good.json', 'utf8'));
const row = snapshot.rows.find((r: { content_key: string }) => r.content_key === key);
const publication = snapshot.publications.find((r: { content_key: string }) => r.content_key === key);

async function setup(page: Page, width: number, theme: 'light' | 'dark', pin = publication) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
  await page.clock.setFixedTime(new Date('2026-12-30T16:00:00Z'));
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
  await page.addInitScript(({ theme, location, publication }) => {
    localStorage.setItem('tldrastro:theme', theme);
    localStorage.setItem('tldrastro:selectedLocation', JSON.stringify(location));
    localStorage.setItem('tldrastro:content-publications:v1', JSON.stringify([publication]));
    const nativeWorker = window.Worker;
    const state = window as typeof window & { eventSnapshots: number };
    state.eventSnapshots = 0;
    window.Worker = class extends nativeWorker {
      postMessage(message: { kind: string; date?: string }, options?: StructuredSerializeOptions | Transferable[]) {
        if (message.kind === 'sky' && message.date === '2026-12-30T05:30:48.999Z') {
          state.eventSnapshots++;
        }
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  }, { theme, location: defaultLocation, publication: pin });
  await bundledSkyPublications(page);
  const calculations: string[] = [];
  await page.route('**/api/sky?**', async route => {
    const url = new URL(route.request().url());
    calculations.push(url.searchParams.get('detail')!);
    const res = { statusCode: 200, body: '', setHeader() {}, end(value: string) { this.body = value; } };
    await skyHandler({ method: 'GET', url: url.href } as IncomingMessage, res as unknown as ServerResponse);
    await route.fulfill({ status: res.statusCode, contentType: 'application/json', body: res.body });
  });
  return calculations;
}

for (const width of [390, 1440]) for (const theme of ['light', 'dark'] as const) {
  test(`Sky summary aspect shows progress through a delayed reading ${width} ${theme}`, async ({ page }) => {
    test.setTimeout(90_000);
    const calculations = await setup(page, width, theme);
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let reads = 0;
    await page.route('**/api/content-reader', async route => {
      if (!route.request().postDataJSON().keys?.includes(key)) return route.fallback();
      reads++;
      await gate;
      await route.fulfill({ json: readerResponse([row], [publication]) });
    });
    await page.goto('/#sky');
    const link = page.locator(`.sky-daily-summary__link[href="${hash}"]`);
    await expect(link).toBeVisible({ timeout: 45_000 });
    const article = page.locator('.sky-detail-article');
    const paragraph = article.locator('.sky-detail-body section p').first();
    const started = Date.now();
    let released = 0;
    try {
      await link.click();
      await expect(article.locator('#sky-detail-title')).toBeVisible();
      await expect(article).toHaveAttribute('aria-busy', 'true');
      await expect(article.getByRole('status')).toBeVisible();
      await expect(article.locator('.loading-lines .card-skeleton-bar')).toHaveCount(5);
      await expect(article.locator('.loading-lines')).toBeInViewport();
      await expect.poll(() => reads).toBeGreaterThan(0);
      await expect(page.locator('html')).not.toHaveAttribute('data-page-transition', 'active');
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `test-results/sky-aspect-${width}-${theme}-pending.png`, animations: 'disabled' });
    } finally { released = Date.now(); release(); }
    await expect(paragraph).toBeVisible();
    const appeared = Date.now();
    await expectSkyAspectBody(page, row.body);
    await expect(article).toHaveAttribute('aria-busy', 'false');
    await expect(article.locator('.loading-lines')).toHaveCount(0);
    await expect(article.locator('.sky-aspect-mechanics')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `test-results/sky-aspect-${width}-${theme}-ready.png`, animations: 'disabled', fullPage: true });
    console.log({ width, theme, reads, calculations, elapsedMs: Date.now() - started, afterReleaseMs: appeared - released });
    expect(reads).toBe(1);
    expect(calculations).toEqual(['placements']);
    const eventSnapshots = () => page.evaluate(() => (window as typeof window & { eventSnapshots: number }).eventSnapshots);
    expect(await eventSnapshots()).toBe(1);
    const reading = await paragraph.innerText();
    await page.goBack();
    await expect(link).toBeVisible();
    await link.click();
    await expect(paragraph).toHaveText(reading);
    await expect(article.locator('.loading-lines')).toHaveCount(0);
    await expect(article.locator('.sky-aspect-mechanics')).toBeVisible();
    expect(await eventSnapshots()).toBe(1);
    await page.reload();
    await expect(paragraph).toHaveText(reading);
    await expectSkyAspectBody(page, row.body);
  });
}

test('A failed aspect read retries in the same card', async ({ page }) => {
  test.setTimeout(90_000);
  await setup(page, 390, 'dark');
  let offline = true;
  await page.route('**/api/content-reader', route => {
    if (!route.request().postDataJSON().keys?.includes(key)) return route.fallback();
    return offline ? route.fulfill({ status: 500, json: {} })
      : route.fulfill({ json: readerResponse([row], [publication]) });
  });
  await page.goto('/#sky');
  await page.locator(`.sky-daily-summary__link[href="${hash}"]`).click({ timeout: 45_000 });
  const article = page.locator('.sky-detail-article');
  await expect(article.getByRole('alert')).toBeVisible();
  await expect(article).toHaveAttribute('aria-busy', 'false');
  await expect(article.locator('.loading-lines')).toHaveCount(0);
  offline = false;
  await article.locator('.load-error__retry').click();
  await expectSkyAspectBody(page, row.body);
  await expect(article.getByRole('alert')).toHaveCount(0);
});

test('A retired reading settles on the calculated facts without a perpetual loader', async ({ page }) => {
  test.setTimeout(90_000);
  await setup(page, 1440, 'light', { ...publication, state: 'retired' });
  await page.goto('/#sky');
  await page.locator(`.sky-daily-summary__link[href="${hash}"]`).click({ timeout: 45_000 });
  const article = page.locator('.sky-detail-article');
  await expect(article.locator('.sky-aspect-mechanics')).toBeVisible();
  await expect(article).toHaveAttribute('aria-busy', 'false');
  await expect(article.locator('section p, .loading-lines, [role=alert]')).toHaveCount(0);
});

test('A late response cannot replace the next aspect after Back', async ({ page }) => {
  test.setTimeout(90_000);
  await setup(page, 390, 'light');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let requested = false;
  await page.route('**/api/content-reader', async route => {
    if (!route.request().postDataJSON().keys?.includes(key)) return route.fallback();
    requested = true;
    await gate;
    await route.fulfill({ json: readerResponse([row], [publication]) });
  });
  await page.goto('/#sky');
  try {
    await page.locator(`.sky-daily-summary__link[href="${hash}"]`).click({ timeout: 45_000 });
    await expect.poll(() => requested).toBe(true);
    await expect(page.locator('.sky-detail-article .loading-lines')).toBeVisible();
    await page.goBack();
    await page.locator('.sky-daily-summary__link[href*="sky/aspect/moon/trine/pluto/at/"]').click();
    await expect(page.locator('#sky-detail-title')).toHaveText(/Pluto/);
  } finally { release(); }
  await expect(page.locator('.sky-aspect-mechanics')).toBeVisible();
  await expect(page.locator('#sky-detail-title')).toHaveText(/Pluto/);
  await expect(page.locator('.sky-detail-body section p').first()).toBeVisible();
});
