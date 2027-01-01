import { mock } from "node:test";
import { planetaryHourReadings, planetaryHourContacts } from "../../api/_lib/calendar-planetary-hour-readings";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { openSheet, useSubscriptionFixture } from "../helpers/calendar-subscription-browser";

useSubscriptionFixture();

async function checkHourCard(page: Page, card: Locator, path: string) {
  const viewport = page.viewportSize()!;
  for (const section of await card.locator(".planetary-reading").all()) {
    if (!(await section.evaluate(node => node.hasAttribute("open")))) await section.locator("summary").click();
  }
  const last = card.locator(".planetary-writeup p").last();
  await last.evaluate(el => el.scrollIntoView({ block: "end" }));
  await expect(last).toBeInViewport();
  expect(await card.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const height = await card.evaluate(el => el.scrollHeight);
  await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, height + 240) });
  await card.evaluate(el => el.scrollIntoView({ block: "center" }));
  await expect(card).toBeInViewport({ ratio: 0.99 });
  await card.screenshot({ path });
  await page.setViewportSize(viewport);
}

for (const [width, theme] of [[390, "light"], [1440, "dark"]] as const) {
  test(`planetary-hour planning and its optional feed link reload at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 950 });
    await page.addInitScript(theme => localStorage.setItem("tldrastro:theme", theme), theme);
    const date = "2026-11-01";
    await page.goto(`/#calendar?view=day&date=${date}`);
    const panel = page.getByRole("region", { name: "Daily planning", exact: true });
    const opener = panel.getByRole("button", { name: /Planetary hours/i });
    await expect(opener).toBeVisible({ timeout: 45_000 });
    await opener.click();
    const hours = page.getByRole("dialog", { name: "Planetary Hours", exact: true });
    await expect(hours.locator(".planetary-row")).toHaveCount(24);
    // Seven consecutive hours cover all seven rulers. Exercise the real
    // daily handler, including cards without activity tags or an aspect.
    const rulers = new Set<string>();
    for (const row of (await hours.locator(".planetary-row").all()).slice(0, 7)) {
      const label = row.locator("strong");
      const ruler = (await label.innerText()).trim().split(/\s+/u)[0];
      await expect(label).toHaveText(ruler + " hour");
      await expect(label.locator(".sr-only")).toHaveText("hour");
      rulers.add(ruler);
      expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await row.click();
      const entry = page.locator(".planetary-hours");
      const details = entry.locator(".planetary-writeup .planetary-row__detail");
      await expect(details.locator("span").first()).toHaveText(new RegExp("^" + ruler + " in \\w+ at \\d+:\\d{2} [AP]M$"));
      await expect(entry.locator(".planetary-list .planetary-next")).toContainText("Next " + ruler + " hour");
      await expect(details).not.toContainText(/New York|EST|of 12/);
      const copy = ruler === "Moon" ? planetaryHourReadings.rulers.Moon.daytime : planetaryHourReadings.rulers[ruler as keyof typeof planetaryHourReadings.rulers];
      expect(await entry.locator(".planetary-writeup > section:not(.planetary-timing) p").allTextContents()).toEqual([copy.schedule, copy.ritual]);
      await expect(entry.locator(".planetary-reading[open] h3")).toHaveText("Ritual & Manifestation");
      await expect(entry.locator(".planetary-reading[open] p")).toBeVisible();
      await checkHourCard(page, entry, test.info().outputPath(ruler + ".png"));
      await entry.getByRole("button", { name: "Back to planetary hours" }).click();
      await expect(row).toBeFocused();
    }
    expect(rulers.size).toBe(7);
    await hours.getByRole("button", { name: "Daily planning" }).click();
    const daily = hours.locator(".lunar-month-overview");
    await expect(daily.locator("h3")).toHaveText("Daily planning · Nov 1");
    await expect(daily).toContainText("Courtship · Venus hours");
    await expect(daily).toContainText("Leisure · Venus hours");
    expect(await daily.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    const planning = await daily.innerText();
    await expect(hours.getByRole("button", { name: "Close planetary hours" })).toHaveCount(0);
    await hours.getByRole("button", { name: "Back to planetary hours" }).click();
    await expect(hours.getByRole("button", { name: "Daily planning" })).toBeFocused();
    await hours.getByRole("button", { name: "Close planetary hours" }).click();
    await expect(opener).toBeFocused();
    await expect(panel.locator("details, summary")).toHaveCount(0);
    await expect(panel.locator(":scope > *")).toHaveCount(1);
    await page.reload();
    await expect(opener).toBeVisible({ timeout: 45_000 });
    await expect(panel.locator("details, summary")).toHaveCount(0);
    await opener.click();
    await hours.getByRole("button", { name: "Daily planning" }).click();
    await expect(daily).toHaveText(planning, { useInnerText: true });
    await expect(hours.getByRole("button", { name: "Close planetary hours" })).toHaveCount(0);
    await hours.getByRole("button", { name: "Back to planetary hours" }).click();
    await expect(hours.getByRole("button", { name: "Daily planning" })).toBeFocused();
    await hours.getByRole("button", { name: "Close planetary hours" }).click();

    const sheet = await openSheet(page, date);
    const planningSwitch = sheet.getByRole("switch", { name: "Daily planning guidance", exact: true });
    await expect(planningSwitch).toHaveAttribute("aria-checked", "false");
    await expect(planningSwitch).toContainText("New York");
    await planningSwitch.click();
    await sheet.getByRole("button", { name: "Create my calendar link" }).click();
    const url = await sheet.getByRole("textbox", { name: "Calendar subscription URL" }).inputValue();
    // The in-process feed includes the current and following calendar years.
    mock.timers.enable({ apis: ["Date"], now: new Date(date + "T12:00:00Z") });
    const feed = await page.evaluate(async url => {
      const response = await fetch(url);
      return { status: response.status, body: await response.text() };
    }, url).finally(() => mock.timers.reset());
    expect(feed.status).toBe(200);
    const entry = feed.body.replace(/\r\n /gu, "").split("BEGIN:VEVENT").find(entry => entry.includes(`UID:daily-${date}@tldrastro`));
    const linked = entry?.match(/\r\nURL:([^\r\n]+)/u)?.[1];
    expect(linked).toBeTruthy();
    const { search, hash } = new URL(linked!);
    await page.goto(`/${search}${hash}`);
    const dialog = page.getByRole("dialog", { name: "Daily planning · Love, work, creativity & rest", exact: true });
    await expect(dialog).toContainText("Courtship · Venus hours", { timeout: 45_000 });
    await expect(dialog).toContainText("New York");
    await page.reload();
    await expect(dialog).toContainText("Leisure · Venus hours", { timeout: 45_000 });
  });
}

