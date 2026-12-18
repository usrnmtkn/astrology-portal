import { expect, test, type Page } from "../helpers/polish-test";
import { bundledPublications } from "../helpers/bundled-publications";
import { readerResponse } from "../helpers/reader-response";
import { lessonRows } from "../helpers/astro101-reader-fixture";
import { fixturePublications } from "../helpers/content-reader-route.mjs";

const DATE = "2026-09-12";
const location = {
  label: "New York, NY",
  latitude: 40.7128,
  longitude: -74.006,
  timeZone: "America/New_York"
};
const profile = {
  id: "00000000-0000-4000-8000-000000000101",
  name: "Report Fixture",
  email: "you-report@example.test",
  provider: "email",
  currentLocation: location.label,
  currentLocationData: location,
  charts: [{
    id: "fixture-chart",
    name: "Report Fixture",
    type: "Birth chart",
    birthDate: "1990-01-01",
    birthTime: "12:00 PM",
    birthCity: location.label,
    birthLocation: location
  }]
};

const routes = [
  { name: "sky", path: `/?date=${DATE}#sky/placement/sun/virgo` },
  { name: "calendar-day", path: `/?date=${DATE}#calendar?view=day&date=${DATE}` },
  { name: "calendar-week", path: `/?date=${DATE}#calendar?view=weekly&date=${DATE}` },
  { name: "calendar-month", path: `/?date=${DATE}#calendar?view=month&date=${DATE}` },
  { name: "horoscopes", path: "/#horoscopes" },
  { name: "learn", path: "/learn/astro-101/qa-chapter-1" },
  { name: "you", path: "/#you" },
  { name: "friends", path: "/#friends" },
  { name: "settings", path: "/#settings" },
  { name: "report", path: "/reports/" }
];

const widths = [390, 768, 1280];

const modes = [
  { name: "light", theme: "light", dyslexia: false },
  { name: "dark", theme: "dark", dyslexia: false },
  { name: "dyslexia", theme: "light", dyslexia: true }
] as const;

