import { test, type Page } from "@playwright/test";
import { calendarSubscriptionFixture } from "./calendar-subscription-fixture";
import { bundledPublications } from "./bundled-publications";

export function useSubscriptionFixture() {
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
  return () => fixture;
}

export async function openSheet(page: Page, date = "2026-09-21") {
  await page.goto(`/#calendar?date=${date}&view=month`);
  await page.getByRole("button", { name: /Add to your calendar|Calendar subscription link/ }).first().click();
  return page.getByRole("dialog", { name: /Add to your calendar|Your calendar link is ready/ });
}
