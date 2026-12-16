import { expect, test, type Page } from "@playwright/test";
import { planetarySchedule } from "../../api/_lib/calendar-planetary-planning";
import { planetaryHourCycle } from "../../src/shared/features/calendar/calendarPlanetaryHours";
import { calendarHourPlacements } from "../../apps/web/src/services/ephemeris";
import { bundledPublications } from "../helpers/bundled-publications";

// Dec 15 revised Day and Moon views on desktop, mobile web and standalone.
const date = "2026-12-15";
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
  await opener.click();
  const panel = page.getByRole("dialog", { name: "Planetary Hours", exact: true });
  await expect(panel).toBeVisible();
  return { opener, panel };
}

for (const [width, app] of [[1180, false], [390, false], [390, true]] as const) for (const theme of ["light", "dark"]) {
  test(`planetary hours ${app ? "standalone" : "web"} ${width} ${theme}`, async ({ page }, info) => {
    test.setTimeout(75_000);
    await page.clock.setFixedTime(new Date("2026-12-15T19:48:30Z"));
    const { panel, opener } = await openCalendar(page, width, theme, app);
    await expect(opener).toContainText("Mercury hour");
    await expect(panel.locator("h2, h3 .planetary-group__label")).toHaveText(["Planetary Hours", "Day", "Night"]);
    await expect(panel.locator(".planetary-header > :not(button, .planetary-handle)")).toHaveText(["Planetary Hours", "Tuesday, Mars day"]);
    await expect(panel.locator(".planetary-group__time")).toHaveText(["Sunrise 7:07 AM", "Sunset 4:08 PM"]);
    await expect(panel.locator("h2")).toBeFocused();
    await expect(panel.locator(".planetary-filters, .planetary-location, footer")).toHaveCount(0);
    const geometry = await panel.evaluate(node => {
      const title = getComputedStyle(node.querySelector("h2")!);
      const titleText = getComputedStyle(node.querySelector("h2 strong")!);
      const group = getComputedStyle(node.querySelector(".planetary-group__label")!);
      const row = node.querySelector(".planetary-row")!;
      const label = row.querySelector(".planetary-row__heading > strong")!.getBoundingClientRect();
      const range = row.querySelector(".planetary-row__time")!.getBoundingClientRect();
      return {
        width: node.clientWidth, x: node.getBoundingClientRect().x, y: node.getBoundingClientRect().y,
        overflow: node.scrollWidth > node.clientWidth, stacked: range.top >= label.bottom,
        font: [title.fontFamily, title.fontSize, titleText.fontWeight, title.lineHeight, title.letterSpacing, title.margin, title.textAlign],
        rowWeight: getComputedStyle(row.querySelector("strong")!).fontWeight,
        group: [group.fontFamily, group.fontSize, group.fontWeight, group.letterSpacing],
        rowTop: row.getBoundingClientRect().top - node.querySelector(".planetary-intro")!.getBoundingClientRect().height
      };
    });
    expect(geometry).toMatchObject({ width: width === 1180 ? 530 : width, x: width === 1180 ? 650 : 0, y: app ? 64 : 0,
      overflow: false, stacked: width === 390, rowWeight: "700",
      font: [expect.stringMatching(/sans-serif/), "30px", "700", "33.6px", "-0.3px", "0px", "start"],
      group: [expect.stringMatching(/Newsreader/), width === 390 ? "22px" : "26px", "400", "normal"] });
    expect(Math.abs(geometry.rowTop - (app ? 306 : width === 390 ? 239 : 231))).toBeLessThan(3);
    await expect(panel.locator(".planetary-handle")).toBeVisible({ visible: app });

    const day = panel.getByRole("button", { name: /^Day Sunrise/ });
    const night = panel.getByRole("button", { name: /^Night Sunset/ });
    await expect(day).toHaveAttribute("aria-expanded", "true");
    await expect(night).toHaveAttribute("aria-expanded", "false");
    const earlier = panel.getByRole("button", { name: "Show 10 earlier hours" });
    await expect(earlier).toHaveCSS("height", "44px");
    await expect(earlier.locator(".planetary-earlier__glyphs > span")).toHaveText(["♂", "☉", "♀"]);
    const active = panel.locator('[aria-current="time"]');
    await expect(active).toHaveAttribute("aria-expanded", "true");
    await expect(active).toContainText("Now · 35 min left");
    await expect(active.locator(".planetary-row__reading")).toHaveText(/^Mercury in \w+ at 2:38 PM$/);
    await expect(active).toContainText("Moon hour follows · 3:23 PM");
    await expect(active).toContainText("Next Mercury hour · 10:23 PM");
    await expect(active.locator(".planetary-row__time")).toHaveText("2:38 – 3:23 PM");
    const moon = panel.getByRole("button", { name: /^Moon hour/ });
    await expect(moon.locator(".planetary-row__time")).toHaveText("3:23 – 4:08 PM");
    await expect(panel.locator(".planetary-intro")).toHaveText(schedule.readings.introduction);
    const writeup = panel.locator(".planetary-writeup");
    await expect(writeup.locator("h4")).toHaveText(["What to schedule", "Ritual & Manifestation"]);
    await expect(writeup.locator("p")).toHaveText([schedule.readings.rulers.Mercury.schedule, schedule.readings.rulers.Mercury.ritual]);
    expect(await writeup.evaluate(el => {
      const css = getComputedStyle(el.querySelector("p")!);
      return [css.fontFamily, css.fontSize, css.fontWeight, css.lineHeight, css.letterSpacing, el.scrollWidth <= el.clientWidth];
    })).toEqual([expect.stringMatching(/Newsreader/), "19px", "400", "28.5px", "normal", true]);
    const activeColor = await active.evaluate(el => getComputedStyle(el).backgroundColor);
    await page.screenshot({ path: info.outputPath("day.png") });

    await moon.click();
    await expect(moon).toHaveAttribute("aria-expanded", "true");
    await expect(moon).toContainText("Saturn hour follows · 4:08 PM");
    await expect(moon).toContainText("Next Moon hour · 11:38 PM");
    await expect(active).toHaveAttribute("aria-expanded", "false");
    await expect(active).toHaveCSS("background-color", activeColor);
    await expect(active.locator(".planetary-tags > span")).toHaveText(["Now · 35 min left", "Writing and trade", "Writing"]);
    await expect(active.locator(".planetary-row__detail")).toHaveCount(0);
    await expect(active.locator(".planetary-row__reading")).toHaveCount(0);
    await expect(night).toHaveAttribute("aria-expanded", "false");
    await page.screenshot({ path: info.outputPath("moon.png") });

    await earlier.click();
    await expect(panel.locator(".planetary-row")).toHaveCount(12);
    await panel.getByRole("button", { name: "Hide 10 earlier hours" }).click();
    await expect(panel.locator(".planetary-row")).toHaveCount(2);
    await night.click();
    await expect(day).toHaveAttribute("aria-expanded", "false");
    await expect(night).toHaveAttribute("aria-expanded", "true");
    await expect(panel.locator(".planetary-row")).toHaveCount(12);
    await expect(panel.locator(".planetary-row__aspect .aspect-badge")).toHaveText(["△", "□"]);
    await expect(panel.locator(".planetary-row__aspect > span:last-child")).toHaveText(["Moon trines Venus · 4:33 PM", "Moon squares Mercury · 5:58 AM"]);
    const tag = panel.getByText("Property and land", { exact: true }).first();
    expect(await tag.evaluate(node => getComputedStyle(node).backgroundColor !== getComputedStyle(node.closest("button")!).backgroundColor)).toBe(true);
    await panel.getByRole("button", { name: /Saturn hour/ }).first().click();
    await expect(panel.getByText("Night hour 1 of 12", { exact: false })).toBeVisible();
    await expect(panel.getByText("Next Saturn hour · Wed 12:52 AM")).toBeVisible();
    const reading = panel.locator(".planetary-row__aspect + .planetary-row__reading");
    await expect(reading).toHaveText(aspectBody.replaceAll("**", ""));
    await expect(reading.locator("strong")).toHaveText("second paragraph");
    expect(await reading.evaluate(node => {
      const css = getComputedStyle(node);
      return [css.fontFamily, css.fontSize, css.fontWeight, css.lineHeight, css.letterSpacing, node.scrollWidth <= node.clientWidth];
    })).toEqual([expect.stringMatching(/Newsreader/), "19px", "400", "28.5px", "normal", true]);
    await page.screenshot({ path: info.outputPath("aspect.png") });
    await panel.locator(".planetary-row").last().click();
    await expect(reading).toHaveCount(0);
    await expect(panel.locator(".planetary-row").last()).toContainText("Moon squares Mercury · 5:58 AM");
    await panel.locator(".planetary-row").last().scrollIntoViewIfNeeded();
    await expect(panel.locator(".planetary-row").last()).toBeInViewport();
    await night.click();
    await expect(panel.locator(".planetary-row")).toHaveCount(0);
    await day.click();
    await expect(moon).toHaveAttribute("aria-expanded", "true");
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
  await expect(panel.locator(".planetary-subtitle")).toHaveText("Monday, Moon day");
  await expect(panel.locator('[aria-current="time"]')).toHaveCount(1);
  expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await panel.getByRole("button", { name: "Show today from sunrise" }).click();
  await expect(panel.locator(".planetary-subtitle")).toHaveText("Tuesday, Mars day");
  await expect(panel.locator(".planetary-row")).toHaveCount(12);
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Day slideout" })).toBeVisible();
  await expect(opener).toBeFocused();
});

test("planetary hours refresh after returning to Calendar across sunset", async ({ page }) => {
  test.setTimeout(75_000);
  await page.clock.setFixedTime(new Date("2026-12-15T21:08:29Z"));
  const { panel, opener } = await openCalendar(page, 390, "light", false);
  const active = panel.locator('[aria-current="time"]');
  await expect(active).toContainText("Moon hour");
  await expect(active).toContainText("Now · 1 min left");
  await page.clock.setFixedTime(new Date("2026-12-15T21:08:30Z"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(active).toContainText("Saturn hour");
  await expect(active).toHaveAttribute("aria-expanded", "true");
  await expect(opener).toContainText("Saturn hour");
  await expect(panel.getByRole("button", { name: /^Night Sunset/ })).toHaveAttribute("aria-expanded", "true");
  await expect(panel.locator(".planetary-earlier")).toHaveCount(0);
});
