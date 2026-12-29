import { calendarEventPreview } from "../../apps/web/src/content/skySunSummaryExcerpt";
import { expect, test } from "@playwright/test";
import type { IncomingMessage, ServerResponse } from "node:http";
import calendarHandler from "../../api/calendar";
import skyHandler from "../../api/sky";
import { calendar2027ApprovedCopyCases, installCalendarApprovedSnapshot, unfoldCalendarDescription, visiblePassage } from "../helpers/calendar-2027-approved-copy";
import { calendarSubscriptionFixture } from "../helpers/calendar-subscription-fixture";
import { bundledSkyPublications } from "../helpers/bundled-publications";
import { readerResponse } from "../helpers/reader-response";
import { isSkyListPublicationKey } from "../../apps/web/src/content/skyListPublicationScope";
import { calendarFeedCategories } from "../../apps/web/src/features/calendar/calendarSubscription";
import { canonicalPublicationLedger, publicationLedgerTag } from "../../apps/web/src/services/publicationLedgerTransport";

const { cases, snapshot } = await calendar2027ApprovedCopyCases();
let fixture: Awaited<ReturnType<typeof calendarSubscriptionFixture>>;
let feedEntries: string[];
test.beforeAll(async () => {
  fixture = await calendarSubscriptionFixture(); await installCalendarApprovedSnapshot(fixture.db, snapshot);
  const include = calendarFeedCategories.filter(category => category !== "daily-guidance");
  const created = await fixture.invoke("/api/calendar-subscriptions", "POST", { include, reminder: "None", timeZone: "America/New_York" });
  expect(created.status).toBe(201);
  const subscription = created.json().subscription;
  const feed = await fixture.invoke(`/feed/${subscription.token}.ics`);
  expect(feed.status).toBe(200);
  feedEntries = feed.body.replace(/\r\n[ \t]/gu, "").split("BEGIN:VEVENT");
});
test.afterAll(async () => { await fixture.close(); });