test.describe("body paragraph type", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-09-12T16:00:00Z"));
    await page.addInitScript(({ savedLocation, savedProfile }) => {
      localStorage.setItem("tldrastro:selectedLocation", JSON.stringify(savedLocation));
      localStorage.setItem("tldrastro:userProfile", JSON.stringify(savedProfile));
    }, { savedLocation: location, savedProfile: profile });
    await bundledPublications(page);
    await page.route("**/api/content-reader", async (route) => {
      let prefix = "";
      try {
        prefix = String(route.request().postDataJSON()?.prefix ?? "");
      } catch {
        prefix = "";
      }
      const reading = "A birth chart is a map of the sky for one moment, written so the paragraph is long enough to read as body copy.";
      const rows = prefix.startsWith("education/astro-101")
        ? lessonRows.map((row, index) => index === 0 ? {
          ...row,
          sections: {
            ...row.sections,
            intro: reading,
            blocks: [{ heading: "QA section", level: 2, body: reading }]
          }
        } : row)
        : [];
      await route.fulfill({ json: readerResponse(rows, fixturePublications(rows)) });
    });
  });

  for (const mode of modes) {
    test(`${mode.name}: reading paragraphs use shared body and longform roles`, async ({ page }) => {
      test.setTimeout(180_000);
      const samples: string[] = [];

      for (const route of routes) {
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(route.path);
        await page.locator("body").waitFor({ state: "visible" });
        await waitForRoute(page, route.name);
        await applyMode(page, mode.theme, mode.dyslexia);
        // A sign-in gate contains UI guidance rather than a reading. Verify
        // that role separately; it must not masquerade as narrative coverage.
        if (route.name === "friends" && await page.locator(".friends-signin-card").isVisible()) {
          const guidance = page.locator(".friends-signin-card p");
          await expect(guidance).toHaveCSS("font-size", "15px");
          await expect(guidance).toHaveCSS("font-family", mode.dyslexia ? /Atkinson/ : /system-ui/);
          continue;
        }
        await expect.poll(async () => (await collectBodyParagraphs(page)).length, {
          message: `${route.name} rendered no reading paragraph`,
          timeout: 20_000
        }).toBeGreaterThan(0);
        const found = await collectBodyParagraphs(page);
        for (const item of found) {
          expect(item.size, `${route.name}: ${item.selector}`).toBe(item.role === 'article' ? '26px' : item.role === 'preview' ? '20px' : item.role === 'day-lead' ? '21px' : '19px');
        }
        samples.push(...found.map((item) => `${item.family} | ${item.size} | ${route.name} | ${item.selector} | ${item.text}`));
      }

      const pairs = [...new Set(samples.map((sample) => sample.split(" | ")[0]))];
      expect(pairs, samples.join("\n")).toHaveLength(1);
      if (mode.dyslexia) {
        expect(pairs[0].toLowerCase()).toContain("atkinson");
      } else {
        expect(pairs[0].toLowerCase()).not.toContain("geist mono");
        expect(pairs[0].toLowerCase()).not.toContain("courier");
      }
    });
  }

  for (const width of widths) {
    test(`reading paragraphs do not clip at ${width}px`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width, height: 900 });
      const clipped: string[] = [];

      for (const route of routes) {
        await page.goto(route.path);
        await page.locator("body").waitFor({ state: "visible" });
        await waitForRoute(page, route.name);
        await applyMode(page, "light", false);
        const overflows = await page.evaluate(() => {
          const nodes = [...document.querySelectorAll("p, .calendar-stoic-card__excerpt, .sky-intro__copy, .retro-copy")];
          return nodes.flatMap((node) => {
            if (!(node instanceof HTMLElement)) return [];
            const text = (node.innerText || "").replace(/\s+/g, " ").trim();
            if (text.length < 40) return [];
            const style = getComputedStyle(node);
            if (style.display === "none" || style.visibility === "hidden") return [];
            const box = node.getBoundingClientRect();
            if (box.width < 8 || box.height < 8) return [];
            if (node.scrollWidth <= node.clientWidth + 2) return [];
            return [`${node.className || node.tagName}: ${text.slice(0, 48)}`];
          });
        });
        clipped.push(...overflows.map((item) => `${route.name}: ${item}`));
      }

      expect(clipped, clipped.join("\n")).toEqual([]);
    });
  }

  test("article, aspect, and calendar writing fills its card", async ({ page }) => {
    test.setTimeout(180_000);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of [
        { name: "sky", path: routes[0].path, selectors: [".article-body-inner > .article-section p, .article-body-inner > .sky-detail-section p", ".article-related-aspect-row p"] },
        { name: "calendar-day", path: routes[1].path, selectors: [".calendar-sky-card__body p", ".calendar-stoic-card__excerpt"] },
        { name: "calendar-week", path: routes[2].path, selectors: [".calendar-day-group__excerpt, .calendar-day-group__blurb p"] }
      ]) {
        await page.goto(route.path);
        await waitForRoute(page, route.name === "calendar-week" ? "calendar-week" : route.name);
        const needed = route.selectors;
        for (const selector of needed) {
          await expect(page.locator(selector).filter({ hasText: /.{40,}/ }).first(), `${route.name} ${selector} at ${width}px`).toBeVisible({ timeout: 60_000 });
        }
        const result = await page.evaluate((selectors) => {
          const contentWidth = (node: Element) => {
            let parent = node.parentElement;
            while (parent) {
              const style = getComputedStyle(parent);
              if (style.display !== "contents" && parent.clientWidth > 0) {
                const horizontalPadding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
                return { width: parent.clientWidth - horizontalPadding, className: parent.className };
              }
              parent = parent.parentElement;
            }
            return { width: 0, className: "" };
          };
          const gaps: string[] = [];
          const counts = selectors.map((selector) => {
            const measured = [...document.querySelectorAll(selector)].filter((node) => {
              if (!(node instanceof HTMLElement)) return false;
              const text = (node.textContent || "").replace(/\s+/g, " ").trim();
              if (text.length < 40) return false;
              const box = node.getBoundingClientRect();
              if (box.width < 8 || box.height < 8) return false;
              const parent = contentWidth(node);
              if (Math.abs(box.width - parent.width) > 1) gaps.push(`${selector} ${Math.round(box.width)}/${Math.round(parent.width)} ${parent.className} ${text.slice(0, 42)}`);
              return true;
            });
            return measured.length;
          });
          return { gaps, counts };
        }, needed);
        expect(result.counts, `${route.name} at ${width}px`).not.toContain(0);
        expect(result.gaps, `${route.name} at ${width}px`).toEqual([]);
      }
    }
  });
});

