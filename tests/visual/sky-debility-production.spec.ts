import { expect, test } from "@playwright/test";
import { skyDignitySummary } from "../../apps/web/src/content/skyDebilityCopy";
import { expectEffortCardSpacing } from "./sky-debility-layout";

// Read-only production verification after the exact merge commit deploys.
// No mocked responses, credentials, CMS writes, or injected sky positions.
for (const width of [390, 1440]) for (const theme of ["light", "dark"]) test(`public deployed dignity lists ${width} ${theme}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 });
  await page.clock.setFixedTime(new Date("2026-09-17T16:00:00.000Z"));
  await page.addInitScript(theme => localStorage.setItem("tldrastro:theme", theme), theme);
  await page.goto("https://tldrastro.vercel.app/#sky");
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
  const card = page.locator(".sky-debility-ledger:visible").first();
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card.locator("h3, h4")).toHaveText([skyDignitySummary.title, "In detriment", "In fall"]);
  await expect(card.locator(".sky-debility-group > p")).toHaveCount(0);
  const help = card.getByRole("button", { name: skyDignitySummary.helpTitle, exact: true });
  await help.click();
  const dialog = page.getByRole("dialog", { name: skyDignitySummary.helpTitle, exact: true });
  await expect(dialog).toContainText(/detriment/i);
  await expect(dialog).toContainText(/fall/i);
  await page.keyboard.press("Escape");
  await expect(help).toBeFocused();
  const spacing = await expectEffortCardSpacing(card);
  await test.info().attach("rendered-dignity-spacing", { body: JSON.stringify(spacing, null, 2), contentType: "application/json" });
  await expect(card.getByRole("list", { name: "In detriment" }).getByRole("link").locator("strong")).toHaveText(["Venus in Scorpio"]);
  await expect(card.getByRole("list", { name: "In fall" }).getByRole("link").locator("strong")).toHaveText(["Mars in Cancer", "Saturn Rx in Aries"]);
  await expect(card.getByRole("link")).toHaveCount(3);
  await expect(card.locator(".sky-debility-card__topic")).toHaveText([
    "Love, beauty, money & values", "Desire, action & conflict", "Time, limits & commitments"
  ]);
  for (const placement of ["venus/scorpio", "mars/cancer", "saturn/aries"]) {
    await expect(card.locator(`.sky-debility-card[href="#sky/placement/${placement}"]`)).toBeVisible();
  }
  expect(await card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await card.screenshot({ path: `test-results/dignity-production-${width}-${theme}.png` });
});
