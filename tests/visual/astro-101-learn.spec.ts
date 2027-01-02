import { expect, test } from "@playwright/test";
import { readFileSync } from 'node:fs';
import { educationReaderResponse } from '../helpers/astro101-reader-fixture';
import { readerResponse } from '../helpers/reader-response';
import { expectMenuTheme } from '../helpers/menu-theme';

const educationPackage = JSON.parse(readFileSync('data/astro-101/astro-101-rows.json', 'utf8'));

// Exercise the real reader projection with isolated storage. Fixture publication
// does not change the source package's review status or publish any owner copy.
const lessons = educationPackage.rows.map((row, index) => ({ ...row,
  id: `aaaaaaaa-aaaa-aaaa-aaaa-${String(index + 1).padStart(12, '0')}`,
  surface: 'education', status: 'LIVE', lane: 'serving', review_state: null, updated_at: '2026-09-19T12:00:00Z'
}));
test.beforeEach(async ({ page }) => {
  await page.route('**/rest/v1/**', route => route.fulfill({ json: [] }));
  await page.route('**/api/content-reader', async route => {
    const query = route.request().postDataJSON();
    if (query.prefix !== 'education/astro-101/') return route.fulfill({ json: readerResponse([]) });
    const response = await educationReaderResponse(query, lessons);
    await route.fulfill({ status: response.status, contentType: 'application/json', body: await response.text() });
  });
});

test("Learn keeps prose around embedded lists and renders separate lists once", async ({ page }) => {
  const original = lessons.find(row => row.facts.slug === "/learn/astro-101/what-is-a-birth-chart");
  const blocks = [
    { heading: "Mixed", body: "Opening paragraph.\n\n- First item.\n- Second item.\n\nAfter the list.",
      list: [{ ordered: false, items: ["First item.", "Second item."] }] },
    { heading: "Steps", body: "1. First step.\n2. Last step.\n\nClosing paragraph.",
      list: [{ ordered: true, items: ["First step.", "Last step."] }] },
    { heading: "Separate", body: "A separate introduction.", list: [{ ordered: false, items: ["Extra item."] }] },
    { heading: "List only", list: [{ ordered: true, items: ["Standalone item."] }] }
  ];
  const lesson = { ...original, sections: { ...original.sections, blocks } };
  await page.route("**/api/content-reader", async route => {
    const query = route.request().postDataJSON();
    if (query.prefix !== "education/astro-101/") return route.fallback();
    const response = await educationReaderResponse(query, [lesson]);
    await route.fulfill({ status: response.status, json: await response.json() });
  });
  await page.goto(lesson.facts.slug);
  const sections = page.locator(".learn-article-body .article-section");
  await expect(sections.locator(":scope > p, :scope > ul > li, :scope > ol > li")).toHaveText([
    "Opening paragraph.", "First item.", "Second item.", "After the list.",
    "First step.", "Last step.", "Closing paragraph.", "A separate introduction.", "Extra item.", "Standalone item."
  ]);
  await expect(sections.locator("ul.learn-article-list")).toHaveCount(2);
  await expect(sections.locator("ol.learn-article-list")).toHaveCount(2);
  await page.reload();
  await expect(sections.getByText("Opening paragraph.", { exact: true })).toBeVisible();
  await expect(sections.getByText("Closing paragraph.", { exact: true })).toBeVisible();
});

test("Learn hub is reachable from the overflow menu", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("navigation", { name: "Primary navigation" }).getByRole("button", { name: "Learn" })).toHaveCount(0);
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("menuitem", { name: "Learn", exact: true }).click();
  await expect(page).toHaveURL(/\/learn\/?$/);
  await expect(page.getByRole("menu", { name: "Site menu" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Astro 101", level: 1 })).toBeVisible({ timeout: 60_000 });
});

test("Learn hub uses the canvas index card decks", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/learn");
  const learnPage = page.locator(".learn-page");
  await expect(learnPage).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".learn-layout")).toBeVisible();
  await expect(learnPage.getByRole("heading", { level: 1 })).toHaveText("Astro 101");

  const headingTags = await learnPage.locator("h1, h2, h3, h4, h5, h6").evaluateAll((nodes) =>
    nodes.map((node) => node.tagName)
  );
  expect(headingTags[0]).toBe("H1");
  expect(headingTags.slice(1).every((tag) => tag !== "H1")).toBeTruthy();

  await expect(learnPage.getByRole("heading", { name: "The twelve zodiac signs", level: 2 })).toBeVisible();
  await expect(learnPage.getByRole("heading", { name: "The aspects", level: 2 })).toBeVisible();
  await expect(learnPage.getByRole("heading", { name: "The twelve houses", level: 2 })).toBeVisible();
  await expect(learnPage.getByRole("heading", { name: "References", level: 2 })).toBeVisible();

  const lilith = learnPage.locator("#learn-points .learn-index-card__title").filter({ hasText: /Lilith/ });
  await expect(lilith).toHaveText("Lilith");

  const aries = learnPage.getByRole("region", { name: "The twelve zodiac signs" }).getByRole("button", { name: /Aries/ });
  await expect(aries).toBeVisible();
  await expect(aries).toContainText("Cardinal");
  await expect(aries).toContainText("Fire");

  const firstHouse = learnPage.getByRole("link", { name: /Self/ }).first();
  await expect(firstHouse).toContainText("I");
  await expect(firstHouse).not.toContainText("1H");
  await expect(firstHouse).not.toContainText("What it means");
  await expect(firstHouse).toContainText("Ruled by Mars");
  await expect(learnPage.getByRole("link", { name: /Livelihood/ })).toBeVisible();
  await expect(learnPage.getByRole("link", { name: /Siblings & the daily round/ })).toBeVisible();

  const conjunction = learnPage.getByRole("button", { name: /Conjunction/ });
  await expect(conjunction).toContainText("0°");
  await expect(conjunction).toContainText("Fused. Two planets acting as one.");
  await expect(learnPage).not.toContainText("How planets talk to each other");

  await expect(learnPage.locator(".learn-chapter__num")).toHaveCount(0);

  const mercuryRx = learnPage.getByRole("button", { name: /Mercury Rx/ }).first();
  await expect(mercuryRx).toBeVisible();
  await expect(mercuryRx).not.toContainText("3 to 4 times a year");
  await expect(learnPage.getByRole("button", { name: /Venus Rx/ }).first()).not.toContainText("Every 18 months");
  await expect(learnPage.getByRole("button", { name: /Mars Rx/ }).first()).not.toContainText("Every 2 years");
});