async function waitForRoute(page: Page, name: string) {
  if (name === "sky") {
    await expect(page.locator("#sky-detail-title")).toBeVisible({ timeout: 60_000 });
  } else if (name === "calendar-day") {
    await expect(page.locator(".calendar-sky-card__body p").first()).toBeVisible({ timeout: 60_000 });
  } else if (name.startsWith("calendar")) {
    await expect(page.locator(".lunar-calendar-view p").first()).toBeVisible({ timeout: 60_000 });
  } else if (name === "learn") {
    await expect(page.locator(".learn-article-body")).toBeVisible({ timeout: 60_000 });
  } else if (name === "horoscopes") {
    await expect(page.locator(".horoscope-prose, .horoscope-reading")).toBeVisible({ timeout: 60_000 });
  } else if (name === "you") {
    await expect(page.getByRole("region", { name: "In-depth transit reports" })).toBeVisible({ timeout: 60_000 });
  } else if (name === "friends") {
    await expect(page.locator(".friends-unified-empty p, .friends-signin-card p").first()).toBeVisible({ timeout: 60_000 });
  } else if (name === "settings") {
    await expect(page.locator(".settings-row-description").first()).toBeVisible({ timeout: 60_000 });
  } else if (name === "report") {
    await expect(page.getByRole("status").getByText("Sign in to view your reports.")).toBeVisible({ timeout: 60_000 });
  }
}

async function applyMode(page: Page, theme: "light" | "dark", dyslexia: boolean) {
  await page.evaluate(({ theme, dyslexia }) => {
    document.documentElement.dataset.dyslexiaFont = dyslexia ? "true" : "false";
    const shell = document.querySelector(".app-shell");
    shell?.classList.toggle("theme-dark", theme === "dark");
    shell?.classList.toggle("theme-light", theme === "light");
  }, { theme, dyslexia });
}

async function collectBodyParagraphs(page: Page) {
  return page.evaluate(() => {
    const excluded = [
      ".sky-intro__lead",
      ".learn-index-card__lead",
      ".learn-lede",
      ".learn-affirmation p",
      ".sky-placement-hook-quote p",
      ".calendar-sky-card__prompt",
      ".calendar-sky-card__date",
      ".calendar-sky-card__meta",
      ".article-duration",
      ".article-related-aspects__date",
      ".sky-today-ledger__head p",
      ".lunar-weekly-day__header p",
      ".lunar-weekly-event__heading p",
      ".lunar-selected-card__void-meta",
      ".calendar-checkin-picker__people p",
      ".horoscope-date",
      ".learn-kicker",
      ".report-label",
      ".report-attribution",
      ".friend-hero-copy p",
      ".retrograde-detail-line",
      "nav p",
      "button p",
      "label p"
    ].join(", ");

    const nodes = [
      ...document.querySelectorAll(
        "p, .settings-row-description, .calendar-stoic-card__excerpt, .calendar-day-group__excerpt, .calendar-checkin__summary, .sky-intro__copy, .retro-copy, .article-sub, .article-tldr__copy, .learn-chapter__blurb"
      )
    ];

    return nodes.flatMap((node) => {
      if (!(node instanceof HTMLElement)) return [];
      if (node.matches(excluded) || node.closest(excluded)) return [];
      if (node.closest("h1, h2, h3, h4, h5, h6, button, nav, label, th, td")) return [];
      const text = (node.innerText || "").replace(/\s+/g, " ").trim();
      if (text.length < 24) return [];
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility === "hidden") return [];
      const box = node.getBoundingClientRect();
      if (box.width < 8 || box.height < 8) return [];
      return [{
        family: style.fontFamily,
        size: style.fontSize,
        // The owner requested the moon cards use the shared body pattern on 2026-11-28.
        role: node.matches('.calendar-daily-overview__lead > section:first-child > p:first-child') ? 'day-lead'
          : node.closest('.horoscope-prose') ? 'article' : node.closest('.article-related-aspects') ? 'preview'
          : node.closest('.article-page:not(.saved-generated-report) .article-body-inner') ? 'article' : 'body',
        selector: node.className || node.tagName,
        text: text.slice(0, 80)
      }];
    });
  });
}