test("Calendar day slide-out opens the selected date's planetary hours and planning", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-12-29T22:04:00Z"));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.addInitScript(() => localStorage.setItem("tldrastro:theme", "light"));
  await page.goto("/?date=2027-01-08#calendar?view=month&date=2027-01-08");
  await page.locator('.lunar-calendar-day[data-calendar-date="2027-01-07"]').click();
  const day = page.getByRole("dialog", { name: "Day slideout", exact: true });
  const planning = day.getByRole("region", { name: "Daily planning", exact: true });
  const opener = planning.getByRole("button", { name: /Planetary Hours$/ });
  await expect(opener).toBeVisible();
  await expect(day.getByRole("button", { name: / journal$/ })).toHaveCount(0);
  const checkIn = day.getByRole("button", { name: "Check in", exact: true });
  await expect(checkIn).toHaveCount(1);
  await expect(day.locator(".calendar-checkin-card")).toHaveCount(1);
  const style = (button: HTMLElement) => {
    const box = button.getBoundingClientRect();
    const icon = button.firstElementChild!.getBoundingClientRect();
    const arrow = button.lastElementChild!.getBoundingClientRect();
    const title = button.querySelector("strong")!;
    const hint = button.querySelector("small, .planetary-eyebrow")!;
    const card = getComputedStyle(button);
    const typography = (el: Element) => {
      const s = getComputedStyle(el);
      return [s.fontFamily, s.fontSize, s.fontWeight, s.lineHeight, s.letterSpacing, s.color];
    };
    return {
      surface: [card.backgroundColor, card.border, card.borderRadius, card.padding, card.gap],
      width: box.width, height: box.height, icon: [icon.left, icon.width], arrow: arrow.left,
      text: title.getBoundingClientRect().left, titleFirst: title.getBoundingClientRect().top < hint.getBoundingClientRect().top,
      title: typography(title), hint: typography(hint)
    };
  };
  const reference = await checkIn.evaluate(style);
  expect(reference.titleFirst).toBe(true);
  expect(await opener.evaluate(style)).toEqual(reference);
  expect((await checkIn.boundingBox())!.y).toBeLessThan((await opener.boundingBox())!.y);
  await opener.evaluate(node => node.scrollIntoView({ block: "center" }));
  await day.screenshot({ path: info.outputPath("capricorn-slideout.png") });
  await opener.click();
  const hours = page.getByRole("dialog", { name: "Planetary Hours", exact: true });
  await expect(hours.locator(".planetary-row")).toHaveCount(24);
  await hours.getByRole("button", { name: "Daily planning", exact: true }).click();
  await expect(hours.locator(".lunar-month-overview h3")).toHaveText("Daily planning · Jan 7");
  await expect(hours.locator(".lunar-month-overview")).toContainText("Courtship · Venus hours");
  await hours.screenshot({ path: info.outputPath("capricorn-planning.png") });
});

