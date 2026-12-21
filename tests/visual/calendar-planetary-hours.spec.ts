import { expect, test, type Page } from "@playwright/test";
import { planetarySchedule } from "../../api/_lib/calendar-planetary-planning";
import { planetaryHourCycle } from "../../src/shared/features/calendar/calendarPlanetaryHours";
import { calendarHourPlacements } from "../../api/_lib/calendar-hour-timing";
import { bundledPublications } from "../helpers/bundled-publications";

// Dec 15 revised Day and Moon views on desktop, mobile web and standalone.
const date = "2026-12-15";
const rulerGlyphs = { Sun: "☉", Moon: "☽", Mercury: "☿", Venus: "♀", Mars: "♂", Jupiter: "♃", Saturn: "♄" };
const cycles = [
  ...planetaryHourCycle("2026-12-14", "2026-12-14T12:07:00Z", "2026-12-14T21:08:00Z", "2026-12-15T12:07:30Z"),
  ...planetaryHourCycle(date, "2026-12-15T12:07:30Z", "2026-12-15T21:08:30Z", "2026-12-16T12:07:30Z")
];
const aspectBody = "First complete paragraph.\n\nThe **second paragraph** stays with the same aspect.";
let schedule: Awaited<ReturnType<typeof planetarySchedule>>;
test.beforeAll(async () => {
  schedule = await planetarySchedule(date, "America/New_York", await calendarHourPlacements(cycles), [
    { type: "aspect", title: "Moon trine Venus", aspect: "trine", startsAt: "2026-12-15T21:33:00.000Z" },
    { type: "aspect", title: "Moon square Mercury", aspect: "square", startsAt: "2026-12-16T10:58:00.000Z" }
  ], event => event.aspect === "trine" ? aspectBody : "");
});

