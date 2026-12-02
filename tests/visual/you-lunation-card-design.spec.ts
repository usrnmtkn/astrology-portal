import { expect, test } from '../helpers/polish-test';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { getAstrodienstSky } from '../../apps/web/src/services/ephemeris';

let script: string;
let links: string;

test.beforeAll(async () => {
  const location = { label: 'New York, NY', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York' };
  const natalSky = await getAstrodienstSky(location, new Date('1990-01-01T17:00:00Z'), { includeDailyEvents: false });
  const result = await build({
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { ProfileView } from './apps/web/src/App';
      import { installContentPublications } from './apps/web/src/content/contentPublicationState';
      const root = createRoot(document.getElementById('root'));
      const natalSky = ${JSON.stringify(natalSky)};
      const location = ${JSON.stringify(location)};
      const h = window.h = { version: 0, date: '2026-11-24', calls: 0, phase: 'Full Moon', pending: [] };
      const body = Array.from({length: 12}, (_, i) => 'Synthetic macro paragraph ' + (i + 1) + ' keeps the complete source wording available for reading.').join('\\n\\n');
      h.body = body;
      window.__weeklyBuild = () => { h.calls++; return new Promise((resolve, reject) => h.pending.push({resolve, reject})); };
      h.resolve = () => {
        const reading = { headline: h.phase + ' for Gemini Rising', body: 'Complete synthetic personal reading opening. The complete personal reading ends here.', source: 'lunation', sourceUnits: ['fixture-' + h.phase], house: 1, driverLabel: h.phase, dayLabel: h.date };
        h.pending.shift().resolve({ status: 'ready', weekStart: h.date, weekEnd: h.date, chip: h.phase, horoscope: reading, aspects: [], macro: { headline: 'Gemini ' + h.phase, body, dayLabel: h.date }, sourceGaps: [] });
      };
      h.publish = () => installContentPublications([{content_key: 'fixture/lunar', state: 'retired', revision: 1, row_id: null, row_updated_at: null, updated_at: '2026-11-24T17:00:00Z'}]);
      let content = new Map();
      h.reloadContent = () => { content = new Map(content); h.render(); };
      h.render = () => root.render(<main className="app-shell"><ProfileView
        onInitialPaint={() => {}} accountId={null} accountRecovery={{}} transitionPage={fn => fn()}
        profile={{ id: 'synthetic-reader', name: 'Fixture Reader', email: '', sun: 'Capricorn', moon: 'Pisces', rising: 'Gemini', currentLocation: (h.location ?? location).label, currentLocationData: h.location ?? location, charts: [{id: 'synthetic-chart', name: 'Fixture Reader', type: 'Birth chart', birthDate: '1990-01-01', birthTime: '12:00 PM', birthCity: location.label, birthLocation: location}] }}
        targetDate={h.date} transitForm={{}} transitItems={[]} currentSky={null} currentSkyLoading={false}
        transitCopyLoading={false} transitCopyError={false} onRetryTransitCopy={() => {}} natalSky={natalSky}
        natalCalculationStatus="ready" natalCalculationError="" natalAspectPatternLoadStatus="idle"
        personalTiming={null} personalTimingGenerated={null} personalTimingGeneratedStatus="idle" personalTimingStatus="idle"
        personalTransitGeneratedContent={content} generatedContent={content} fallbackArchitectureV3Version={h.version}
        transitsDrawn selectedTransitId="" setSelectedTransitId={() => {}} skyGeneratedAt={h.date + 'T17:00:00Z'} onCreateChart={() => {}}
      /></main>);
      h.render();
    ` },
    plugins: [{ name: 'controlled-weekly-assembly', setup(builder) {
      builder.onLoad({ filter: /\/apps\/web\/src\/App\.tsx$/ }, args => ({
        contents: readFileSync(args.path, 'utf8')
          .replace('function ProfileView({', 'export function ProfileView({')
          .replace('const { buildWeeklyHoroscope: build } = await import("./services/weeklyHoroscope");\n  return build(...args);', 'return window.__weeklyBuild(...args);'),
        loader: 'tsx'
      }));
    } }],
    bundle: true, write: false, format: 'esm', jsx: 'automatic', external: ['module'],
    loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
    define: { 'import.meta.env': JSON.stringify({ DEV: false, MODE: 'test' }) }
  });
  script = result.outputFiles[0].text;
  const manifest = JSON.parse(readFileSync(`${process.env.PLAYWRIGHT_DIST_ROOT}/.vite/manifest.json`, 'utf8'));
  const css = new Set<string>([manifest['src/styles.css'].file]);
  const visited = new Set<string>();
  const include = (key: string) => {
    if (visited.has(key)) return;
    visited.add(key);
    for (const dependency of manifest[key].imports ?? []) include(dependency);
    for (const file of manifest[key].css ?? []) css.add(file);
  };
  include('src/features/you/YouPage.tsx');
  links = [...css].map(file => `<link rel="stylesheet" href="/${file}">`).join('');
});

for (const width of [390, 1440]) for (const theme of ['light', 'dark']) {
  test(`moon cards match body tokens and stay mounted during refresh ${width} ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.route('**/__you-lunation', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><html data-theme="${theme}"><head><meta name="viewport" content="width=device-width,initial-scale=1">${links}</head><body><div id="root"></div><script type="module">${script}</script></body></html>` }));
    await page.goto('/__you-lunation#you');
    await page.waitForFunction(() => (window as any).h?.pending.length === 1);
    await page.evaluate(() => (window as any).h.resolve());
    const section = page.locator('.lunation-transit');
    const macro = section.locator('.weekly-horoscope__macro-body');
    const toggle = section.getByRole('button', { name: 'Read more', exact: true });
    await expect(section).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const calls = await page.evaluate(() => (window as any).h.calls);
    await page.evaluate(async () => { (window as any).h.reloadContent(); await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); });
    expect(await page.evaluate(() => (window as any).h.calls)).toBe(calls);
    for (const phase of ['Full Moon', 'New Moon']) {
      if (phase === 'New Moon') {
        await page.evaluate(() => { const h = (window as any).h; h.phase = 'New Moon'; h.date = '2026-12-09'; h.render(); });
        await expect(section).toHaveCount(0);
        await page.waitForFunction(() => (window as any).h.pending.length === 1);
        await page.evaluate(() => (window as any).h.resolve());
      }
      await expect(section.getByRole('heading', { level: 2 })).toHaveText('Gemini ' + phase);
      await expect(section.locator('.updates-aspect-row__title')).toHaveText(phase + ' for Gemini Rising');
      const metrics = await section.evaluate(el => {
        const role = (selector: string, token: string, font = '--font-body', leading = '--leading-body', tracking = '--tracking-body', weight = '--weight-regular') => {
          const node = el.querySelector(selector)!;
          const style = getComputedStyle(node);
          const probe = document.createElement('span');
          probe.style.cssText = 'position:absolute;visibility:hidden;font-family:var(' + font + ');font-size:var(' + token + ');font-weight:var(' + weight + ');line-height:var(' + leading + ');letter-spacing:var(' + tracking + ')';
          el.append(probe);
          const expected = getComputedStyle(probe);
          const values = ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'].map(key => [(style as any)[key], (expected as any)[key]]);
          probe.remove(); return values;
        };
        const macroStyle = getComputedStyle(el.querySelector('.weekly-horoscope__macro')!);
        const personalStyle = getComputedStyle(el.querySelector('.updates-aspect-row')!);
        return {
          macro: role('.weekly-horoscope__macro-body p', '--text-body'),
          personal: role('.updates-aspect-row__description', '--text-body'),
          title: role('.updates-aspect-row__title', '--text-card-title', '--font-display', '--leading-title', '--tracking-title'),
          label: role('.weekly-horoscope__macro > .type-meta', '--type-meta-size', '--font-ui', '--leading-meta', '--tracking-normal'),
          geometry: ['padding', 'borderRadius', 'backgroundColor'].map(key => [(macroStyle as any)[key], (personalStyle as any)[key]]),
          overflow: document.documentElement.scrollWidth > innerWidth
        };
      });
      for (const pair of [...metrics.macro, ...metrics.personal, ...metrics.title, ...metrics.label, ...metrics.geometry]) expect(pair[0]).toBe(pair[1]);
      expect(metrics.overflow).toBe(false);
      expect(await macro.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
      await toggle.click();
      await expect(toggle).toHaveCount(0);
      const less = section.getByRole('button', { name: 'Read less', exact: true });
      await expect(less).toHaveAttribute('aria-expanded', 'true');
      expect(await macro.innerText()).toBe(await page.evaluate(() => (window as any).h.body));
      await page.evaluate(() => {
        const h = (window as any).h;
        h.node = document.querySelector('.lunation-transit');
        h.removals = 0;
        h.observer = new MutationObserver(records => { for (const record of records) for (const node of record.removedNodes) if (node === h.node || node.contains(h.node)) h.removals++; });
        h.observer.observe(document.getElementById('root'), { childList: true, subtree: true });
        h.before = h.node.getBoundingClientRect().height;
        h.version++; h.render();
      });
      await page.waitForFunction(() => (window as any).h.pending.length === 1);
      await expect(less).toHaveAttribute('aria-expanded', 'true');
      expect(await page.evaluate(() => { const h = (window as any).h; return { same: h.node === document.querySelector('.lunation-transit'), removed: h.removals, height: h.node.getBoundingClientRect().height - h.before }; })).toEqual({ same: true, removed: 0, height: 0 });
      await page.evaluate(() => (window as any).h.resolve());
      await expect(less).toHaveAttribute('aria-expanded', 'true');
      await page.evaluate(() => (window as any).h.observer.disconnect());
      await less.click();
      await section.screenshot({ path: `test-results/moon-card-${phase.replace(' ', '-')}-${width}-${theme}.png` });
    }
    // Failed background refresh retains an admitted unchanged result; a changed
    // publication must invalidate it before a replacement can render.
    await page.evaluate(() => { const h = (window as any).h; h.version++; h.render(); });
    await page.waitForFunction(() => (window as any).h.pending.length === 1);
    await page.evaluate(() => (window as any).h.pending.shift().reject(new Error('Synthetic refresh failure')));
    await expect(section).toBeVisible();
    await page.evaluate(() => { const h = (window as any).h; h.publish(); h.version++; h.render(); });
    await expect(section).toHaveCount(0);
    await page.waitForFunction(() => (window as any).h.pending.length === 1);
    await page.evaluate(() => (window as any).h.resolve());
    await expect(section).toBeVisible();
    await page.evaluate(() => {
      const h = (window as any).h;
      h.location = { label: 'Los Angeles, CA', latitude: 34.0522, longitude: -118.2437, timeZone: 'America/Los_Angeles' };
      h.render();
    });
    await expect(section).toHaveCount(0);
    await page.waitForFunction(() => (window as any).h.pending.length === 1);
    await page.evaluate(() => (window as any).h.resolve());
    await expect(section).toBeVisible();
    await section.getByRole('button', { name: /^Open full entry/ }).click();
    await expect(page.locator('.you-transit-article')).toContainText('The complete personal reading ends here.');
  });
}
