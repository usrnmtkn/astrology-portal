import { planetaryHourReadings, planetaryHourContacts } from "../../api/_lib/calendar-planetary-hour-readings";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { IncomingMessage, ServerResponse } from "node:http";
import calendarHandler from "../../api/calendar";
import skyHandler from "../../api/sky";
import { calendarSubscriptionFixture } from "../helpers/calendar-subscription-fixture";
import { bundledPublications, bundledSkyPublications } from "../helpers/bundled-publications";
import { calendarReadingUrl } from "../../apps/web/src/features/calendar/calendarFeedPreview";
import { moonSignTransitionForPair } from "../../src/shared/features/calendar/moonSignTransitions";
let fixture: Awaited<ReturnType<typeof calendarSubscriptionFixture>>;
test.beforeEach(async ({ page }) => {
  fixture = await calendarSubscriptionFixture();
  await bundledPublications(page);
  await page.route("**/api/admin/**", async route => {
    if (!route.request().url().includes("calendar-feed-events")) return route.fulfill({ json: { ok: true, rows: [], nextCursor: null, publications: [], statuses: [], definitions: [], sources: [], variables: [], totals: {}, items: [] } });
    const result = await fixture.invoke(new URL(route.request().url()).pathname, route.request().method(), route.request().postDataJSON() ?? undefined, route.request().headers());
    await route.fulfill({ status: result.status, headers: result.headers, body: result.body });
  });
  await page.route("**/api/calendar-subscriptions", async route => {
    const result = await fixture.invoke("/api/calendar-subscriptions", route.request().method(), route.request().postDataJSON(), route.request().headers());
    await route.fulfill({ status: result.status, headers: result.headers, body: result.body });
  });
  await page.route("**/feed/*.ics", async route => {
    const result = await fixture.invoke(new URL(route.request().url()).pathname, route.request().method(), undefined, route.request().headers());
    await route.fulfill({ status: result.status, headers: result.headers, body: result.body });
  });
  await page.route("**/api/calendar-reading?*", async route => {
    const url = new URL(route.request().url());
    const result = await fixture.invoke(url.pathname + url.search);
    await route.fulfill({ status: result.status, headers: result.headers, body: result.body });
  });
  await page.addInitScript(() => {
    localStorage.setItem("tldrastro:contentAdminSecret", "fixture-owner");
    localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({ label: "New York", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York" }));
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
});
test.afterEach(async () => fixture.close());

async function openSheet(page: Page, date = "2026-09-21") {
  await page.goto(`/#calendar?date=${date}&view=month`);
  await page.getByRole("button", { name: /Add to your calendar|Calendar subscription link/ }).first().click();
  return page.getByRole("dialog", { name: /Add to your calendar|Your calendar link is ready/ });
}
for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
  test(`free unique subscription, persistent preferences and real feed ${theme} ${width}`, async ({ page }, testInfo) => {
    test.setTimeout(90000);
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize({ width, height: 950 });
    await page.addInitScript(value => localStorage.setItem("tldrastro:theme", value), theme);
    const sheet = await openSheet(page);
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveText("Add to your calendar");
    await expect(sheet.locator(".calendar-subscribe__label")).toHaveText(["Include", "Remind me"]);
    await page.screenshot({ path: `test-results/calendar-subscriptions-options-${theme}-${width}.png` });
    await expect(sheet).not.toContainText("$11.99");
    await sheet.getByRole("button", { name: "Day before", exact: true }).click();
    await sheet.getByRole("button", { name: "Create my calendar link" }).click();
    await expect(sheet.getByText("Your calendar link is ready", { exact: true })).toBeVisible();
    await expect(sheet).not.toContainText("You're subscribed");
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveCount(1);
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveCSS("font-family", /Newsreader/);
    await expect(sheet.getByRole("heading", { level: 2 })).toHaveCSS("font-size", width <= 800 ? "30px" : "36px");
    await expect(sheet.getByRole("heading", { level: 2 })).toBeFocused();
    const url = await sheet.getByRole("textbox", { name: "Calendar subscription URL" }).inputValue();
    expect(url).toMatch(/\/feed\/[A-Za-z0-9_-]{43}\.ics$/);
    await expect(sheet.getByRole("link", { name: "Open Apple Calendar" })).toHaveAttribute("href", url.replace(/^https?:/, "webcal:"));
    expect(new URL((await sheet.getByRole("link", { name: "Open Google Calendar" }).getAttribute("href"))!).searchParams.get("cid")).toBe(url.replace(/^https?:/, "webcal:"));
    const response = await page.evaluate(async url => { const response = await fetch(url); return { status: response.status, type: response.headers.get("content-type"), body: await response.text() }; }, url);
    expect(response.status).toBe(200); expect(response.type).toContain("text/calendar"); expect(response.body).toContain("BEGIN:VCALENDAR"); expect(response.body).toContain("TRIGGER:-P1D");
    await page.screenshot({ path: `test-results/calendar-subscriptions-${theme}-${width}.png` });
    expect(await sheet.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
    await sheet.getByRole("button", { name: "Close calendar subscription" }).click();
    await page.reload();
    await page.getByRole("button", { name: "Calendar subscription link", exact: true }).first().click();
    await expect(sheet.getByRole("button", { name: "Day before", exact: true })).toHaveAttribute("aria-pressed", "true");
    await sheet.getByRole("button", { name: "Save calendar preferences" }).click();
    await expect(sheet.getByRole("textbox", { name: "Calendar subscription URL" })).toHaveValue(url);
    expect(errors).toEqual([]);
  });
}
test("creation failure preserves choices and never reports success", async ({ page }) => {
  test.setTimeout(90000);
  const sheet = await openSheet(page);
  fixture.setStorageFailure(true);
  await sheet.getByRole("button", { name: "Create my calendar link" }).click();
  await expect(sheet.getByRole("alert")).toBeVisible();
  await expect(sheet.getByText("Your calendar link is ready", { exact: true })).toHaveCount(0);
  fixture.setStorageFailure(false);
  await sheet.getByRole("button", { name: "Create my calendar link" }).click();
  await expect(sheet.getByText("Your calendar link is ready", { exact: true })).toBeVisible();
});

test("a day with two void windows shows both and subscriptions can exclude them", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 950 });
  await page.goto("/#calendar?date=2026-08-13&view=day");
  await expect(page.getByRole("button", { name: "Moon void of course", exact: true })).toHaveCount(2, { timeout: 45_000 });
  const sheet = await openSheet(page, "2026-08-13");
  const option = sheet.getByRole("switch", { name: "Void-of-course Moon", exact: true });
  await expect(option).toHaveAttribute("aria-checked", "true");
  await option.click();
  await sheet.getByRole("button", { name: "Create my calendar link" }).click();
  const url = await sheet.getByRole("textbox", { name: "Calendar subscription URL" }).inputValue();
  await sheet.getByRole("button", { name: "Close calendar subscription" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Calendar subscription link", exact: true }).first().click();
  await expect(option).toHaveAttribute("aria-checked", "false");
  const feed = await page.evaluate(async url => (await fetch(url)).text(), url);
  expect(feed).toContain("BEGIN:VCALENDAR");
  expect(feed).not.toContain("CATEGORIES:void-moons");
});

// Scroll the real sheet at the reader's height before taking a full-card
// screenshot. A locator taller than its scrolling ancestor can otherwise
// capture the page behind the sheet instead of the remainder of the reading.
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
    const feed = await page.evaluate(async url => {
      const response = await fetch(url);
      return { status: response.status, body: await response.text() };
    }, url);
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

test("2027 subscriptions export every selected event and open a quarter reading", async ({ page }) => {
  test.setTimeout(90000);
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  const sheet = await openSheet(page, "2027-04-14");
  await expect(sheet.getByRole("switch", { name: "Moon phases & eclipses", exact: true })).toHaveAttribute("aria-checked", "true");
  await expect(sheet).toContainText("New, full, first and last quarter Moons");
  await sheet.getByRole("switch", { name: "Moon sign changes", exact: true }).click();
  await sheet.getByRole("switch", { name: "All aspects", exact: true }).click();
  await sheet.getByRole("button", { name: "Create my calendar link" }).click();
  const input = sheet.getByRole("textbox", { name: "Calendar subscription URL" });
  await expect(input).toBeVisible();
  const url = await input.inputValue();
  const response = await page.evaluate(async url => { const response = await fetch(url); return { status: response.status, body: await response.text() }; }, url);
  expect(response.status).toBe(200);
  const entries = response.body.replace(/\r\n /gu, "").split("BEGIN:VEVENT");
  for (const title of ["Chiron enters Taurus", "Chiron stations direct", "Chiron stations retrograde", "Sun conjunction Chiron", "Jupiter opposition North Node", "Venus conjunction North Node"]) {
    expect(entries.some(entry => entry.includes(`SUMMARY:${title}\r\n`) && entry.includes("DTSTART:2027"))).toBe(true);
  }
  const quarters = entries.filter(entry => /SUMMARY:(?:First|Last) Quarter Moon/u.test(entry) && entry.includes("DTSTART:2027"));
  expect(quarters).toHaveLength(24);
  const quarter = quarters[0];
  const title = quarter.match(/\r\nSUMMARY:([^\r]+)/)![1];
  const link = new URL(quarter.match(/\r\nURL:([^\r]+)/)![1]);
  await page.goto(link.pathname + link.search + link.hash);
  const reading = page.getByRole("dialog", { name: title, exact: true });
  await expect(reading).toBeVisible();
  const body = await reading.locator(".calendar-reading__body").innerText();
  expect(body.trim()).toBeTruthy();
  expect(quarter).toContain(`DESCRIPTION:${body.replace(/\\/gu, "\\\\").replace(/\n/gu, "\\n").replace(/;/gu, "\\;").replace(/,/gu, "\\,")}`);
  await page.reload();
  await expect(reading).toBeVisible();
  await expect(reading.locator(".calendar-reading__body")).toHaveText(body);
  expect(errors).toEqual([]);
});

test("2027 Chiron ingress opens its calculated Sky reading and survives reload", async ({ page }) => {
  test.setTimeout(90000);
  await bundledSkyPublications(page);
  // Vite preview serves assets, not calculation APIs. Keep this native event
  // route on the real calculation handlers, as in the approved-copy audit.
  for (const [path, handler] of [["calendar", calendarHandler], ["sky", skyHandler]] as const) {
    await page.route(`**/api/${path}?*`, async route => {
      const response = { statusCode: 200, body: "", setHeader() {}, end(value: string) { this.body = value; } };
      await handler({ method: "GET", url: route.request().url() } as IncomingMessage, response as unknown as ServerResponse);
      await route.fulfill({ status: response.statusCode, contentType: "application/json", body: response.body });
    });
  }
  await page.goto("/#calendar?date=2027-04-14&view=day");
  await page.getByRole("button", { name: "Chiron enters Taurus", exact: true }).click();
  await expect(page).toHaveURL(/#sky\/event\/ingress\/chiron\/taurus\/at\//);
  const eventUrl = page.url();
  expect(eventUrl).toContain("2027-04-14");
  await expect(page.locator(".sky-detail-article")).toBeVisible({ timeout: 60000 });
  await expect(page.locator("#sky-detail-title")).toHaveText("Chiron in Taurus");
  await page.reload();
  await expect(page).toHaveURL(eventUrl);
  await expect(page.locator(".sky-detail-article")).toBeVisible({ timeout: 60000 });
  await expect(page.locator("#sky-detail-title")).toHaveText("Chiron in Taurus");
});

for (const width of [390, 1440]) for (const theme of ["light", "dark"]) test(`complete feed readings and links ${theme} ${width}`, async ({ page }, testInfo) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width, height: 950 });
  await page.addInitScript(value => localStorage.setItem("tldrastro:theme", value), theme);
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  const fullBody = "Published first sentence. Second sentence. Third sentence.\n\nFourth sentence remains in the app. The complete final sentence is preserved.";
  const result = await fixture.invoke("/api/admin/calendar-feed-events", "POST", { action: "publish", event: {
    title: "Community calendar reading", description: fullBody, start: "2026-09-21", end: "2026-09-22", allDay: true, category: "key", url: ""
  } }, { authorization: "Bearer fixture-owner" });
  expect(result.status).toBe(201);
  const id = `event-${result.json().event.id}`;
  const sub = (await fixture.invoke("/api/calendar-subscriptions", "POST", { include: ["key"], reminder: "None", timeZone: "America/New_York" })).json().subscription;
  const feed = (await fixture.invoke(`/feed/${sub.token}.ics`)).body.replace(/\r\n /gu, "");
  const entry = feed.split("BEGIN:VEVENT").find(part => part.includes(`UID:${id}@tldrastro`))!;
  expect(entry).toContain("Published first sentence. Second sentence. Third sentence.");
  expect(entry).toContain("Fourth sentence");
  expect(entry).toContain("The complete final sentence is preserved.");
  const link = new URL(entry.match(/\r\nURL:([^\r]+)/)![1]);
  expect(entry).toContain(`Read more: ${link.href}`);
  await page.goto(link.pathname + link.search + link.hash);
  const dialog = page.getByRole("dialog", { name: "Community calendar reading" });
  await expect(dialog.getByRole("heading", { level: 2 })).toHaveText("Community calendar reading");
  await expect(dialog.locator(".calendar-reading__body")).toContainText("Published first sentence.");
  await expect(dialog.locator(".calendar-reading__body")).toContainText("The complete final sentence is preserved.");
  expect(await dialog.locator("h1,h2,h3").allTextContents()).toEqual(["Community calendar reading"]);
  const typography = await dialog.getByRole("heading").evaluate(node => {
    const properties = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "margin", "textTransform", "textAlign"];
    const snapshot = (element: Element) => Object.fromEntries(properties.map(key => [key, getComputedStyle(element)[key as any]]));
    return snapshot(node);
  });
  await testInfo.attach("linked-reading-typography", { body: JSON.stringify(typography), contentType: "application/json" });
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: `test-results/calendar-linked-reading-${theme}-${width}.png` });
  await page.reload(); await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0); expect(page.url()).not.toContain("&event=");
  await page.getByRole("button", { name: "Moon enters Aquarius", exact: true }).click();
  await expect(page).toHaveURL(/#sky\/event\/ingress\/moon\/aquarius\/at\//);
  const ordinary = page.locator(".sky-detail-article");
  await expect(ordinary.locator("#sky-detail-title")).toHaveText("Moon enters Aquarius");
  const moonBody = moonSignTransitionForPair("Capricorn", "Aquarius");
  expect(moonBody).toBeTruthy();
  await expect(ordinary.locator(".article-body-inner").first().locator("p")).toHaveText(moonBody!.split(/\n\s*\n/u));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Close detail", exact: true }).click();
  const weekly = new URL(calendarReadingUrl("https://example.com", "2026-09-21", "week-2026-09-21", "America/New_York"));
  await page.goto(weekly.pathname + weekly.search + weekly.hash);
  const weekDialog = page.getByRole("dialog", { name: "Weekly emotional forecast" });
  await expect(weekDialog).toContainText("A Full Moon in Aries arrives this week,");
  await expect(weekDialog).toContainText("before turning one intense moment into a final verdict.");
  expect(await weekDialog.getByRole("heading", { name: "Weekly emotional forecast", level: 2, exact: true }).evaluate(node => {
    const style = getComputedStyle(node);
    return Object.fromEntries(["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "margin", "textTransform", "textAlign"].map(key => [key, style[key as any]]));
  })).toEqual(typography);
  await page.goBack(); await expect(dialog).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("event links show loading, recover after an outage, and handle missing events", async ({ page }) => {
  test.setTimeout(90000);
  let release: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/calendar-reading?*", async route => { await held; await route.fallback(); });
  const link = new URL(calendarReadingUrl("https://example.com", "2026-09-21", "week-2026-09-21", "UTC"));
  fixture.setStorageFailure(true);
  await page.goto(link.pathname + link.search + link.hash);
  await expect(page.getByRole("status").filter({ hasText: "Loading event reading…" })).toBeVisible();
  release!();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("This reading could not load");
  fixture.setStorageFailure(false);
  await page.getByRole("dialog").getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Weekly emotional forecast" })).toBeVisible();
  await page.goto(link.pathname + link.search + link.hash.replace("event=week-2026-09-21", "event=event-00000000-0000-4000-8000-000000000000"));
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("This calendar event is not available.");
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
for (const width of [390, 1440]) for (const theme of ["light", "dark"]) test(`owner can draft, publish, edit and cancel an event ${theme} ${width}`, async ({ page }, testInfo) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width, height: 950 });
  await page.addInitScript(value => localStorage.setItem("tldrastro:studio-theme", value), theme);
  const created = await fixture.invoke("/api/calendar-subscriptions", "POST", { include: ["key"], reminder: "None", timeZone: "UTC" });
  const feedPath = `/feed/${created.json().subscription.token}.ics`;
  await page.goto("/admin/content#calendar-writeups?view=subscription-events");
  const editor = page.getByRole("region", { name: "Subscription events", exact: true });
  await expect(editor.getByRole("heading", { name: "Subscription events", level: 2 })).toBeVisible();
  await expect(page.locator(".admin-dashboard")).toHaveAttribute("data-studio-theme", theme);
  await expect(editor.getByText("No subscription events yet.", { exact: false })).toBeVisible();
  await page.screenshot({ path: `test-results/calendar-subscription-events-empty-${theme}-${width}.png` });
  const typography = await editor.getByRole("heading").evaluate(node => {
    const style = getComputedStyle(node); return Object.fromEntries(["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "margin", "textTransform", "textAlign"].map(key => [key, style[key as any]]));
  });
  await testInfo.attach("studio-heading-typography", { body: JSON.stringify(typography), contentType: "application/json" });
  await editor.getByRole("button", { name: "Add event", exact: true }).click();
  await editor.getByLabel("Event title", { exact: true }).fill("Community calendar session");
  await editor.getByLabel("Description", { exact: true }).fill("First complete sentence.\n\nFinal complete sentence.");
  await editor.getByLabel("All day", { exact: true }).check();
  await editor.getByLabel("Starts", { exact: true }).fill("2026-10-04");
  await editor.getByLabel("Ends", { exact: true }).fill("2026-10-05");
  await editor.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(editor.getByRole("status")).toContainText("Draft saved");
  expect((await fixture.invoke(feedPath)).body).not.toContain("Community calendar session");
  await editor.getByRole("button", { name: "Save & publish", exact: true }).click();
  await expect(editor.getByRole("status")).toContainText("Event published");
  const first = await fixture.invoke(feedPath); expect(first.body).toContain("Community calendar session"); expect(first.body).toContain("Final complete sentence.");
  await editor.getByLabel("Description", { exact: true }).fill("Revised first complete sentence.\n\nRevised final complete sentence.");
  await editor.getByRole("button", { name: "Save & publish", exact: true }).click();
  await expect(editor.getByRole("status")).toContainText("Event published");
  const revised = (await fixture.invoke(feedPath)).body.replace(/\r\n /gu, "");
  expect(revised).toContain("DESCRIPTION:Revised first complete sentence.\\n\\nRevised final complete sentence.");
  await expect(editor.getByLabel("Description", { exact: true })).toHaveValue("Revised first complete sentence.\n\nRevised final complete sentence.");
  await editor.getByRole("heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: `test-results/calendar-subscription-events-published-${theme}-${width}.png` });
  expect(await editor.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  await editor.getByRole("button", { name: "Cancel event", exact: true }).click();
  await expect(editor.getByRole("status")).toContainText("Event cancelled");
  expect((await fixture.invoke(feedPath)).body).toContain("STATUS:CANCELLED");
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