async function openCalendar(page: Page, width: number, theme: string, app: boolean, month = false) {
  await page.setViewportSize({ width, height: width > 720 ? 881 : 845 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await bundledPublications(page);
  await page.addInitScript(({ theme, app }) => {
    localStorage.setItem("tldrastro:theme", theme);
    localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({
      label: "New York", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York"
    }));
    if (app) Object.defineProperty(navigator, "standalone", { value: true });
  }, { theme, app });
  await page.route("**/api/calendar-reading?id=daily-*&*", route => route.fulfill({
    json: { reading: { id: "daily-" + date, body: "Daily planning", planetarySchedule: schedule } }
  }));
  await page.goto(`/#calendar?view=${month ? "month" : "day"}&date=${date}`);
  if (month) await page.locator(`.lunar-calendar-day[data-calendar-date="${date}"]`).click();
  const opener = page.locator(".planetary-summary button");
  await expect(opener).toBeVisible({ timeout: 45_000 });
  // Owner's Dec 16 Calendar correction applies to both Day and the nested Moon panel.
  await expect(page.locator(".calendar-planning details, .calendar-planning summary")).toHaveCount(0);
  await expect(page.locator(".calendar-planning > *")).toHaveCount(1);
  await opener.click();
  const panel = page.locator(".planetary-hours[role=dialog]");
  await expect(panel).toBeVisible();
  return { opener, panel };
}

for (const [width, app] of [[1180, false], [390, false], [390, true]] as const) for (const theme of ["light", "dark"]) {
  test(`planetary hours ${app ? "standalone" : "web"} ${width} ${theme}`, async ({ page }, info) => {
    test.setTimeout(75_000);
    await page.clock.setFixedTime(new Date("2026-12-15T19:48:30Z"));
    const { panel, opener } = await openCalendar(page, width, theme, app);
    await expect(opener.locator(".planetary-summary__title")).toHaveText("Planetary Hour");
    await expect(opener.locator(".planetary-ruler")).toHaveText("Mercury");
    await expect(opener).toHaveAccessibleDescription(schedule.readings.rulers.Mercury.preview);
    await expect(opener.locator(".planetary-summary__preview")).toHaveText(schedule.readings.rulers.Mercury.preview);
    // Open the complete reading on one surface, with space between passages.
    const back = panel.getByRole("button", { name: "Back to planetary hours" });
    const close = panel.getByRole("button", { name: "Close planetary hours" });
    const toCurrent = panel.getByRole("button", { name: "Back to current hour" });
    const expand = panel.getByRole("button", { name: "View all hours" });
    const rows = panel.locator(".planetary-row");
    await expect(close).toHaveCount(1);
    await expect(back).toHaveCount(0);
    const entry = page.locator(".planetary-day");
    await expect(entry.locator("button")).toHaveCount(1);
    await expect(entry.locator(".planetary-day__next, .lucide-list")).toHaveCount(0);
    expect((await opener.boundingBox())!.width).toBeCloseTo((await entry.boundingBox())!.width, 0);
    const surface = await entry.evaluate(el => getComputedStyle(el).backgroundColor);
    const overview = page.locator(".calendar-day-overview");
    await expect(overview.locator(".calendar-sky-card__lockup")).toHaveCSS("background-color", surface);
    await expect(entry).toHaveCSS("border-radius", "14px");
    await expect(overview.locator(".calendar-sky-card__lockup")).toHaveCSS("border-radius", "14px");
    await expect(panel.locator(".planetary-writeup")).toHaveCSS("row-gap", "32px");
    // The approved date strip spacing is separate from the gaps between cards.
    await expect(page.locator(".lunar-calendar-week-view")).toHaveCSS("row-gap", width <= 720 ? "20px" : "24px");
    const day = page.locator(".lunar-calendar-week-view .calendar-day-panel");
    await expect(day).toHaveCSS("row-gap", width >= 1000 ? "16px" : "12px");
    const sky = overview.locator(".calendar-sky-card__lockup");
    const hourBox = (await entry.boundingBox())!;
    const skyBox = (await sky.boundingBox())!;
    expect(skyBox.x).toBeCloseTo(hourBox.x, 0);
    expect(skyBox.width).toBeCloseTo(hourBox.width, 0);
    expect(skyBox.y - hourBox.y - hourBox.height).toBeCloseTo(12, 0);
    expect(hourBox.width).toBeLessThanOrEqual(720);
    const phaseParagraph = (await sky.locator(".calendar-phase-preview").boundingBox())!;
    const signParagraph = (await sky.locator(".calendar-moon-sign__body").boundingBox())!;
    expect(signParagraph.y).toBeGreaterThan(phaseParagraph.y + phaseParagraph.height);
    expect(signParagraph.x).toBeCloseTo(phaseParagraph.x, 0);
    expect(signParagraph.width).toBeCloseTo(phaseParagraph.width, 0);
    expect(phaseParagraph.width).toBeGreaterThan(skyBox.width * 0.8);
    const hourLabel = entry.locator(".planetary-summary__title");
    const hourTitle = (await hourLabel.boundingBox())!;
    const seasonTitle = page.locator(".lunar-calendar-week-view .calendar-season-pill strong");
    await expect(seasonTitle).toBeVisible();
    const seasonBox = (await seasonTitle.boundingBox())!;
    expect(seasonBox.y).toBeGreaterThanOrEqual(skyBox.y + skyBox.height);
    const countdown = page.locator(".lunar-calendar-week-view .calendar-season-pill strong + span");
    await expect(countdown).toContainText("days left");
    const countdownBox = (await countdown.boundingBox())!;
    expect(countdownBox.x).toBeCloseTo(seasonBox.x, 0);
    expect(countdownBox.y).toBeGreaterThan(seasonBox.y + seasonBox.height);
    const ink = await sky.locator(".calendar-sky-card__title").evaluate(el => getComputedStyle(el).color);
    const glyph = entry.locator(".planetary-summary__glyph");
    await expect(glyph).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(glyph).toHaveCSS("color", ink);
    await expect(seasonTitle).toHaveCSS("color", ink);
    const seasonGlyph = page.locator(".lunar-calendar-week-view .calendar-season-pill .astro-glyph");
    await expect(seasonGlyph).toHaveText("♐\uFE0E");
    await expect(seasonGlyph).toHaveCSS("color", ink);
    const type = (el: Element) => {
      const style = getComputedStyle(el);
      return [style.fontSize, style.fontFamily, style.fontWeight, style.lineHeight, style.letterSpacing];
    };
    const titleStyle = await hourLabel.evaluate(type);
    await expect(glyph).toHaveText("☿\uFE0E");
    await expect(glyph).toHaveAttribute("aria-hidden", "true");
    for (const label of [seasonTitle, sky.locator(".calendar-sky-card__title"), sky.locator(".calendar-moon-sign__title")]) {
      expect(await label.evaluate(type)).toEqual(titleStyle);
      expect((await label.boundingBox())!.x).toBeCloseTo(hourTitle.x, 0);
    }
    if (width === 390) {
      await expect(panel).toHaveCSS("padding-left", "24px");
      expect((await entry.boundingBox())?.x).toBeGreaterThanOrEqual(24);
    }
    await expect(opener).toBeInViewport();
    await expect(opener).toContainText("35 min left");
    await expect(panel.locator("h2")).toBeFocused();
    await expect(panel.locator("h2, .planetary-writeup h3")).toHaveText(["Mercury hour", "Suggested Activities", "Ritual & Manifestation"]);
    await expect(panel.locator(".planetary-subtitle")).toHaveText("2:38 – 3:23 PM");
    await expect(panel.locator(".planetary-topics, [role=tab], .planetary-location, footer")).toHaveCount(0);
    const title = await panel.evaluate(el => {
      const heading = getComputedStyle(el.querySelector("h2")!);
      const bold = getComputedStyle(el.querySelector("h2 strong")!);
      return {
        box: [el.clientWidth, el.getBoundingClientRect().x, el.getBoundingClientRect().y, el.scrollWidth <= el.clientWidth],
        font: [heading.fontFamily, heading.fontSize, bold.fontWeight, heading.lineHeight, heading.letterSpacing, heading.margin, heading.textAlign]
      };
    });
    expect(title.box).toEqual([width === 1180 ? 530 : width, width === 1180 ? 650 : 0, app ? 64 : 0, true]);
    expect(title.font).toEqual([expect.stringMatching(/sans-serif/), "30px", "700", "33.6px", "-0.3px", "0px", "start"]);
    const sections = panel.locator(".planetary-writeup > section");
    if (theme === "dark") {
      const canvas = await panel.evaluate(el => getComputedStyle(el).backgroundColor);
      // Resolve the site palette outside the calendar, so local tints cannot mask a mismatch.
      const palette = await page.evaluate(() => {
        const sample = document.createElement("span");
        document.body.append(sample);
        const color = (token: string) => {
          sample.style.color = "var(--" + token + ")";
          return getComputedStyle(sample).color;
        };
        const roles = { page: color("bg"), card: color("surface"), title: color("ink"), body: color("ink-2"), meta: color("muted") };
        sample.remove();
        return roles;
      });
      expect(canvas).toBe(palette.page);
      expect(surface).toBe(palette.card);
      expect(surface).not.toBe(canvas);
      await expect(hourLabel).toHaveCSS("color", palette.title);
      await expect(entry.locator(".planetary-day__time")).toHaveCSS("color", palette.meta);
      await expect(sections.first().locator("p").first()).toHaveCSS("color", palette.body);
      for (const card of [entry, sky, overview.locator(".calendar-season-pill"), panel.locator(".planetary-writeup"), panel.locator(".planetary-list")]) {
        await expect(card).toHaveCSS("background-color", surface);
        await expect(card).not.toHaveCSS("box-shadow", "none");
      }
      for (const row of [overview, rows.first()]) {
        await expect(row).toHaveCSS("box-shadow", "none");
      }
    }
    const subheading = sections.locator("h3").first();
    await expect(subheading).toHaveCSS("font-family", /sans-serif/);
    await expect(subheading).toHaveCSS("font-size", "18px");
    await expect(subheading).toHaveCSS("font-weight", "500");
    await expect(sections.locator("p").first()).toHaveCSS("font-family", /Newsreader/);
    await expect(page.locator(".lunar-calendar-header h1")).toHaveCSS("font-family", /sans-serif/);
    await expect(page.locator(".lunar-week-day__date").first()).toHaveCSS("font-family", /sans-serif/);
    await expect(panel.locator(".planetary-writeup")).toHaveCSS("border-radius", "14px");
    expect(await sections.evaluateAll(cards => cards.every((card, index) => {
      const style = getComputedStyle(card);
      return style.boxShadow === "none" && style.borderTopWidth === "0px" &&
        style.backgroundColor === "rgba(0, 0, 0, 0)" &&
        (!index || card.getBoundingClientRect().top > cards[index - 1].getBoundingClientRect().bottom);
    }))).toBe(true);
    await expect(panel.locator(".planetary-handle")).toBeVisible({ visible: app });
    const mercury = schedule.readings.rulers.Mercury;
    expect(await sections.locator("p").allTextContents()).toEqual([mercury.schedule, mercury.ritual]);
    await expect(panel.locator(".planetary-reading p")).toBeVisible();
    const details = panel.locator(".planetary-list .planetary-next");
    const position = panel.locator(".planetary-writeup .planetary-row__detail");
    await expect(position).toHaveText(/^Mercury in \w+ at 2:38 PM$/);
    await expect(position).not.toContainText(/of 12|New York|EST/);
    await expect(panel.locator(":scope > .planetary-row__detail, :scope > .planetary-next")).toHaveCount(0);
    await expect(details).toContainText("Next Mercury hour · 10:23 PM");
    const repeat = (await details.locator("button").boundingBox())!;
    expect(repeat.x).toBeCloseTo((await rows.first().locator("strong").boundingBox())!.x, 0);
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toHaveAccessibleName(/Moon hour .*3:23.*4:08 PM/);
    await expect(rows.first().locator("strong .sr-only")).toHaveText("hour");
    await expect(rows.first()).toContainText("3:23 – 4:08 PM");
    await expect(rows.first()).toHaveCSS("border-radius", "14px");
    await expect(panel.locator(".planetary-header .planetary-schedule")).toHaveCount(0);
    await expect(panel.locator(".planetary-list + button.planetary-schedule:last-child")).toHaveText("View all hours");
    await expect(expand).toHaveCSS("text-decoration-line", "none");
    await expect(expand).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expand.scrollIntoViewIfNeeded();
    await expect(expand).toBeInViewport({ ratio: 0.99 });
    const listBox = (await panel.locator(".planetary-list").boundingBox())!;
    const actionBox = (await expand.boundingBox())!;
    expect(actionBox.y).toBeGreaterThan(listBox.y + listBox.height);
    expect(actionBox.width).toBeCloseTo(listBox.width, 0);
    expect(actionBox.height).toBeGreaterThanOrEqual(44);
    await rows.first().click();
    await expect(panel.locator("h2")).toHaveText("Moon hour");
    await expect(details).toContainText("Saturn hour follows · 4:08 PM");
    await expect(details).toContainText("Next Moon hour · 11:38 PM");
    await expect(close).toHaveCount(0);
    await toCurrent.click();
    await expect(rows.first()).toBeFocused();
    await close.click();
    await expect(opener).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(panel.locator("h2")).toHaveText("Mercury hour");
    await expect(sections.locator("p")).toHaveText([mercury.schedule, mercury.ritual]);
    await expand.click();
    await expect(rows).toHaveCount(24);
    await expect(rows.locator(".planetary-row__disc")).toHaveText(
      cycles.filter(hour => hour.planetaryDate === date).map(hour => rulerGlyphs[hour.ruler] + "︎")
    );
    await expect(panel.locator(".planetary-subtitle")).toHaveText("Tuesday, Mars day");
    await expect(close).toHaveCount(0);
    await toCurrent.click();
    await expect(expand).toBeFocused();
    await expect(expand).toBeInViewport({ ratio: 0.99 });
    await expect(rows).toHaveCount(3);
    await expand.click();
    // The schedule resets its scroll position and focuses the title on the next frame.
    await expect(panel.locator(".planetary-header h2")).toBeFocused();
    const infoButton = panel.getByRole("button", { name: "About planetary hours" });
    await expect(panel.locator(".planetary-header button")).toHaveCount(1);
    await expect(panel.locator(".planetary-header h2")).toHaveCSS("text-align", "center");
    await expect(panel.locator(".planetary-footer")).toBeVisible();
    await expect(panel.locator(".planetary-footer")).toHaveCSS("background-color", surface);
    expect((await infoButton.boundingBox())!.y).toBeGreaterThan((await rows.last().boundingBox())!.y);
    await infoButton.click();
    await expect(panel.locator(".planetary-intro")).toHaveText(schedule.readings.introduction);
    await expect(close).toHaveCount(0);
    await back.click();
    await expect(infoButton).toBeFocused();
    await expect(rows).toHaveCount(24);
    await expect(panel.locator(".planetary-period")).toHaveText(["Day · Sunrise 7:07 AM", "Night · Sunset 4:08 PM"]);
    await expect(panel.locator(".planetary-row[aria-current=time]")).toContainText("Mercury hour");
    await expect(panel.locator(".planetary-row[aria-current=time] .planetary-row__time")).toHaveText("Now · 2:38 – 3:23 PM");
    expect(await rows.evaluateAll(list => list.every(row => row.scrollWidth <= row.clientWidth))).toBe(true);
    await rows.nth(12).click();
    await expect(panel.locator("h2")).toHaveText("Saturn hour");
    await expect(close).toHaveCount(0);
    await expect(back).toHaveCount(1);
    await expect(position).toContainText("Saturn in ");
    await expect(panel).not.toContainText("Property and land");
    await expect(details).toContainText("Next Saturn hour · Wed 12:52 AM");
    await expect(sections.locator("p")).toHaveText([schedule.readings.rulers.Saturn.schedule, schedule.readings.rulers.Saturn.ritual]);
    const reading = panel.locator("summary.planetary-aspect, .planetary-related");
    await expect(reading).toHaveCount(0);
    await expect(panel).not.toContainText("First complete paragraph.");
    await expect(panel).not.toContainText("Moon trines Venus");
    const ritual = panel.locator(".planetary-reading");
    await expect(ritual.locator("p")).toBeVisible();
    await ritual.locator("summary").click();
    await expect(ritual.locator("p")).toBeHidden();
    await ritual.locator("summary").click();
    await expect(ritual.locator("p")).toHaveText(schedule.readings.rulers.Saturn.ritual);
    await expect(ritual.locator("p")).toBeVisible();
    await back.click();
    await expect(rows.nth(12)).toBeFocused();
    await expect(rows.last()).toContainText("Wed ");
    await rows.last().click();
    await expect(reading).toHaveCount(0);
    await expect(panel.locator(".planetary-aspect")).toHaveCount(0);
    await expect(panel.locator(".planetary-reading[open] h3")).toHaveText("Ritual & Manifestation");
    await expect(panel.locator("summary.planetary-aspect")).toHaveCount(0);
    await back.click();
    // The return animation frame restores the selected row and scrolls the list.
    // Wait for it before scrolling to the drag handle.
    await expect(rows.last()).toBeFocused();
    if (app) {
      const handle = panel.locator(".planetary-handle");
      await handle.scrollIntoViewIfNeeded();
      const box = (await handle.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, box.y + 100);
      await page.mouse.up();
    } else {
      await page.keyboard.press("Escape");
    }
    await expect(opener).toBeFocused();
  });
}

test("predawn uses the previous planetary day and Escape preserves the day slideout", async ({ page }) => {
  test.setTimeout(75_000);
  await page.clock.setFixedTime(new Date("2026-12-15T10:00:00Z"));
  const { panel, opener } = await openCalendar(page, 320, "light", false, true);
  await expect(opener.locator(".planetary-summary__preview")).toHaveCount(0);
  await panel.getByRole("button", { name: "Close planetary hours" }).click();
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(panel.locator('[aria-current="time"]')).toHaveCount(1);
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(panel.locator(".planetary-row")).toHaveCount(3);
  await expect(panel.locator(".planetary-row").nth(1)).toContainText("7:07");
  await panel.getByRole("button", { name: "View all hours" }).click();
  await expect(panel.locator(".planetary-subtitle")).toHaveText("Monday, Moon day");
  await panel.getByRole("button", { name: "Show today from sunrise" }).click();
  await expect(panel.locator(".planetary-subtitle")).toHaveText("Tuesday, Mars day");
  await expect(panel.locator(".planetary-row")).toHaveCount(24);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Day slideout" })).toBeVisible();
  await expect(opener).toBeFocused();
});

test("the main Calendar follows all seven rulers without clipping their previews", async ({ page }) => {
  test.setTimeout(75_000);
  const hours = cycles.filter(hour => hour.planetaryDate === date).slice(0, 7);
  await page.clock.setFixedTime(new Date(hours[0].start));
  const { panel, opener } = await openCalendar(page, 390, "light", false);
  await panel.getByRole("button", { name: "Close planetary hours" }).click();
  const preview = opener.locator(".planetary-summary__preview");
  await page.evaluate(() => document.fonts.ready);
  for (const hour of hours) {
    await page.clock.setFixedTime(new Date(hour.start));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(opener.locator(".planetary-ruler")).toHaveText(hour.ruler);
    expect(await preview.textContent()).toBe(hour.ruler === "Moon" ? schedule.readings.rulers.Moon.daytime.preview : schedule.readings.rulers[hour.ruler].preview);
    expect(await preview.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1
      && el.clientHeight <= Math.ceil(3 * parseFloat(getComputedStyle(el).lineHeight)))).toBe(true);
  }
  await page.clock.setFixedTime(new Date("2026-12-17T15:00:00Z"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(opener).toContainText("Planetary Hours");
  await expect(preview).toHaveCount(0);
});

test("planetary hours refresh after returning to Calendar across sunset", async ({ page }) => {
  test.setTimeout(75_000);
  await page.clock.setFixedTime(new Date("2026-12-15T21:08:29Z"));
  const { panel, opener } = await openCalendar(page, 390, "light", false);
  await panel.getByRole("button", { name: "Close planetary hours" }).click();
  await opener.click();
  await expect(panel.locator(".planetary-row")).toHaveCount(3);
  const active = panel.locator('[aria-current="time"]');
  await expect(active).toContainText("Moon hour");
  await expect(opener).toContainText("1 min left");
  const preview = opener.locator(".planetary-summary__preview");
  await expect(preview).toHaveText(schedule.readings.rulers.Moon.daytime.preview);
  await expect(panel.locator(".planetary-writeup")).not.toContainText(/dream|set (?:your |new )?intentions/i);
  await expect(preview).toContainText("glamour magick");
  await expect(panel.locator(".planetary-reading[open] p")).toContainText("glamour magick");
  await expect(panel.locator(".planetary-reading[open] p")).toContainText("fresh water or Moon water.");
  await panel.getByRole("button", { name: "View all hours" }).click();
  const nightMoon = panel.locator(".planetary-row").filter({ hasText: "Moon hour" }).last();
  await nightMoon.click();
  await expect(panel.locator(".planetary-writeup")).toContainText("Ask Luna for guidance through your dreams.");
  await expect(panel.locator(".planetary-writeup")).not.toContainText(/On Monday morning|set (?:your |new )?intentions/i);
  await expect(panel.locator(".planetary-writeup")).toContainText("protection and glamour magick");
  await expect(preview).not.toContainText(/dream/i);
  await panel.getByRole("button", { name: "Back to planetary hours" }).click();
  await panel.getByRole("button", { name: "Back to current hour" }).click();
  await page.clock.setFixedTime(new Date("2026-12-15T21:08:30Z"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(active).toContainText("Saturn hour");
  await expect(opener.locator(".planetary-ruler")).toHaveText("Saturn");
  await expect(preview).toHaveText(schedule.readings.rulers.Saturn.preview);
  await panel.getByRole("button", { name: "View all hours" }).click();
  await expect(panel.locator(".planetary-row").nth(12)).toHaveAttribute("aria-current", "time");
});
