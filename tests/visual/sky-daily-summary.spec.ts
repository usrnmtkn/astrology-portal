import { expect, test } from "@playwright/test";
import { bundledPublications } from '../helpers/bundled-publications';
test.beforeEach(async ({ page }) => bundledPublications(page));

test.beforeEach(async ({ page }) => {
  await page.route("**/api/calendar?**", route => route.fulfill({ json: { ok: true, calendar: { days: [{ dateKey: new URL(route.request().url()).searchParams.get("date"), events: [] }] } } }));
});

test("September 8 uses the revised Virgo clause and links planet names", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-09-07T16:00:00Z"));
  await page.addInitScript(() => localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({ label: "New York, NY", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York" })));
  await page.goto("/?date=2026-09-08#sky");
  const summary = page.getByLabel("Daily sky summary");
  await expect(summary).toContainText("The Sun in Virgo at 16° turns our attention to the daily rituals and systems we rely on, helping us see which support us and which have become too rigid, demanding, or punishing. The Moon in Leo at 13°", { timeout: 60_000 });
  await expect(summary.getByRole("link")).toHaveText(["Sun in Virgo at 16°", "Moon in Leo at 13°", "Saturn Rx in Aries at 13°", "Neptune Rx in Aries at 3°", "Pluto Rx in Aquarius at 3°", "Chiron Rx in Taurus at 0°", "New Moon in Virgo"]);
  await expect(summary).not.toContainText("making it easier to notice what needs fixing");
  await page.screenshot({ path: "test-results/sky-summary-september-8.png" });
});

test("debility card counts traditional detriment and fall under the sky today card", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 1000 });
  await page.clock.setFixedTime(new Date("2026-09-07T16:00:00Z"));
  await page.addInitScript(() => {
    localStorage.setItem("tldrastro:theme", "light");
    localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({ label: "New York, NY", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York" }));
  });
  await page.goto("/?date=2026-09-08#sky");
  const skyToday = page.getByRole("region", { name: "The sky today", exact: true });
  const debility = page.getByRole("region", { name: "Things may take more effort right now", exact: true });
  await expect(skyToday).toBeVisible({ timeout: 60_000 });
  await expect(debility).toBeVisible();
  expect(await skyToday.evaluate(element => Boolean(element.compareDocumentPosition(document.querySelector('.sky-debility-ledger')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  const heading = debility.getByRole("heading", { level: 3, name: "Things may take more effort right now" });
  await expect(heading).toBeVisible();
  await expect(debility.locator(".sky-today-ledger__head p")).toHaveCount(0);
  await expect(debility.getByTestId("effort-count-statement")).toHaveText("Two of the seven classical planets are currently in detriment or fall");
  await expect(debility.locator(".sky-today-ledger__copy").getByRole("link")).toHaveText(["Mars in Cancer", "Saturn retrograde in Aries"]);
  await expect(debility).toContainText("in detriment or fall");
  const headingType = await heading.evaluate(el => {
    const style = getComputedStyle(el);
    const probe = document.createElement("h3");
    probe.style.cssText = innerWidth <= 800 ? "font-family:var(--font-display);font-size:var(--type-mobile-section-display-size);font-weight:400;letter-spacing:var(--tracking-dialog-title);line-height:var(--leading-placement-title)" : "font-family:var(--font-display);font-size:var(--type-section-display-size);font-weight:400;letter-spacing:var(--tracking-dialog-title);line-height:var(--leading-compact-title)";
    el.after(probe);
    const expected = getComputedStyle(probe);
    const keys = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing"] as const;
    const values = Object.fromEntries(keys.map(key => [key, { actual: style[key], expected: expected[key] }]));
    probe.remove();
    return values;
  });
  for (const value of Object.values(headingType)) expect(value.actual).toBe(value.expected);
  await debility.getByRole("link", { name: "Read about Mars in Cancer" }).click();
  await expect(page).toHaveURL(/#sky\/placement\/mars\/cancer/);
});

for (const theme of ["light", "dark"] as const) {
  for (const width of [390, 768, 1024, 1440]) {
    test(`daily summary ${theme} at ${width}px`, async ({ page }) => {
      test.setTimeout(90_000);
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.setViewportSize({ width, height: 1000 });
      await page.clock.setFixedTime(new Date("2026-09-07T16:00:00Z"));
      await page.addInitScript(theme => {
        localStorage.setItem("tldrastro:theme", theme);
        localStorage.setItem("tldrastro:dyslexiaFont", "false");
        localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({ label: "New York, NY", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York" }));
      }, theme);
      await page.goto("/#sky");
      const summary = page.getByLabel("Daily sky summary");
      await expect(summary).toBeVisible({ timeout: 60_000 });
      await expect(summary).toContainText("The Sun in Virgo");
      const pageHeading = page.getByRole("heading", { name: "Sky", level: 1, exact: true });
      const wheel = page.getByRole("region", { name: "Current sky", exact: true });
      await expect(pageHeading).toBeVisible();
      await expect(wheel).toBeVisible();
      await expect(summary).toHaveCSS("font-family", /Newsreader/u);
      await expect(page.locator(".sky-daily-summary")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const headingBox = (await pageHeading.boundingBox())!;
      const wheelBox = (await wheel.boundingBox())!;
      const summaryBox = (await summary.boundingBox())!;
      if (width <= 800) {
        expect(wheelBox.y).toBeGreaterThan(headingBox.y + headingBox.height);
        expect(summaryBox.y).toBeGreaterThanOrEqual(wheelBox.y + wheelBox.height);
      } else {
        expect(wheelBox.x + wheelBox.width).toBeLessThan(summaryBox.x);
      }
      await expect(summary).toContainText("The Sun in Virgo at 15° turns our attention to the daily rituals and systems we rely on, helping us see which support us and which have become too rigid, demanding, or punishing. The Moon in Cancer at 29° pulls us home to the places, people, and memories that nurture us.");
      await expect(summary).not.toContainText("Fix what matters");
      await expect(summary).not.toContainText("Tend what feels like home");
      await expect(summary).toContainText("The Moon in Cancer");
      await expect(summary).toContainText("The next New Moon in Virgo is in 3 days.");
      await expect(summary).toContainText("Four planets are retrograde right now: Saturn Rx in Aries at 13°, Neptune Rx in Aries at 3°, Pluto Rx in Aquarius at 3°, and Chiron Rx in Taurus at 0°.");
      await expect(summary.locator(":scope > p").first()).toContainText("The Moon is void of course for another 50 minutes.");
      expect((await summary.innerText()).indexOf("Four planets are retrograde")).toBeGreaterThan((await summary.innerText()).indexOf("The Moon is void"));
      await expect(summary).not.toContainText("Full Moons mark a culmination");
      await expect(summary.locator("mark.content-highlight").filter({ hasText: "Four planets are retrograde" })).toHaveText("Four planets are retrograde");
      await expect(summary.locator("strong")).toHaveCount(0);
      const highlight = summary.locator("mark.content-highlight").filter({ hasText: "void of course" });
      await expect(highlight).toHaveText("The Moon is void of course for another 50 minutes.");
      const highlightStyle = await highlight.evaluate(el => {
        const style = getComputedStyle(el);
        const probe = document.createElement("span");
        probe.style.cssText = "font-family:var(--font-highlight);font-size:var(--text-highlight);font-weight:var(--weight-highlight);line-height:var(--leading-highlight);letter-spacing:var(--tracking-highlight)";
        el.append(probe);
        const expected = getComputedStyle(probe);
        const matches = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing"].every(key => style[key] === expected[key]);
        probe.remove();
        return { matches, background: style.backgroundImage, tint: style.backgroundColor, radius: style.borderRadius, shadow: style.boxShadow, color: style.color, font: style.fontFamily, wrapping: style.boxDecorationBreak };
      });
      expect(highlightStyle.matches).toBe(true);
      expect(highlightStyle.font).toContain("Newsreader");
      expect(highlightStyle.background).toBe("none");
      expect(highlightStyle.tint).toBe("rgb(167, 242, 215)");
      expect(highlightStyle.radius).toBe("4px");
      expect(highlightStyle.shadow).toBe("none");
      expect(highlightStyle.color).toBe("rgb(28, 31, 38)");
      expect(highlightStyle.wrapping).toBe("clone");
      for (const name of ["Sun in Virgo", "Moon in Cancer"]) {
        const link = summary.getByRole("link", { name: `Read about ${name}` });
        await expect(link).toBeVisible();
        await expect(link).toHaveText(`${name} at ${name.startsWith("Sun") ? 15 : 29}°`);
        expect(await link.evaluate(el => getComputedStyle(el).textDecorationLine)).toContain("underline");
      }
      await expect(summary).not.toContainText(/—|undefined|\{\{/);
      await expect(page.locator(".sky-lunar-pills, .next-lun, .sky-today-ledger__row")).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Retrograde planets", exact: true })).toHaveCount(0);
      await expect(page.locator(".retrograde-section")).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Placements", exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: /^Sky$/i })).toBeVisible();
      expect(await summary.evaluate(element => Boolean(element.compareDocumentPosition(document.querySelector('.sky-debility-ledger')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
      const debility = page.getByRole("region", { name: "Things may take more effort right now" });
      await expect(debility).toBeVisible();
      const debilityHeading = debility.getByRole("heading", { level: 3, name: "Things may take more effort right now" });
      await expect(debilityHeading).toBeVisible();
      await expect(debility.locator(".sky-today-ledger__head p")).toHaveCount(0);
      const countStatement = debility.getByTestId("effort-count-statement");
      await expect(countStatement).toHaveText(/^(One|Two|Three|Four|Five|Six|Seven) of the seven classical planets (is|are) currently in detriment or fall$/);
      const debilitatedCount = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven"].indexOf((await countStatement.innerText()).split(" ")[0]);
      await expect(debility.locator(".sky-today-ledger__copy").getByRole("link")).toHaveCount(debilitatedCount);
      await expect(debility.getByRole("link", { name: "Read about Saturn retrograde in Aries" })).toBeVisible();
      await expect(debility).toContainText("in detriment or fall");
      const headingOrder = await page.evaluate(() => Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6"), node => ({
        level: Number(node.tagName.slice(1)),
        text: node.textContent?.replace(/\s+/g, " ").trim() ?? "",
        visible: (node as HTMLElement).offsetParent !== null || getComputedStyle(node).position === "fixed"
      })));
      const visibleHeadings = headingOrder.filter(node => node.visible).map(node => node.text);
      expect(visibleHeadings.indexOf("Things may take more effort right now")).toBeGreaterThan(visibleHeadings.findIndex(text => /^Sky$/i.test(text)));
      const debilityType = await debilityHeading.evaluate(el => {
        const style = getComputedStyle(el);
        const probe = document.createElement("h3");
        probe.style.cssText = innerWidth <= 800 ? "font-family:var(--font-display);font-size:var(--type-mobile-section-display-size);font-weight:400;letter-spacing:var(--tracking-dialog-title);line-height:var(--leading-placement-title)" : "font-family:var(--font-display);font-size:var(--type-section-display-size);font-weight:400;letter-spacing:var(--tracking-dialog-title);line-height:var(--leading-display)";
        el.after(probe);
        const expected = getComputedStyle(probe);
        const keys = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing"] as const;
        const values = Object.fromEntries(keys.map(key => [key, { actual: style[key], expected: expected[key] }]));
        probe.remove();
        return values;
      });
      for (const value of Object.values(debilityType)) expect(value.actual).toBe(value.expected);
      const copyType = await debility.locator(".sky-today-ledger__copy").evaluate(el => {
        const style = getComputedStyle(el);
        const probe = document.createElement("p");
        probe.style.cssText = "font-family:var(--font-body);font-size:var(--text-body);font-weight:var(--weight-regular);line-height:var(--leading-body);letter-spacing:var(--tracking-body)";
        el.append(probe);
        const expected = getComputedStyle(probe);
        const keys = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing"] as const;
        const values = Object.fromEntries(keys.map(key => [key, { actual: style[key], expected: expected[key] }]));
        probe.remove();
        return values;
      });
      for (const value of Object.values(copyType)) expect(value.actual).toBe(value.expected);
      const typography = await summary.evaluate(el => {
        const style = getComputedStyle(el);
        const probe = document.createElement("p");
        probe.style.cssText = "font-family:var(--font-body);font-size:var(--text-body);font-weight:var(--weight-regular);line-height:var(--leading-body);letter-spacing:var(--tracking-body)";
        el.append(probe);
        const expected = getComputedStyle(probe);
        const keys = ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing"] as const;
        const values = Object.fromEntries(keys.map(key => [key, { actual: style[key], expected: expected[key] }]));
        probe.remove();
        return { values, fits: el.scrollWidth <= el.clientWidth, widths: [el.scrollWidth,el.clientWidth], overflow: Array.from(el.querySelectorAll('*')).filter(node=>node.getBoundingClientRect().right>el.getBoundingClientRect().right+1).map(node=>({tag:node.tagName,classes:node.className,text:node.textContent?.slice(0,80)})) };
      });
      expect(typography.fits, JSON.stringify(typography)).toBe(true);
      for (const value of Object.values(typography.values)) expect(value.actual).toBe(value.expected);
      await page.screenshot({ path: `test-results/sky-summary-${theme}-${width}.png`, fullPage: false });
      for (const name of ["Sun in Virgo", "Moon in Cancer"]) {
        await summary.getByRole("link", { name: `Read about ${name}` }).click();
        await expect(page.getByRole("heading", { name: new RegExp(`^(?:The )?${name}$`) }).first()).toBeVisible({ timeout: 15_000 });
        await page.goto("/#sky");
        await expect(summary).toBeVisible();
      }
      for (const [planet, sign] of [["Saturn", "Aries"], ["Neptune", "Aries"], ["Pluto", "Aquarius"], ["Chiron", "Taurus"]]) {
        const link = summary.getByRole("link", { name: `Read about ${planet} in ${sign}`, exact: true });
        await expect(link).toContainText(`${planet} Rx in ${sign} at `);
        await expect(link).toHaveAttribute("href", `#sky/placement/${planet.toLowerCase()}/${sign.toLowerCase()}`);
        expect(await link.evaluate(el => getComputedStyle(el).textDecorationLine)).toContain("underline");
        expect(await link.evaluate(el => getComputedStyle(el).fontWeight)).toBe("400");
        await link.click();
        await expect(page.getByRole("heading", { name: new RegExp(`${planet}.*${sign}`, "i") }).first()).toBeVisible({ timeout: 15_000 });
        await page.goto("/#sky");
        await expect(summary).toBeVisible();
      }
      await summary.getByRole("link", { name: "New Moon in Virgo", exact: true }).click();
      await expect(page.getByRole("heading", { name: /New Moon in Virgo/i }).first()).toBeVisible({ timeout: 15_000 });
      await page.reload();
      await expect(page.getByRole("heading", { name: /New Moon in Virgo/i }).first()).toBeVisible({ timeout: 60_000 });
      await page.goto("/#sky");
      await expect(page.getByLabel("Daily sky summary")).toBeVisible();
      const chartButton = page.getByRole("button", { name: "Open full current sky chart" });
      await chartButton.click();
      await expect(page.getByRole("dialog", { name: "Full sky chart" })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
}

test("Full Moon summary uses the linked name and sign", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-09-15T16:00:00Z"));
  await page.goto("/#sky");
  const summary = page.getByLabel("Daily sky summary");
  await expect(summary).toBeVisible({ timeout: 60_000 });
  await expect(summary.getByRole("link", { name: /^Full Moon in / })).toBeVisible();
  await expect(summary).not.toContainText("Full Moons mark a culmination");
  await expect(summary).not.toContainText("The next New Moon");
});

for (const [date, label] of [["2026-08-10T16:00:00Z", "Solar Eclipse"], ["2026-08-25T16:00:00Z", "Lunar Eclipse"]]) {
  test(`upcoming ${label} is named from computed eclipse status`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(date));
    await page.goto("/#sky");
    const summary = page.getByLabel("Daily sky summary");
    await expect(summary).toBeVisible({ timeout: 60_000 });
    await expect(summary.getByRole("link", { name: new RegExp(`^${label} in `) })).toBeVisible();
    await expect(summary).not.toContainText(/The next (?:New Moon|Full Moon)/);
  });
}

for (const width of [390, 1440]) {
  test(`supplied summaries underline linked facts without bold at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.clock.setFixedTime(new Date("2026-10-10T16:00:00Z"));
    await page.goto("/#sky");
    const summary = page.getByLabel("Daily sky summary");
    await expect(summary).toBeVisible({ timeout: 60_000 });
    await expect(summary).toContainText(/^The Sun in Libra at \d+° puts more attention on agreements, tradeoffs, and decisions that affect more than one person. The Moon in Libra at \d+°/);
    await expect(summary.locator("strong")).toHaveCount(0);
    expect(await summary.locator("p").first().evaluate(el => getComputedStyle(el).fontWeight)).toBe("400");
    expect(await summary.getByRole("link").first().evaluate(el => getComputedStyle(el).fontWeight)).toBe("400");
    await expect(summary.getByRole("link", { name: "Read about Sun in Libra" })).toBeVisible();
    await expect(page.locator(".retrograde-section")).toHaveCount(0);
    await expect(summary).toContainText("Venus");
    await page.screenshot({ path: `test-results/sky-summary-facts-${width}.png` });
  });
}

for (const width of [390, 1440]) {
  test(`current Moon placement replaces the duplicate ingress line at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.clock.setFixedTime(new Date("2026-10-03T01:55:00Z"));
    await page.addInitScript(() => localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({ label: "QA reference", latitude: 0, longitude: 0, timeZone: "America/New_York" })));
    const events = [
      { id: "moon-cancer", type: "ingress", planet: "Moon", sign: "Cancer", toSign: "Cancer", startsAt: "2026-10-02T20:00:00Z", dateKey: "2026-10-02" },
      { id: "venus-scorpio", type: "ingress", planet: "Venus", sign: "Scorpio", toSign: "Scorpio", startsAt: "2026-10-02T10:00:00Z", dateKey: "2026-10-02" }
    ];
    await page.route("**/api/calendar?**", route => route.fulfill({ json: { ok: true, calendar: { days: [{ dateKey: "2026-10-02", events }] } } }));
    await page.goto("/?date=2026-10-02#sky");
    const summary = page.getByLabel("Daily sky summary", { exact: true });
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await expect(summary).toBeVisible({ timeout: 60_000 });
      await expect(summary.getByRole("link", { name: "Read about Moon in Cancer", exact: true })).toBeVisible();
      await expect(summary).toContainText("The Moon in Cancer");
      await expect(summary).toContainText("Venus enters Scorpio today.");
      await expect(summary).not.toContainText("Moon enters Cancer");
      await expect(summary).not.toContainText("Two planets change signs");
      await expect(summary).toContainText("The next New Moon in Libra");
      await expect(summary.locator(":scope > p").filter({ hasText: /^\s*$/ })).toHaveCount(0);
    }
    await summary.screenshot({ path: `test-results/sky-summary-no-duplicate-moon-${width}.png` });
  });
}

test("Sky shows the phase, sign and illumination for the selected instant after the Pisces quarter", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-18T23:14:00Z"));
  await page.addInitScript(() => localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({
    label: "New York, NY", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York"
  })));
  await page.goto("/?date=2026-12-18#sky");
  await expect(page.locator(".sky-lunar-phase")).toHaveText("Waxing Gibbous Moon in Aries · 68% lit", { timeout: 60_000 });
  await expect(page.locator(".sky-lunar-phase")).toBeVisible();
});
