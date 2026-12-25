import { expect, test } from "../helpers/polish-test";
import { bundledSkyPublications } from "../helpers/bundled-publications";

for (const width of [390, 1440]) for (const theme of ["light", "dark"]) test(`Sky dignity requires two planets ${width} ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 });
  await page.clock.setFixedTime(new Date("2026-11-12T17:00:00Z"));
  await page.addInitScript(value => localStorage.setItem("tldrastro:theme", value), theme);
  await bundledSkyPublications(page);
  await page.route("**/api/calendar?**", route => route.fulfill({ json: { ok: true, calendar: { days: [] } } }));
  const section = page.locator(".sky-debility-ledger");
  const placements = page.locator(".sky-placement-group .planet-placement-row");

  // The real ephemeris supplies two distinct qualifying planets on this date.
  await page.goto("/?date=2009-10-15#sky");
  await expect(section.locator(".sky-debility-card")).toHaveCount(2, { timeout: 60_000 });
  await expect(section.locator(".sky-debility-card strong")).toHaveText(["Sun in Libra", "Mars in Cancer"]);
  await expect(section.getByRole("region", { name: "In detriment", exact: true })).toContainText("None on this date.");
  await expect(section.getByRole("list", { name: "In fall" }).getByRole("link")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "What is dignity?", exact: true })).toBeVisible();
  await page.reload();
  await expect(section.locator(".sky-debility-card")).toHaveCount(2, { timeout: 60_000 });

  // Only Saturn qualifies on the reported date. Its normal placement remains.
  await page.goto("/?date=2026-11-12#sky");
  await expect(placements).toHaveCount(14, { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Read more about Saturn Rx in Aries", exact: true })).toBeVisible();
  await expect(section).toHaveCount(0);
  await expect(page.getByRole("button", { name: "What is dignity?", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(placements).toHaveCount(14, { timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Read more about Saturn Rx in Aries", exact: true })).toBeVisible();
  await expect(section).toHaveCount(0);
  await expect(page.getByRole("button", { name: "What is dignity?", exact: true })).toHaveCount(0);
});

test("Changing the Sky date updates both groups without navigating away", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-09-08T16:00:00Z"));
  await bundledSkyPublications(page);
  await page.route("**/api/calendar?**", route => route.fulfill({ json: { ok: true, calendar: { days: [] } } }));
  await page.goto("/#sky");
  const section = page.locator(".sky-debility-ledger");
  const detriment = section.getByRole("region", { name: "In detriment", exact: true });
  const fall = section.getByRole("list", { name: "In fall" });
  await expect(detriment.locator(".sky-debility-empty")).toHaveText("None on this date.", { timeout: 60_000 });
  await expect(fall.getByRole("link").locator("strong")).toHaveText(["Mars in Cancer", "Saturn Rx in Aries"]);
  const trigger = page.locator("#header-date-trigger");
  const picker = page.getByRole("dialog", { name: "Date and location" });
  await trigger.click();
  await picker.getByRole("tab", { name: "Date", exact: true }).click();
  await picker.getByRole("gridcell", { name: "Thursday, September 17, 2026" }).click();
  await picker.getByRole("button", { name: "Apply date" }).click();
  await expect(detriment.getByRole("link").locator("strong")).toHaveText(["Venus in Scorpio"]);
  await expect(fall.getByRole("link").locator("strong")).toHaveText(["Mars in Cancer", "Saturn Rx in Aries"]);
  await trigger.click();
  await picker.getByRole("tab", { name: "Today", exact: true }).click();
  await expect(detriment.locator(".sky-debility-empty")).toHaveText("None on this date.");
  await expect(detriment.getByRole("link")).toHaveCount(0);
});