test("daily planning retries a temporary outage and handles an unavailable day", async ({ page }) => {
  const daily = "**Love**\n\nCourtship · Venus hours";
  let status = 503;
  await page.route("**/api/calendar-reading?id=daily-*&*", async route => {
    const id = new URL(route.request().url()).searchParams.get("id");
    await route.fulfill({ status, json: status === 200 ? { reading: { id, body: daily, planetarySchedule: { cycles: [], aspects: [] } } } : {} });
  });
  await page.goto("/#calendar?view=day&date=2026-11-01");
  const error = page.getByRole("status").filter({ hasText: "Daily planning couldn’t load." });
  await expect(error).toBeVisible();
  const retry = error.getByRole("button", { name: "Try again", exact: true });
  await expect(retry).toHaveCSS("border-top-style", "none");
  status = 200;
  await retry.click();
  const panel = page.getByRole("region", { name: "Daily planning", exact: true });
  await expect(panel).toContainText("Courtship · Venus hours");
  await expect(panel.locator(".planetary-summary")).toHaveCount(0);
  status = 404;
  const response = page.waitForResponse(response => new URL(response.url()).searchParams.get("id") === "daily-2026-11-01" && response.status() === 404);
  await page.reload();
  await response;
  await expect(page.getByRole("status").filter({ hasText: "Loading daily planning" })).toHaveCount(0);
  await expect(panel).toHaveCount(0);
});

for (const [day, at, ruler, index, width] of [
  ["2027-01-16", "2027-01-16T21:20:00Z", "Venus", 1, 390],
  ["2027-05-08", "2027-05-08T17:00:00Z", "Moon", 0, 1440]
] as const) {
  test("real hour guidance expires at exactness · " + ruler, async ({ page }, info) => {
    test.setTimeout(120_000);
    await page.clock.setFixedTime(new Date(at));
    await page.setViewportSize({ width, height: 950 });
    const response = page.waitForResponse(r => r.url().includes("/api/calendar-reading?id=daily-" + day));
    await page.goto("/#calendar?view=day&date=" + day);
    const schedule = (await (await response).json()).reading.planetarySchedule;
    const peak = schedule.aspects.find((event: { timing?: { heading: string } }) =>
      event.timing?.heading === planetaryHourContacts[ruler][index].heading);
    expect(peak).toBeTruthy();
    await page.locator(".planetary-summary button").click();
    const card = page.locator(".planetary-hours");
    const timing = planetaryHourContacts[ruler][index];
    const entry = page.locator(".planetary-summary");
    const opening = entry.locator(".planetary-summary__preview");
    await expect(opening).toBeVisible();
    expect(timing.body.startsWith((await opening.innerText()).trim())).toBe(true);
    const notice = entry.locator(".planetary-notice");
    await expect(notice).toContainText(timing.heading.replace(/^[🟢🟠]\s*/u, ""));
    const previewBox = (await opening.boundingBox())!;
    await expect(notice.locator(".aspect-badge, svg")).toHaveCount(0);
    const cueBox = (await notice.boundingBox())!;
    expect(cueBox.x).toBeCloseTo(previewBox.x, 0);
    const recurring = ruler === "Moon" ? planetaryHourReadings.rulers.Moon.daytime : planetaryHourReadings.rulers[ruler];
    await expect(card.locator(".planetary-writeup h3")).toHaveText(["Timing Guidance", "Suggested Activities", "Ritual & Manifestation"]);
    const cue = card.locator(".planetary-timing h4");
    await expect(cue).toHaveText(timing.heading.replace(/^[🟢🟠]\s*/u, "") + " · " + peak.title.split(" · ").at(-1));
    await expect(card.locator(".planetary-related,summary.planetary-aspect")).toHaveCount(0);
    await expect(card.locator(".planetary-reading[open] h3")).toHaveText("Ritual & Manifestation");
    await expect(card.locator(".planetary-reading[open] p")).toBeVisible();
    await expect(card.locator(".planetary-timing p")).toBeVisible();
    await expect(card.locator(".planetary-reading p").first()).toBeHidden();
    await expect(card.locator(".planetary-writeup h3").first()).toBeInViewport();
    expect(await card.locator(".planetary-writeup p").allTextContents()).toEqual([timing.body, recurring.schedule, recurring.ritual]);
    await expect(card.locator(".planetary-jump")).toHaveCount(0);
    await expect(card.locator(".planetary-timing")).toBeInViewport();
    await checkHourCard(page, card, info.outputPath(ruler + "-timing.png"));
    await page.clock.setFixedTime(new Date(peak.startsAt));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(card.locator(".planetary-timing h4")).toHaveCount(0);
    await expect(entry.locator(".planetary-notice")).toHaveCount(0);
    await expect(entry.locator(".planetary-summary__preview")).toHaveText(recurring.preview);
    await expect(card.locator(".planetary-aspect")).toContainText(peak.title);
    await expect(card.locator(".planetary-writeup p")).toHaveText([recurring.schedule, recurring.ritual]);
    await page.reload();
    await page.locator(".planetary-summary button").click();
    await expect(card.locator(".planetary-writeup p")).toHaveText([recurring.schedule, recurring.ritual]);
  });
}


