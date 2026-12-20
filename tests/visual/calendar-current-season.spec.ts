import { expect, test } from '@playwright/test';
import { bundledPublications } from '../helpers/bundled-publications';
import { calendarSeasonTransitionEndsBridge } from '../../apps/web/src/features/calendar/calendarSeasonTransitionBridge';

const transitionBridge = calendarSeasonTransitionEndsBridge('Virgo', 'Libra');

// The browser crosses UTC midnight during the New York evening ingress.
test.use({ timezoneId: 'UTC' });

const location = { label: 'New York, NY', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York' };
const typography = (element: Element) => {
  const style = getComputedStyle(element);
  return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.letterSpacing,
    style.marginTop, style.marginBottom, style.textTransform, style.textAlign];
};

for (const scenario of [
  { width: 390, theme: 'light', zone: 'America/New_York', date: '2026-09-22', before: '2026-09-22T13:20:00Z', eventTime: '8:05 PM' },
  { width: 1440, theme: 'dark', zone: 'America/New_York', date: '2026-09-22', before: '2026-09-22T13:20:00Z', eventTime: '8:05 PM' },
  { width: 390, theme: 'dark', zone: 'Asia/Tokyo', date: '2026-09-23', before: '2026-09-22T23:30:00Z', eventTime: '9:05 AM' },
  { width: 1440, theme: 'light', zone: 'Asia/Tokyo', date: '2026-09-23', before: '2026-09-22T23:30:00Z', eventTime: '9:05 AM' }
]) {
  test(`Calendar current season agrees with Sun before and after ingress ${scenario.width} ${scenario.zone}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.clock.setFixedTime(new Date(scenario.before));
    await page.setViewportSize({ width: scenario.width, height: 1000 });
    await page.addInitScript(({ location, scenario }) => {
      localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({ ...location, timeZone: scenario.zone }));
      localStorage.setItem('tldrastro:theme', scenario.theme);
      localStorage.setItem('tldrastro:dyslexiaFont', 'false');
      const observed: string[] = [];
      (window as typeof window & { observedSeasons: string[] }).observedSeasons = observed;
      new MutationObserver(() => {
        const label = document.querySelector('.calendar-season-pill')?.textContent?.trim();
        if (label && !observed.includes(label)) observed.push(label);
      }).observe(document, { subtree: true, childList: true, characterData: true });
    }, { location, scenario });
    await bundledPublications(page);
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    // The API/worker calculation path supplies all astronomy; only the remote
    // editorial plane is isolated. The browser zone differs from the selection.
    await page.goto(`/?date=${scenario.date}#calendar?view=day&date=${scenario.date}`);
    const panel = page.getByLabel('Selected lunar day', { exact: true });
    const sun = panel.getByRole('region', { name: 'Sun in season', exact: true });
    const title = panel.locator('.calendar-sky-card__title');
    const badge = page.locator('.calendar-season-pill:visible, .calendar-header-season:visible');
    await expect(sun).toContainText('Sun is in Virgo at 29°', { timeout: 90_000 });
    await expect(sun).toContainText(`The Sun is in Virgo at 29° until ${scenario.zone === 'Asia/Tokyo' ? '9:05 AM GMT+9' : '8:05 PM EDT'} today, when it enters Libra.`);
    await expect(sun).toContainText(transitionBridge);
    await expect(sun.getByRole('link', { name: 'Libra', exact: true })).toHaveAttribute('href', /event=ingress-sun-/);
    await expect(badge).toContainText('Virgo season');
    const season = page.locator('.calendar-season-pill');
    await expect(season).toBeVisible();
    const skyCard = panel.locator('.calendar-day-overview');
    const cardColor = await skyCard.locator(".calendar-sky-card__lockup").evaluate(card => getComputedStyle(card).backgroundColor);
    await expect(season).toHaveCSS('background-color', cardColor);
    await expect(season).toHaveCSS('border-radius', '14px');
    if (scenario.theme === 'light') expect(cardColor).toBe('rgb(255, 255, 255)');
    await expect(season.locator('strong')).toHaveText('Virgo season');
    await expect(season.locator('.astro-glyph')).toHaveText('♍\uFE0E');
    await expect(season.locator('.astro-glyph')).toBeVisible();
    const seasonStyle = await season.evaluate(button => {
      const label = getComputedStyle(button.querySelector('strong')!);
      return {
        labelSize: parseFloat(label.fontSize),
        baseSize: parseFloat(getComputedStyle(button).fontSize),
        height: button.clientHeight,
        overflow: button.scrollWidth > button.clientWidth
      };
    });
    expect(seasonStyle.labelSize).toBeGreaterThan(seasonStyle.baseSize);
    expect(seasonStyle.height).toBeGreaterThanOrEqual(44);
    expect(seasonStyle.overflow).toBe(false);
    await expect(panel.locator('.calendar-sky-card__meta')).toContainText('Virgo season');
    // The season changes in its own row. The lunar heading stays with the Moon.
    // The Moon passes 135° between the two reference instants.
    await expect(title).toHaveText(scenario.zone === 'Asia/Tokyo' ? 'Waxing Gibbous' : 'First Quarter');
    await expect(skyCard.locator('.calendar-phase-open')).toBeVisible();
    await expect(skyCard.locator('.calendar-phase-preview')).toContainText(scenario.zone === 'Asia/Tokyo' ? 'opposition' : 'waxing square');
    await expect(skyCard.locator('.calendar-moon-sign__title')).toHaveText('Aquarius');
    await expect(skyCard.locator('.calendar-moon-sign__body')).toContainText('Moon in Aquarius');
    await skyCard.locator('.calendar-phase-open').click();
    const moonPanel = page.getByRole('dialog', { name: /Moon in Aquarius/ });
    await expect(moonPanel).toContainText('into the lunar cycle');
    await expect(moonPanel).not.toContainText(/(?:Previous|Next) ·/);
    await page.keyboard.press('Escape');
    await expect(moonPanel).toHaveCount(0);
    expect(await page.evaluate(() => (window as typeof window & { observedSeasons: string[] }).observedSeasons.every(value => value.includes('Virgo season')))).toBe(true);
    const beforeTypography = await title.evaluate(typography);
    const beforeHeading = await title.innerText();
    expect(await page.locator('.lunar-calendar-title-row h1').evaluate(element => element.tagName)).toBe('H1');
    expect(await title.evaluate(element => element.tagName)).toBe('H2');
    expect(await title.evaluate(element => Boolean(element.compareDocumentPosition(document.querySelector('.calendar-sky-card__body')!) & Node.DOCUMENT_POSITION_PRECEDING))).toBe(true);
    // Today's upcoming event remains available, with its exact local time.
    const event = panel.locator('.calendar-stoic-card').filter({ has: page.getByText('Sun enters Libra', { exact: true }) });
    await expect(event.locator('time')).toHaveText(scenario.eventTime.replace(" PM", "p").replace(" AM", "a"));
    await expect(event.locator('time')).toHaveAttribute('datetime', /^2026-09-23T00:05:/);
    await skyCard.screenshot({ path: `test-results/season-before-${scenario.width}-${scenario.theme}.png` });
    await page.reload();
    await expect(sun).toContainText('Sun is in Virgo at 29°', { timeout: 60_000 });
    await expect(title).toHaveText(beforeHeading);
    await expect(badge).toContainText('Virgo season');
    // Focus refresh catches up after the user leaves the tab open across ingress.
    await page.clock.setFixedTime(new Date('2026-09-23T00:06:30Z'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(sun).toContainText('Sun is in Libra at 0°', { timeout: 60_000 });
    await expect(sun).toContainText(`The Sun entered Libra at ${scenario.zone === 'Asia/Tokyo' ? '9:05 AM GMT+9' : '8:05 PM EDT'} today, ending Virgo season.`);
    await expect(sun).toContainText(transitionBridge);
    await expect(badge).toContainText('Libra season');
    await expect(season.locator('strong')).toHaveText('Libra season');
    await expect(season.locator('.astro-glyph')).toHaveText('♎\uFE0E');
    await expect(panel.locator('.calendar-sky-card__meta')).toContainText('Libra season');
    await expect(title).toHaveText('Waxing Gibbous');
    await expect(page).toHaveURL(new RegExp(`date=${scenario.date}`));
    expect(await title.evaluate(typography)).toEqual(beforeTypography);
    await skyCard.screenshot({ path: `test-results/season-after-${scenario.width}-${scenario.theme}.png` });
    await page.reload();
    await expect(sun).toContainText('Sun is in Libra at 0°', { timeout: 60_000 });
    await expect(title).toHaveText('Waxing Gibbous');
    await expect(badge).toContainText('Libra season');
    // Switching views preserves the live season while keeping the event date.
    await page.getByRole('tab', { name: 'Week', exact: true }).click();
    await expect(badge).toContainText('Libra season');
    await expect(page.locator(`#calendar-day-group-${scenario.date}`).getByRole('button', { name: /Libra season begins/ })).toBeVisible();
    await page.getByRole('tab', { name: 'Month', exact: true }).click();
    await expect(badge).toContainText('Libra season');
    const monthDay = page.locator(`.lunar-calendar-day[data-calendar-date="${scenario.date}"]`);
    await expect(monthDay.locator('.calendar-kind--season')).toContainText('Libra season', { timeout: 60_000 });
    await monthDay.click();
    await expect(sun).toContainText('Sun is in Libra at 0°');
    await expect(title).toHaveText('Libra Season');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test('Calendar changes Sun season at the ingress while the tab stays open', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2026-09-23T00:04:50Z') });
  await page.addInitScript(value => localStorage.setItem('tldrastro:selectedLocation', JSON.stringify(value)), location);
  await bundledPublications(page);
  await page.goto('/?date=2026-09-22#calendar?view=day&date=2026-09-22');
  const sun = page.getByRole('region', { name: 'Sun in season', exact: true });
  await expect(sun).toContainText('Sun is in Virgo', { timeout: 60_000 });
  await expect(page.locator('.calendar-season-pill')).toContainText('Virgo season');
  await page.clock.fastForward(30_000);
  await expect(sun).toContainText('Sun is in Libra at 0°', { timeout: 60_000 });
  await expect(page.locator('.calendar-season-pill')).toContainText('Libra season');
  await expect(page.locator('.calendar-sky-card__title')).toHaveText('Waxing Gibbous');
});

for (const scenario of [
  { width: 390, theme: 'light', zone: 'America/New_York', date: '2026-09-22', before: '2026-09-22T18:52:00Z', time: '8:05 PM EDT' },
  { width: 1440, theme: 'dark', zone: 'America/New_York', date: '2026-09-22', before: '2026-09-22T18:52:00Z', time: '8:05 PM EDT' },
  { width: 390, theme: 'dark', zone: 'Asia/Tokyo', date: '2026-09-23', before: '2026-09-22T23:30:00Z', time: '9:05 AM GMT+9' },
  { width: 1440, theme: 'light', zone: 'Asia/Tokyo', date: '2026-09-23', before: '2026-09-22T23:30:00Z', time: '9:05 AM GMT+9' }
]) test(`Sky explains the transition day ${scenario.width} ${scenario.zone}`, async ({ page }) => {
  test.setTimeout(180_000);
  await page.clock.setFixedTime(new Date(scenario.before));
  await page.setViewportSize({ width: scenario.width, height: 1000 });
  await page.addInitScript(({ location, scenario }) => {
    localStorage.setItem('tldrastro:selectedLocation', JSON.stringify({ ...location, timeZone: scenario.zone }));
    localStorage.setItem('tldrastro:theme', scenario.theme);
  }, { location, scenario });
  await bundledPublications(page);
  await page.goto('/#sky');
  const summary = page.getByLabel('Daily sky summary');
  await expect(summary).toContainText(`The Sun is in Virgo at 29° until ${scenario.time} today, when it enters Libra.`, { timeout: 90_000 });
  await expect(summary).toContainText('Sun is in Virgo at 29°');
  await expect(summary).toContainText(transitionBridge);
  await expect(summary).not.toContainText('too rigid, demanding, or punishing.');
  await expect(page.getByRole('button', { name: 'Read more about Sun in Virgo', exact: true })).toBeVisible();
  await page.locator('.sky-daily-summary').screenshot({ path: `test-results/sky-transition-before-${scenario.width}-${scenario.theme}.png` });
  await summary.getByRole('link', { name: 'Libra', exact: true }).click();
  await expect(page.locator('#sky-detail-title')).toContainText('Libra');
  await page.getByRole('button', { name: 'Close detail', exact: true }).click();
  await page.reload();
  await expect(summary).toContainText(`until ${scenario.time} today`, { timeout: 60_000 });
  await page.clock.setFixedTime(new Date('2026-09-23T00:06:30Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(summary).toContainText(`The Sun entered Libra at ${scenario.time} today, ending Virgo season.`, { timeout: 60_000 });
  await expect(summary).toContainText('Sun is in Libra at 0°');
  await expect(summary).toContainText(transitionBridge);
  expect(new URL(page.url()).searchParams.get('date')).toBeNull();
  await expect(page.getByRole('button', { name: 'Read more about Sun in Libra', exact: true })).toBeVisible();
  await page.reload();
  await expect(summary).toContainText(`entered Libra at ${scenario.time} today`, { timeout: 60_000 });
  await page.locator('.sky-daily-summary').screenshot({ path: `test-results/sky-transition-after-${scenario.width}-${scenario.theme}.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.clock.setFixedTime(new Date(scenario.zone === 'Asia/Tokyo' ? '2026-09-23T15:01:00Z' : '2026-09-23T04:01:00Z'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.sky-daily-summary .sky-today-ledger__head')).toContainText(scenario.zone === 'Asia/Tokyo' ? 'Thu, Sep 24' : 'Wed, Sep 23');
  await expect(summary).toContainText('Sun in Libra', { timeout: 60_000 });
  await expect(summary).not.toContainText('ending Virgo season');
  expect(new URL(page.url()).searchParams.get('date')).toBeNull();
  await page.reload();
  await expect(page.locator('.sky-daily-summary .sky-today-ledger__head')).toContainText(scenario.zone === 'Asia/Tokyo' ? 'Thu, Sep 24' : 'Wed, Sep 23');
});

test('Sky switches its transition template at the ingress without focus or reload', async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install({ time: new Date('2026-09-23T00:04:50Z') });
  await page.addInitScript(value => localStorage.setItem('tldrastro:selectedLocation', JSON.stringify(value)), location);
  await bundledPublications(page);
  await page.goto('/#sky');
  const summary = page.getByLabel('Daily sky summary');
  await expect(summary).toContainText(/Sun is in Virgo(?: at 29°)? until 8:05 PM EDT today/, { timeout: 60_000 });
  await page.clock.fastForward(30_000);
  await expect(summary).toContainText('Sun entered Libra at 8:05 PM EDT today', { timeout: 60_000 });
  await expect(summary).toContainText('Sun is in Libra at 0°');
  await expect(summary).toContainText(transitionBridge);
});