test("House article keeps the long title and lede", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/learn");
  await expect(page.getByRole("link", { name: /Livelihood/ })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("link", { name: /Livelihood/ }).click();
  await expect(page).toHaveURL(/\/learn\/houses\/0?2\/?/);
  await expect(page.locator(".learn-article-header .learn-kicker")).toHaveText(/ASTRO 101 \/ 2ND HOUSE/i);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/What it means to have planets in the 2nd house/i);
  await expect(page.locator(".learn-lede")).toBeVisible();
  const emptyHouse = page.locator("#an-empty-2nd-house");
  const southNode = page.locator("#south-node-in-the-2nd-house");
  await expect(emptyHouse).toHaveClass(/learn-placement/);
  await expect(southNode).toHaveClass(/learn-placement/);
  await expect(emptyHouse.getByRole("heading", { name: "An empty 2nd house", level: 2 })).toBeVisible();
  await expect(southNode.getByRole("heading", { name: "South Node in the 2nd house", level: 2 })).toBeVisible();
});

test("Learn article uses the full desktop navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/learn/astro-101/what-is-a-birth-chart");
  await expect(page.locator(".learn-article-page")).toBeVisible({ timeout: 60_000 });
  const primaryNav = page.getByRole("navigation", { name: "Primary navigation" });
  await expect(primaryNav).toBeVisible();
  await expect(primaryNav.getByRole("button", { name: "Sky" })).toBeVisible();
  await expect(primaryNav.getByRole("button", { name: "Learn" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Back to Astro 101" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to Astro 101" })).toContainText("Back");
  await expect(page.locator(".topbar-actions > .theme-toggle")).toHaveCount(0);
  await expectMenuTheme(page, (await page.locator("html").getAttribute("data-theme")) as "light" | "dark");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("menuitem", { name: "Learn", exact: true })).toHaveClass("active");
  await page.keyboard.press("Escape");

  await page.goto("/learn/houses/2");
  await expect(page.locator(".learn-article-page")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeVisible();
});

test("Learn article uses compact navigation on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/learn/astro-101/what-is-a-birth-chart");
  await expect(page.locator(".learn-article-page")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Back to Astro 101" })).toBeVisible();
  await expect(page.locator(".topbar-actions > .theme-toggle")).toHaveCount(0);
  await expectMenuTheme(page, (await page.locator("html").getAttribute("data-theme")) as "light" | "dark");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
});

test("Learn article copy stays on the prose measure", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/learn/astro-101/aspects");
  const lede = page.locator(".learn-lede");
  await expect(lede).toBeVisible({ timeout: 60_000 });
  const measure = await page.evaluate(() => {
    const sheet = document.querySelector(".learn-sheet--article");
    const body = document.querySelector(".learn-article-body");
    const lead = document.querySelector(".learn-lede");
    const padding = body ? Number.parseFloat(getComputedStyle(body).paddingLeft) : 0;
    return {
      lede: lead?.getBoundingClientRect().width ?? 0,
      sheet: sheet?.getBoundingClientRect().width ?? 0,
      padding
    };
  });
  expect(measure.lede).toBeGreaterThan(480);
  expect(measure.lede).toBeLessThanOrEqual(720);
  expect(measure.sheet).toBeLessThanOrEqual(720 + measure.padding * 2 + 1);
});

test("Learn section titles match chapter card titles", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/learn");
  const cardTitle = page.locator(".learn-chapter__title").first();
  await expect(cardTitle).toBeVisible({ timeout: 60_000 });
  const cardTitleSize = await cardTitle.evaluate((node) => getComputedStyle(node).fontSize);

  await page.goto("/learn/astro-101/what-is-a-birth-chart");
  const sectionTitle = page.locator(".learn-article-body h2").first();
  await expect(sectionTitle).toBeVisible({ timeout: 60_000 });
  await expect(sectionTitle).toHaveCSS("font-size", cardTitleSize);
});