for (const [index, item] of cases.entries()) test(`complete approved text ${item.event.startsAt.slice(0, 10)} ${item.event.title}`, async ({ page }, info) => {
  test.setTimeout(90000);
  const { event, units } = item;
  const paired = event.type === "aspect" && units.length === 2;
  if (paired) {
    expect(item.sourceKeys.map(key => key.split(".")[2])).toEqual(["north-node", "south-node"]);
  }
  // Both approved node identities remain required. One shared passage is
  // displayed once, while independently authored poles retain both labels.
  const shared = paired && units[0] === units[1];
  const passages = shared ? [units[0]] : units;
  const checkComplete = (text: string) => {
    for (const unit of passages) expect(text).toContain(unit);
    if (shared) expect(text.split(units[0])).toHaveLength(2);
  };
  await page.setViewportSize({ width: index % 2 ? 390 : 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(theme => {
    localStorage.setItem("tldrastro:theme", theme);
    localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({ label: "Synthetic New York", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York" }));
  }, index % 4 < 2 ? "light" : "dark");
  // The Vite preview serves UI assets; use the actual calculation handlers for
  // native article reloads rather than an HTML response at an API URL.
  for (const [path, handler] of [["calendar", calendarHandler], ["sky", skyHandler]] as const) {
    await page.route(`**/api/${path}?*`, async route => {
      const response = { statusCode: 200, body: "", setHeader() {}, end(value: string) { this.body = value; } };
      await handler({ method: "GET", url: route.request().url() } as IncomingMessage, response as unknown as ServerResponse);
      await route.fulfill({ status: response.statusCode, contentType: "application/json", body: response.body });
    });
  }
  await bundledSkyPublications(page);
  await page.route("**/api/content-reader", async route => {
    const requested: string[] | undefined = route.request().postDataJSON()?.keys;
    await route.fulfill({ json: readerResponse(snapshot.rows.filter(r => !requested || requested.includes(r.content_key)), snapshot.publications) });
  });
  await page.route(/\/api\/content-publications(?:\?|$)/, async route => {
    const scoped = new URL(route.request().url()).searchParams.get("scope") === "sky-list";
    const publications = canonicalPublicationLedger(scoped ? snapshot.publications.filter(r => isSkyListPublicationKey(r.content_key)) : snapshot.publications);
    await route.fulfill({ headers: { etag: await publicationLedgerTag(publications) }, json: {
      schema: scoped ? "tldr-sky-list-publications/v1" : "tldr-publications/v1", publications
    } });
  });
  await page.route("**/api/calendar-reading?*", async route => {
    const url = new URL(route.request().url()); const result = await fixture.invoke(url.pathname + url.search);
    await route.fulfill({ status: result.status, headers: result.headers, body: result.body });
  });
  const response = await fixture.invoke(`/api/calendar-reading?${new URLSearchParams({ id: event.id, date: event.dateKey, timeZone: "America/New_York" })}`);
  expect(response.status).toBe(200);
  const reading = response.json().reading;
  checkComplete(reading.body);
  const entry = feedEntries.find(entry => entry.includes(`event=${encodeURIComponent(event.id)}`));
  expect(entry).toBeTruthy();
  const description = unfoldCalendarDescription(entry!);
  checkComplete(description);
  await page.goto(`/?date=${event.dateKey}#calendar?view=day&date=${event.dateKey}`);
  const name = event.type === "aspect" ? new RegExp(`${event.planets![0]}.*${event.planets![1]}`) : new RegExp(event.type === "station" ? `Chiron.*stations.*${event.direction}` : "Chiron enters Taurus");
  const card = page.locator('[aria-label="Selected lunar day"]').getByRole("button", { name }).first();
  await expect(card).toBeVisible({ timeout: 60000 });
  if (event.type !== "ingress") {
    // The calendar shows the approved opening. The article, reload, export
    // and feed below must still carry every complete approved source.
    const combined = passages.map((unit, i) => {
      if (passages.length === 1) return unit;
      const [, , pole, aspect] = item.sourceKeys[i].split(".");
      expect(pole).toBe(i === 0 ? "north-node" : "south-node");
      return (i === 0 ? "North" : "South") + " Node (" + aspect + "): " + unit;
    }).join("\n\n");
    const preview = visiblePassage(calendarEventPreview(combined));
    await expect.poll(async () => visiblePassage(await card.locator(".calendar-stoic-card__excerpt").innerText())).toBe(preview);
  }
  await card.click();
  const article = page.locator(".sky-detail-article");
  const expectComplete = async (surface: typeof article) => {
    for (const unit of passages) {
      await expect.poll(async () => visiblePassage(await surface.innerText())).toContain(visiblePassage(unit));
    }
    if (shared) expect(visiblePassage(await surface.innerText()).split(visiblePassage(units[0]))).toHaveLength(2);
  };
  await expect(article).toBeVisible({ timeout: 60000 });
  await expectComplete(article);
  await page.screenshot({ path: `test-results/calendar-2027-reading-${index + 1}.png`, fullPage: true, animations: "disabled" });
  await page.reload();
  // A cold native event route reconstructs the dated placement in the Swiss
  // worker. Wait for that article, as for the calculated Calendar card above,
  // before applying the unchanged complete-copy assertions.
  await expect(article).toBeVisible({ timeout: 60000 });
  await expectComplete(article);
  const exportLink = new URL(reading.url);
  await page.goto(exportLink.pathname + exportLink.search + exportLink.hash);
  const dialog = page.getByRole("dialog", { name: event.title, exact: true });
  await expect(dialog).toBeVisible();
  await expectComplete(dialog);
  await info.attach("approved-source-parity", { body: JSON.stringify({ date: event.dateKey, title: event.title, sourceKeys: item.sourceKeys, completePassages: units.length, calendar: "pass", reload: "pass", exportedReading: "pass" }), contentType: "application/json" });
});
