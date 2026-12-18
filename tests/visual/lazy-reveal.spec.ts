import { expect, test } from "@playwright/test";
import { buildSync } from "esbuild";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const dist = process.env.PLAYWRIGHT_DIST_ROOT ?? "apps/web/dist";
const fixture = buildSync({ entryPoints: ["tests/helpers/card-loading-fixture.tsx"], bundle: true, write: false, loader: { ".css": "empty" }, format: "esm", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" } }).outputFiles[0].text;

for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
  test(`static card loading and mount-only fade at ${width} ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: theme === "dark" ? "reduce" : "no-preference" });
    // Use the built entry's actual shared theme/font CSS. Entry chunk names
    // change when startup is split; an "index-*" guess can leave this fixture
    // entirely unstyled while its isolated card styles still load successfully.
    const entryStyles = [...readFileSync(`${dist}/index.html`, "utf8").matchAll(/<link\b(?=[^>]*\brel="stylesheet")[^>]*\bhref="\/assets\/([^"]+\.css)"/gu)].map(match => match[1]);
    expect(entryStyles.length).toBeGreaterThan(0);
    const css = readdirSync(`${dist}/assets`).filter(file => file.endsWith(".css") && (entryStyles.includes(file) || /\.card-skeleton-bar|\.calendar-stoic-card/.test(readFileSync(`${dist}/assets/${file}`, "utf8"))));
    css.sort((a, b) => (entryStyles.includes(a) ? 0 : a.startsWith("styles-") ? 1 : 2) - (entryStyles.includes(b) ? 0 : b.startsWith("styles-") ? 1 : 2));
    await page.route("**/__card-fixture", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html data-theme="${theme}"><head>${css.map(file => `<link rel="stylesheet" href="/assets/${file}">`).join("")}</head><body><main class="app-shell theme-${theme}"><div id="fixture"></div></main></body></html>` }));
    await page.goto("/__card-fixture");
    expect(await page.evaluate(() => getComputedStyle(document.body).getPropertyValue("--text-body").trim())).not.toBe("");
    await page.addScriptTag({ type: "module", content: fixture });
    await page.waitForFunction(() => Boolean((window as any).renderFixture));
    await page.evaluate(() => document.fonts.ready);
    const bars = page.locator(".card-skeleton-bar");
    expect(await bars.count()).toBeGreaterThan(20);
    await expect(page.locator(".loading-moon, canvas")).toHaveCount(0);
    for (const card of await page.locator(".card-skeleton").all()) {
      await expect(card).toHaveAttribute("aria-hidden", "true");
      await expect(card).toHaveCSS("animation-name", "none");
      await expect(card).toHaveCSS("transform", "none");
    }
    for (const bar of await bars.all()) {
      await expect(bar).toHaveCSS("animation-name", theme === "dark" || !await bar.evaluate(node => Boolean(node.closest(".card-skeleton"))) ? "none" : "skeleton-pulse");
      const colors = await bar.evaluate(el => { const s = getComputedStyle(el); const probe = document.createElement("i"); probe.style.background = "var(--surface-2)"; el.append(probe); const expected = getComputedStyle(probe).backgroundColor; probe.remove(); return [s.backgroundColor, expected]; });
      expect(colors[0]).toBe(colors[1]);
    }
    await expect(page.locator(".placement-table-wrap")).toHaveAttribute("aria-busy", "true");
    await expect(page.locator(".calendar-day-events")).toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("status").filter({ hasText: "Loading this day’s reading…" })).toHaveCount(1);
    const sizes = () => page.evaluate(() => Object.fromEntries([".placement-table", ".planet-placement-row", ".calendar-day-events__grid", ".calendar-stoic-card", ".calendar-stoic-card.is-wide", ".calendar-season-transits ul", ".calendar-season-transits li"].map(selector => [selector, [...document.querySelectorAll(selector)].map(el => el.getBoundingClientRect().height)])));
    const anatomy = () => page.locator(".planet-placement-row").first().evaluate(el => [...el.querySelectorAll("[class]")].map(node => ({ class: node.className, height: node.getBoundingClientRect().height, line: getComputedStyle(node).lineHeight, font: getComputedStyle(node).fontSize })));
    const calendarAnatomy = () => page.locator(".calendar-stoic-card").first().evaluate(el => [...el.children].map(node => ({ class: node.className, height: node.getBoundingClientRect().height, line: getComputedStyle(node).lineHeight, font: getComputedStyle(node).fontFamily })));
    const beforeCalendarAnatomy = await calendarAnatomy();
    const beforeAnatomy = await anatomy();
    const before = await sizes();
    await page.screenshot({ path: info.outputPath("skeletons.png"), fullPage: true });
    await page.evaluate(() => {
      (window as any).initialPlacementRows = [...document.querySelectorAll(".planet-placement-row")];
      (window as any).animations = [];
      document.addEventListener("animationstart", e => (window as any).animations.push({ target: (e.target as Element).className, name: e.animationName }));
      (window as any).renderFixture({ loading: false });
    });
    await expect(page.locator(".placement-table-wrap")).toHaveAttribute("aria-busy", "false");
    await expect(page.locator(".calendar-day-events")).toHaveAttribute("aria-busy", "false");
    expect(await page.evaluate(() => {
      const before = (window as any).initialPlacementRows as Element[];
      const after = [...document.querySelectorAll(".planet-placement-row")];
      return before.length === 3 && after.length === 3 && before.every((row, index) => row === after[index]);
    })).toBe(true);
    await expect(page.locator(".planet-placement-row.card-skeleton, .calendar-day-panel .card-skeleton")).toHaveCount(0);
    for (const description of await page.locator(".planet-placement-row__description").all()) {
      await expect(description).not.toHaveAttribute("aria-hidden", "true");
    }
    const after = await sizes();
    writeFileSync(info.outputPath("card-heights.json"), JSON.stringify({ before, after, beforeAnatomy, afterAnatomy: await anatomy(), beforeCalendarAnatomy, afterCalendarAnatomy: await calendarAnatomy() }, null, 2));
    await info.attach("card-heights", { path: info.outputPath("card-heights.json"), contentType: "application/json" });
    // Unknown copy can change a card's height. Each phase still uses equal
    // grid tracks; full prose is never shortened to match a placeholder.
    for (const phase of [before, after]) expect(new Set(phase[".planet-placement-row"]).size).toBe(1);
    for (const selector of [".calendar-stoic-card", ".calendar-day-events__grid"]) {
      before[selector].forEach((height, index) => expect(Math.abs(height - after[selector][index])).toBeLessThanOrEqual(4));
    }
    for (const height of before[".calendar-season-transits li"]) expect(Math.abs(height - after[".calendar-season-transits li"][0])).toBeLessThanOrEqual(4);
    expect(before[".calendar-season-transits ul"]).toEqual(after[".calendar-season-transits ul"]);
    for (const card of await page.locator(".is-revealing").all()) {
      await expect(card).toHaveCSS("animation-name", theme === "dark" ? "none" : "lazy-fade");
      await expect(card).toHaveCSS("animation-duration", theme === "dark" ? "0s" : "0.12s");
      await expect(card).toHaveCSS("animation-delay", "0s");
      await expect(card).toHaveCSS("transform", "none");
      await expect(card).toHaveCSS("opacity", "1");
    }
    const firstAnimations = await page.evaluate(() => (window as any).animations.length);
    // Placement cards mounted while loading and retain their original nodes.
    // Only the three Calendar cards and three transit rows mount on resolution.
    expect(firstAnimations).toBe(theme === "dark" ? 0 : 6);
    expect(await page.evaluate(() => (window as any).animations.filter((animation: { target: string; name: string }) =>
      animation.name === "lazy-fade" && animation.target.includes("planet-placement-row")
    ).length)).toBe(0);
    await page.evaluate(() => (window as any).renderFixture({}));
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => (window as any).animations.length)).toBe(firstAnimations);
    await page.evaluate(() => (window as any).renderFixture({ later: true }));
    await expect(page.locator(".planet-placement-row")).toHaveCount(4);
    await expect.poll(() => page.evaluate(() => (window as any).animations.length)).toBe(firstAnimations + (theme === "dark" ? 0 : 1));
    await page.screenshot({ path: info.outputPath("resolved.png"), fullPage: true });

    // The embedded cards and their loading placeholders use the same sentence excerpt.
    await page.evaluate(() => (window as any).renderFixture({ long: true }));
    writeFileSync(info.outputPath("unbounded-copy-heights.json"), JSON.stringify(await sizes(), null, 2));
    await info.attach("unbounded-copy-heights", { path: info.outputPath("unbounded-copy-heights.json"), contentType: "application/json" });
    await expect(page.locator(".calendar-stoic-card__excerpt").first()).toHaveText(
      "Full editorial excerpts retain all their text across every viewport. Full editorial excerpts retain all their text across every viewport..."
    );
    const longResolved = await sizes();
    await page.evaluate(() => (window as any).renderFixture({ loading: true }));
    const longPending = await sizes();
    for (const selector of [".calendar-stoic-card", ".calendar-day-events__grid"]) {
      longPending[selector].forEach((height, index) => expect(Math.abs(height - longResolved[selector][index])).toBeLessThanOrEqual(4));
    }
    // When refresh temporarily removes the copy, use measured geometry at this
    // width; never store the text itself or constrain the resolved cards.
    await page.evaluate(() => (window as any).renderFixture({ loading: false, missingCopy: false }));
    await expect(page.locator(".calendar-day-events")).toHaveAttribute("aria-busy", "false");
    await page.evaluate(() => (window as any).renderFixture({ loading: true, missingCopy: true }));
    const refresh = await sizes();
    expect(refresh[".calendar-stoic-card"]).toEqual(longResolved[".calendar-stoic-card"]);
    expect(refresh[".calendar-day-events__grid"]).toEqual(longResolved[".calendar-day-events__grid"]);
    await page.setViewportSize({ width: width === 390 ? 1440 : 390, height: 1000 });
    await expect(page.locator(".calendar-stoic-card[data-measured-skeleton]")).toHaveCount(0);
    await page.setViewportSize({ width, height: 1000 });
    await expect(page.locator(".calendar-stoic-card[data-measured-skeleton]")).toHaveCount(3);
    await page.evaluate(() => { document.documentElement.dataset.dyslexiaFont = "true"; });
    await expect(page.locator(".calendar-stoic-card[data-measured-skeleton]")).toHaveCount(0);
    await page.evaluate(() => { delete document.documentElement.dataset.dyslexiaFont; });
    await expect(page.locator(".calendar-stoic-card[data-measured-skeleton]")).toHaveCount(3);
    await page.evaluate(() => (window as any).renderFixture({ loading: false, missingCopy: false, formatted: true }));
    await expect(page.locator(".calendar-day-events")).toHaveAttribute("aria-busy", "false");
    await expect(page.locator(".calendar-stoic-card ul")).toHaveCount(3);
    await expect(page.locator(".calendar-stoic-card li")).toHaveCount(6);
    await expect(page.locator(".calendar-stoic-card").first()).not.toContainText("A separate complete paragraph.");
    const formattedResolved = await sizes();
    await page.evaluate(() => (window as any).renderFixture({ loading: true }));
    const formattedPending = await sizes();
    for (const selector of [".calendar-stoic-card", ".calendar-day-events__grid"]) {
      formattedPending[selector].forEach((height, index) => expect(Math.abs(height - formattedResolved[selector][index])).toBeLessThanOrEqual(4));
    }
    await page.evaluate(() => (window as any).renderFixture({ loading: true, empty: true }));
    await expect(page.locator(".calendar-stoic-card.card-skeleton")).toHaveCount(2);
    await expect(page.locator(".calendar-season-transits .card-skeleton")).toHaveCount(3);
    await page.evaluate(() => (window as any).renderFixture({ failed: true, loading: false, showSky: true }));
    await expect(page.locator(".calendar-day-panel .card-skeleton")).toHaveCount(0);
    await expect(page.getByRole("alert")).toContainText("This day’s reading could not load.");
  });
}