test("multiple contacts keep one plain timing warning and a count until each exact time", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2027-01-19T00:30:00Z"));
  await page.goto("/#calendar?view=day&date=2027-01-18");
  const opener = page.locator(".planetary-summary button");
  const notice = opener.locator(".planetary-notice");
  await expect(notice.locator("span")).toHaveText(["Challenging · Moon square Mars", "1 more aspect"]);
  await expect(notice.locator("svg, .aspect-badge")).toHaveCount(0);
  await opener.click();
  const detail = page.locator(".planetary-hours");
  await expect(detail.locator(".planetary-aspect")).toHaveText(["Moon trines Mercury · 7:38 PM","Challenging · Moon square Mars · 8:01 PM"]);
  await expect(detail.locator(".planetary-writeup .planetary-aspect")).toHaveCount(2);
  await expect(detail.locator(".planetary-list .planetary-next")).toContainText("Next Moon hour");
  await expect(detail.locator(".planetary-timing p")).toContainText("I’d postpone");
  await expect(detail.locator(".planetary-related,summary.planetary-aspect")).toHaveCount(0);
  await expect(detail.locator(".planetary-timing p:visible")).toHaveCount(1);
  await expect(detail.locator(".planetary-reading[open] p:visible")).toHaveText(planetaryHourReadings.rulers.Moon.ritual);
  await expect(detail.locator(".planetary-reading:not([open]) h3")).toHaveText("Suggested Activities");
  await page.clock.setFixedTime(new Date("2027-01-19T00:45:00Z"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(notice.locator("span")).toHaveText(["Challenging · Moon square Mars"]);
  await page.clock.setFixedTime(new Date("2027-01-19T01:05:00Z"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(notice).toHaveCount(0);
  await expect(opener.locator(".planetary-summary__preview")).toHaveText(planetaryHourReadings.rulers.Moon.preview);
});

// Dec 16 owner screenshot. A long Sun–Moon article must not lead a Mars hour.
test("a midnight crossing keeps Mars guidance and leaves unrelated aspects on the Calendar", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 856 });
  await page.clock.setFixedTime(new Date("2026-12-16T22:00:00Z"));
  await page.goto("/#calendar?view=day&date=2026-12-16");
  const opener = page.locator(".planetary-summary button");
  await expect(opener.locator(".planetary-ruler")).toHaveText("Sun", { timeout: 45_000 });
  await expect(page.locator(".calendar-planning details, .calendar-planning summary")).toHaveCount(0);
  await opener.click();
  const card = page.locator(".planetary-hours");
  await expect(card.locator("h2")).toHaveText("Sun hour");
  await card.getByRole("button", { name: "View all hours" }).click();
  const mars = card.locator(".planetary-row").filter({ hasText: "Mars hour" }).nth(2);
  await expect(mars).not.toContainText("Sun squares Moon");
  await mars.click();
  await expect(card.locator(".planetary-writeup h3")).toHaveText(["Suggested Activities", "Ritual & Manifestation"]);
  await expect(card.locator(".planetary-writeup p")).toHaveText([planetaryHourReadings.rulers.Mars.schedule, planetaryHourReadings.rulers.Mars.ritual]);
  await expect(card.locator(".planetary-writeup p").first()).toBeInViewport({ ratio: 0.99 });
  await expect(card).not.toContainText("Sun squares Moon");
  await expect(card.locator(".planetary-aspect,.planetary-timing,.planetary-related")).toHaveCount(0);
  await expect(card.locator(".planetary-reading p")).toBeVisible();
  await card.locator(".planetary-reading summary").click();
  await expect(card.locator(".planetary-reading p")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
});
