import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { prepareChartReport } from "../helpers/chart-report-fixture";
import { healthyEphemerisProbe } from "../helpers/ephemeris-health";

test.describe.configure({ mode: "parallel" });

async function expectLegendBelowGrid(grid: Locator, legend: Locator) {
  await expect(legend).toBeVisible();
  const bounds = (await grid.boundingBox())!;
  expect((await legend.boundingBox())!.y).toBeGreaterThanOrEqual(bounds.y + bounds.height - 1);
}

// Owner reference, Dec 29, 2026: desktop Sky matches the grid beside the wheel.
// Compare rendered cells, placement labels and the key independently of the surrounding dialog.
async function skyGridAppearance(chart: Locator) {
  await chart.page().evaluate(() => document.fonts.ready);
  return chart.locator(".full-chart__grid, .full-chart__grid :is(th, td, button, span):not(.sr-only), .full-chart__legend, .full-chart__legend span")
    .evaluateAll(nodes => {
      const origin = nodes[0].getBoundingClientRect();
      return nodes.map(node => {
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        return [
          node.tagName, node.childElementCount ? null : node.textContent,
          Math.round(rect.x - origin.x), Math.round(rect.y - origin.y), rect.width, rect.height,
          style.backgroundColor, style.color, style.borderRadius, style.clipPath,
          style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.letterSpacing,
        ];
      });
    });
}

test("chart report calculation model retains precision and phase", async () => {
  await import("../../scripts/test-chart-reports.mts");
});

for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
  test(`Aspect grids stay in Sky and You Transits at ${width} in ${theme}`, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.clock.setFixedTime(new Date("2026-12-26T19:15:00Z"));
    await prepareChartReport(page, theme, "Fixture Friend");
    await healthyEphemerisProbe(page);
    await page.goto("/#sky");
    const panel = page.locator(".full-chart-panel");
    const report = panel.locator(".full-chart[data-grid-only]");
    const capture = (name: string) => page.screenshot({ path: info.outputPath(name + ".png"), animations: "disabled" });
    const skyButton = page.getByRole("button", { name: "Open current sky aspect grid" });
    const transitButton = page.getByRole("button", { name: "Open natal transit aspect grid" });
    // Selection changes the aspect button alone. Keep the axes and empty squares neutral.
    const neutralColors = () => report.locator("tbody th, .full-chart__axis-point, tbody td:not([data-aspect])")
      .evaluateAll(nodes => nodes.map(node => {
        const style = getComputedStyle(node);
        return [style.backgroundColor, style.color];
      }));
    const openGrid = async (mode: "sky" | "transit") => {
      const sky = mode === "sky";
      const button = sky ? skyButton : transitButton;
      await expect(button).toBeVisible({ timeout: 30000 });
      await expect(sky ? transitButton : skyButton).toHaveCount(0);
      await expect(page.locator("html")).not.toHaveAttribute("data-page-transition", "active");
      await button.scrollIntoViewIfNeeded();
      await capture(mode + "-entry");
      await button.click();
      await expect(page).toHaveURL(sky ? /#sky\?view=aspect-grid$/ : /#you\?tab=transits&view=aspect-grid$/);
      await expect(report).toHaveAttribute("data-chart-kind", mode);
      await expect(report.getByRole("tab")).toHaveCount(0);
      await expect(report.getByRole("tablist")).toHaveCount(0);
      // The standalone grids omit report branding, rules and repeated section labels.
      await expect(report.locator(".full-chart__identity p")).toHaveText(sky ? /^Sat, Dec 26 · Synthetic New York$/ : /^Test Reader · Sat, Dec 26$/);
      await expect(report.locator(".full-chart__brand, hr, input[type=checkbox]")).toHaveCount(0);
      await expect(report.locator(".full-chart__heading")).toHaveCSS("border-bottom-width", "0px");
      await expect(report.getByRole("button", { name: "Grid settings" })).toHaveCount(sky ? 0 : 1);
      await expect(report.getByRole("button", { name: /Download/ })).toHaveCount(0);
      await expect(report.getByText("Hide empty rows and columns")).toHaveCount(0);
      const opening = grid.locator('button[aria-pressed="true"]');
      await expect(opening).toHaveCount(1);
      await expect(opening).toHaveAccessibleName(sky ? /Neptune square Mercury, orb/ : /^Transiting Sun in Capricorn opposition natal Jupiter in Cancer,/);
      await expect(opening).toBeInViewport({ ratio: 1 });
      await expect(reading.locator("h3")).toHaveText(sky ? "Mercury square Neptune" : "Sun opposite natal Jupiter");
      await expect(report.getByText("Select an aspect to see its details.")).toHaveCount(0);
      await expect(text).toBeVisible({ timeout: 25000 });
      expect(await panel.evaluate(el => el.scrollTop)).toBe(0);
      await expect(reading.locator("time")).toBeVisible({ timeout: 25000 });
      await capture(mode + "-open");
      // The hint still appears when the reader deliberately clears the opening selection.
      await opening.click();
      await expect(reading).toHaveCount(0);
      await expect(report.getByText("Select an aspect to see its details.")).toBeVisible();
      expect(await page.locator("html").getAttribute("data-page-transition")).toBeNull();
      const dots = report.locator(".full-chart__page-dots");
      const buttons = dots.getByRole("button");
      if (width === 390) {
        const pages = sky ? 2 : 3;
        await expect(buttons).toHaveCount(pages);
        await expect(buttons.first()).toHaveAttribute("aria-current", "page");
        await expect(dots.locator('[aria-current="page"]')).toHaveCount(1);
        await expect(report.locator(".lucide-chevron-left, .lucide-chevron-right")).toHaveCount(0);
        const appearance = await dots.evaluate(group => {
          const style = getComputedStyle(group);
          const centers = [...group.querySelectorAll("button span")].map(mark => {
            const rect = mark.getBoundingClientRect();
            return rect.left + rect.width / 2;
          });
          return {
            background: style.backgroundColor, shadow: style.boxShadow,
            backdrop: getComputedStyle(group, "::before").content,
            gaps: centers.slice(1).map((x, i) => x - centers[i]),
          };
        });
        expect(appearance.background).toBe("rgba(0, 0, 0, 0)");
        expect(appearance.shadow).toBe("none");
        expect(appearance.backdrop).toBe("none");
        expect(appearance.gaps.every(distance => distance > 0 && distance <= 32)).toBe(true);
        for (let i = 0; i < pages; i++) {
          const button = buttons.nth(i);
          await expect(button).toHaveAccessibleName(`Page ${i + 1} of ${pages}`);
          const rect = (await button.boundingBox())!;
          expect(Math.min(rect.width, rect.height)).toBeGreaterThanOrEqual(44);
        }
        const position = (await dots.boundingBox())!;
        const tableBox = (await grid.boundingBox())!;
        expect(position.y).toBeGreaterThanOrEqual(tableBox.y + tableBox.height);
        const prompt = report.locator(".full-chart__grid-hint");
        await expect(prompt.locator("svg.lucide-pointer")).toBeVisible();
        await expect(grid).toHaveAccessibleDescription(await prompt.innerText());
        const promptBox = (await prompt.boundingBox())!;
        expect(promptBox.y).toBeGreaterThanOrEqual(position.y + position.height);
        expect(promptBox.y + promptBox.height).toBeLessThanOrEqual((await symbols.boundingBox())!.y);
        expect(await prompt.evaluate(node => {
          const actual = getComputedStyle(node);
          const reference = document.createElement("span");
          reference.style.cssText = "font:var(--weight-regular) var(--type-hint-size)/var(--leading-meta) var(--font-ui);color:var(--muted)";
          node.parentElement!.append(reference);
          const expected = getComputedStyle(reference);
          const match = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "color"]
            .every(key => actual.getPropertyValue(key) === expected.getPropertyValue(key));
          reference.remove();
          return actual.justifyContent === "center" && match;
        })).toBe(true);
      } else await expect(dots).toHaveCount(0);
      await capture(mode + "-empty");
      if (width === 390) {
        const viewport = report.locator(".full-chart__grid-scroll");
        const step = await grid.evaluate(table => {
          const cells = table.querySelector<HTMLTableRowElement>("tbody tr:last-child")!.cells;
          return cells[7].offsetLeft - cells[1].offsetLeft;
        });
        await buttons.nth(1).locator("span").click();
        await expect.poll(() => viewport.evaluate(el => el.scrollLeft)).toBeCloseTo(step, 0);
        await expect(buttons.nth(1)).toHaveAttribute("aria-current", "page");
        await expect(buttons.first()).not.toHaveAttribute("aria-current", "page");
        await capture(mode + "-next");
        await buttons.first().press("Enter");
        await expect.poll(() => viewport.evaluate(el => el.scrollLeft)).toBe(0);
        await expect(buttons.first()).toHaveAttribute("aria-current", "page");
        await buttons.first().blur();
      }
    };
    const reading = report.locator("article.aspect-reading");
    const text = reading.locator("p").first();
    const grid = report.getByRole("table");
    const hint = report.locator("summary", { hasText: "Aspect legend" });
    const symbols = report.locator(".full-chart__legend");
    const contact = grid.getByRole("button", { name: /Neptune square Mercury, orb/ });
    const checkSquareFills = async () => {
      const fills = await grid.locator("tbody td").evaluateAll(cells => cells.map(cell => {
        const button = cell.querySelector("button");
        return {
          base: getComputedStyle(cell).backgroundColor,
          tint: button && getComputedStyle(button).backgroundColor,
          selected: button?.getAttribute("aria-pressed") === "true",
          point: cell.classList.contains("full-chart__grid-point"),
        };
      }));
      const clear = "rgba(0, 0, 0, 0)";
      const blanks = fills.filter(cell => !cell.point && !cell.tint);
      const active = fills.filter(cell => cell.tint && !cell.selected);
      const selected = fills.filter(cell => cell.selected);
      expect(blanks.length).toBeGreaterThan(0);
      expect(new Set(blanks.map(cell => cell.base)).size).toBe(1);
      expect(active.length).toBeGreaterThan(0);
      expect(fills.every(cell => cell.base !== clear)).toBe(true);
      expect(active.every(cell => cell.tint === clear && cell.base === blanks[0].base)).toBe(true);
      expect(selected).toHaveLength(1);
      expect(selected[0].tint).not.toBe(clear);
      expect(active.every(cell => cell.tint !== selected[0].tint)).toBe(true);
    };
    // Dec 29 owner screenshots: both grids share the full chart's labels, neutral squares and inline key.
    const checkNamedRows = async (sky: boolean) => {
      const rows = await grid.locator("tbody tr").evaluateAll(nodes => nodes.map(row => {
        const th = row.querySelector("th")!;
        const name = th.querySelector(".full-chart__row-name")!;
        const position = th.querySelector("span[title]")!;
        const glyph = th.querySelector(".full-chart__glyph")!;
        const diagonal = row.querySelector(".full-chart__grid-point");
        return {
          named: th.title.startsWith(name.textContent! + " "),
          glyph: glyph.textContent,
          diagonal: diagonal?.textContent,
          fits: [name, position].every(part => {
            const box = part.getBoundingClientRect();
            const cell = th.getBoundingClientRect();
            return box.left >= cell.left && box.right <= cell.right + 1 &&
              box.top >= cell.top - 1 && box.bottom <= cell.bottom + 1 && part.scrollWidth <= part.clientWidth + 1;
          }),
          singleLine: !name.textContent?.endsWith("Node") || name.getBoundingClientRect().height < 20,
          position: position.textContent,
          height: th.getBoundingClientRect().height,
        };
      }));
      if (sky) expect(rows).toHaveLength(12);
      expect(rows[0].glyph).toContain("☉");
      for (const row of rows) {
        expect(row).toMatchObject({ named: true, fits: true, singleLine: true, height: width === 390 ? 44 : 40 });
        expect(row.glyph).toBeTruthy();
        if (sky) expect(row.glyph).toBe(row.diagonal);
        expect(row.position).toMatch(/°.*′/);
      }
      await expect(grid.getByRole("rowheader").first()).toContainText("Sun");
      expect(await grid.locator("td button").evaluateAll(buttons => buttons.every(button =>
        button.children.length === 2 && button.getAttribute("aria-label")!.endsWith(button.lastElementChild!.textContent!)))).toBe(true);
    };
    const checkTransitAxes = async () => {
      await checkNamedRows(false);
      const size = width === 390 ? 44 : 40;
      const columns = await grid.locator("thead th[scope=col]:not([rowspan])").evaluateAll(nodes => nodes.map(th => {
        const point = th.querySelector(".full-chart__axis-point")!;
        const glyph = point.querySelector(".full-chart__glyph")!;
        const placement = th.querySelector(".full-chart__column-position")!;
        const sign = placement.querySelector(".full-chart__glyph")!;
        const rect = point.getBoundingClientRect();
        const cell = th.getBoundingClientRect();
        // The surface spans the table spacing. Only the placements and glyphs must fit inside each header.
        const fits = [placement, point].every(part => {
          const box = part.getBoundingClientRect();
          return box.left >= cell.left - 1 && box.right <= cell.right + 1 &&
            box.top >= cell.top - 1 && box.bottom <= cell.bottom + 1 &&
            part.scrollWidth <= part.clientWidth + 1 && part.scrollHeight <= part.clientHeight + 1;
        });
        return {
          size: [rect.width, rect.height], label: th.getAttribute("aria-label"), glyph: glyph.textContent,
          angle: glyph.hasAttribute("data-angle"), sign: sign.textContent,
          fontSize: getComputedStyle(glyph).fontSize, signSize: getComputedStyle(sign).fontSize,
          fits,
          centered: Math.abs(rect.left + rect.width / 2 - (th.getBoundingClientRect().left + th.clientWidth / 2)) < 1,
        };
      }));
      expect(columns).toHaveLength(await grid.locator("tbody tr").first().locator("td").count());
      for (const col of columns) {
        expect(col).toMatchObject({ size: [size, size], fits: true, centered: true, signSize: "15px" });
        expect(col.label).toMatch(/°.*′/);
        expect(col.glyph).toBeTruthy();
        expect(col.sign).toBeTruthy();
        expect(col.fontSize).toBe(col.angle ? "12px" : "15px");
      }
    };
    // Compare the two actual rendered grids with the same chart fixture and theme.
    const gridStyle = () => report.evaluate(root => {
      const properties = (selector: string) => {
        const node = root.querySelector(selector)!;
        const style = getComputedStyle(node);
        return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.letterSpacing, style.color];
      };
      return {
        label: properties(".full-chart__row-name"),
        placement: properties("tbody th span[title]"),
        orb: properties("button[aria-pressed=false] > span + span"),
        legend: properties(".full-chart__legend"),
        point: getComputedStyle(root.querySelector(".full-chart__grid-point, .full-chart__axis-point")!).backgroundColor,
        base: getComputedStyle(root.querySelector("td[data-aspect]")!).backgroundColor,
        selected: getComputedStyle(root.querySelector("button[aria-pressed=true]")!).backgroundColor,
      };
    });
    const assertLayout = async (mode: string, beforeSelection: string[][]) => {
      const sky = mode === "sky";
      await expect(report).toHaveAttribute("data-chart-kind", mode);
      await expect(report.getByRole("tab")).toHaveCount(0);
      await expect(report.locator("h2")).toHaveText("Aspect grid");
      await expect(report.getByRole("heading", { level: 3 }).first()).toHaveText("Aspects");
      await expect(report.locator("h2")).toHaveCSS("font-family", /Newsreader/);
      await expect(report.locator("h2")).toHaveCSS("font-size", width === 390 ? "24px" : "26px");
      if (width === 1440) {
        await expect(report.locator(".full-chart__aspects")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
        await expect(reading).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      }
      if (!sky) {
        // Dec 29 owner correction: the surface starts below Natal and to the right of Transit.
        const clear = "rgba(0, 0, 0, 0)";
        const canvas = await panel.evaluate(node => getComputedStyle(node).backgroundColor);
        const surface = await reading.evaluate(node => getComputedStyle(node).backgroundColor);
        await expect(grid).toHaveCSS("background-color", clear);
        await expect(grid.locator("th[scope=colgroup]")).toHaveCSS("background-color", clear);
        await expect(grid.locator("thead th[rowspan]")).toHaveCSS("background-color", canvas);
        await expect(grid.getByRole("rowheader").first()).toHaveCSS("background-color", surface);
        await expect(grid.locator(".full-chart__axis-point").first()).not.toHaveCSS("background-color", surface);
        for (const region of [grid.locator("tbody"), grid.locator(".full-chart__column").first()]) {
          expect(await region.evaluate(el => getComputedStyle(el, "::before").backgroundColor)).toBe(surface);
        }
        const natal = (await grid.locator("th[scope=colgroup] span").boundingBox())!;
        const transit = (await grid.locator("th[rowspan] span").boundingBox())!;
        const column = (await grid.locator(".full-chart__column").first().boundingBox())!;
        const row = (await grid.locator("tbody th").first().boundingBox())!;
        expect(natal.y + natal.height).toBeLessThan(column.y);
        expect(transit.x + transit.width).toBeLessThan(column.x);
        expect(transit.y + transit.height).toBeLessThan(row.y);
        if (width === 1440) await expect(grid.locator(".full-chart__column-position").first()).toHaveCSS("background-color", clear);
      }
      expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      await expect(text).toBeVisible({ timeout: 25000 });
      expect((await text.innerText()).length).toBeGreaterThan(30);
      if (width === 1440) {
        const body = (await report.locator(".full-chart__body").boundingBox())!;
        const card = (await reading.boundingBox())!;
        expect(card.y + card.height / 2).toBeCloseTo(body.y + body.height / 2, 0);
        const matrix = (await grid.boundingBox())!;
        expect(card.x).toBeGreaterThan(matrix.x + matrix.width);
      }
      const copy = await text.evaluate(node => {
        const actual = getComputedStyle(node);
        const reference = document.createElement("p");
        reference.style.cssText = "font:var(--weight-regular) var(--text-body)/var(--leading-body) var(--font-body);letter-spacing:var(--tracking-body)";
        node.parentElement!.append(reference);
        const target = getComputedStyle(reference);
        const match = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing"]
          .every(key => actual.getPropertyValue(key) === target.getPropertyValue(key));
        reference.remove();
        return match;
      });
      expect(copy).toBeTruthy();
      if (sky) {
        if (width === 1440) await expect(grid).toHaveCSS("clip-path", /^polygon/);
        await checkNamedRows(true);
      } else await checkTransitAxes();
      await checkSquareFills();
      await expect(grid.locator("button[aria-pressed=true] .full-chart__glyph")).toBeVisible();
      expect(await neutralColors()).toEqual(beforeSelection);
      await expect(grid.locator("[data-guide], [data-selected]")).toHaveCount(0);
      if (width === 390) {
        await expect(grid.locator("button[aria-pressed=true]")).toBeInViewport({ ratio: 1 });
        // The dedicated phone grids scroll horizontally to keep adjacent targets thumb-sized.
        expect(await grid.evaluate(el => el.scrollWidth - el.parentElement!.clientWidth)).toBeGreaterThan(0);
        expect(await grid.locator("td button").evaluateAll(buttons => buttons.every(button => {
          const rect = button.getBoundingClientRect();
          const cell = button.parentElement!;
          const bounds = cell.getBoundingClientRect();
          const style = getComputedStyle(button);
          // The full square is a touch target, including after selection.
          return rect.width >= 44 && rect.height >= 44 &&
            rect.width === bounds.width && rect.height === bounds.height &&
            style.borderRadius === getComputedStyle(cell).borderRadius &&
            getComputedStyle(button, "::before").content === "none" &&
            getComputedStyle(button.firstElementChild!).color === style.color;
        }))).toBeTruthy();
        await expect(report.locator(".full-chart__grid-hint")).toHaveCount(0);
        await expect(grid).not.toHaveAttribute("aria-describedby", /.+/);
        expect(await panel.evaluate(el => el.scrollTop)).toBe(0);
      }
      const outlined = await report.locator(".full-chart__aspects, .aspect-reading, th, th span, td").evaluateAll(nodes =>
        nodes.filter(node => {
          const style = getComputedStyle(node);
          // Chromium reports a default outline width even when its style is none.
          return style.outlineStyle !== "none" ||
            [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth]
              .some(width => parseFloat(width) > 0);
        }).map(node => node.className || node.tagName));
      expect(outlined).toEqual([]);
      await expect(hint).toHaveCount(0);
      await expectLegendBelowGrid(grid, symbols);
      await expect(symbols.locator(":scope > span")).toHaveCount(sky ? 3 : 4);
      await expect(symbols.getByText("Quincunx")).toHaveCount(sky ? 0 : 1);
      if (sky) await expect(grid.locator('[data-aspect="quincunx"]')).toHaveCount(0);
      await expect(grid.locator("button[aria-pressed=true] > span")).toHaveCount(2);
      await expect(reading).toHaveCSS("border-radius", "20px");
      await expect(reading.locator("div.aspect-reading__meta")).toContainText("Orb");
      await expect(reading.locator("time")).toBeVisible();
      const endOfCopy = (await reading.locator("p").last().boundingBox())!;
      for (const detail of await reading.locator(".aspect-reading__meta").all()) {
        expect((await detail.boundingBox())!.y).toBeGreaterThanOrEqual(endOfCopy.y + endOfCopy.height - 1);
      }
      await capture(mode + "-grid");
      await reading.screenshot({ path: info.outputPath(mode + "-reading.png"), animations: "disabled" });
      await panel.evaluate(node => { node.scrollTop = 0; });
    };
    await openGrid("sky");
    const skyColors = await neutralColors();
    await expect(reading).toHaveCount(0);
    await contact.click();
    await expect(reading.locator("h3")).toHaveText("Mercury square Neptune");
    await expect(reading.locator("time")).toHaveAttribute("datetime", "2026-12-26T19:46:49.000Z");
    await expect(reading.locator("time")).toContainText(/December 26, 2026.*2:46 PM EST/);
    if (width === 390) {
      const row = grid.getByRole("rowheader", { name: /^Neptune / });
      const firstColumn = row.locator("..").locator("td").first();
      const box = (await row.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual((await firstColumn.boundingBox())!.x + 1);
      await expect(report.locator(".full-chart__positions")).toHaveCount(0);
    }
    await assertLayout("sky", skyColors);
    const skyStyle = await gridStyle();
    const standaloneSky = width === 1440 ? await skyGridAppearance(report) : null;
    const skyCopy = await text.innerText();
    await contact.click();
    await expect(reading).toHaveCount(0);
    await expect(grid.locator("button[aria-pressed=true]")).toHaveCount(0);
    expect(await neutralColors()).toEqual(skyColors);
    await report.getByRole("button", { name: "Back", exact: true }).click();
    await expect(panel).toHaveCount(0);
    await expect(page).toHaveURL(/#sky$/);
    await expect(skyButton).toBeVisible();
    if (standaloneSky) {
      await openReport(page, "sky");
      const full = panel.locator(".full-chart:not([data-grid-only])");
      await full.getByRole("button", { name: /Neptune square Mercury, orb/ }).click();
      await capture("sky-full-chart");
      expect(standaloneSky).toEqual(await skyGridAppearance(full));
      await full.getByRole("button", { name: "Back", exact: true }).click();
      await expect(panel).toHaveCount(0);
    }
    await page.goto("/#you?tab=chart");
    await expect(page.getByRole("tab", { name: "Natal Chart", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(transitButton).toHaveCount(0);
    const transits = page.getByRole("tab", { name: "Transits", exact: true });
    await transits.click();
    await expect(transits).toHaveAttribute("aria-selected", "true");
    await openGrid("transit");
    const transitColors = await neutralColors();
    const natal = grid.getByRole("button", { name: /^Transiting Sun in Capricorn opposition natal Jupiter in Cancer,/ });
    await natal.click();
    await expect(reading.locator("h3")).toHaveText("Sun opposite natal Jupiter");
    await assertLayout("transit", transitColors);
    expect(await gridStyle()).toEqual(skyStyle);
    const natalLabel = grid.getByRole("columnheader", { name: "Natal positions" }).locator("span");
    const transitLabel = grid.getByRole("columnheader", { name: "Transiting positions" }).locator("span");
    await expect(natalLabel).toHaveText("Natal");
    await expect(transitLabel).toHaveText("Transit");
    const ink = await report.evaluate(node => getComputedStyle(node).color);
    await expect(natalLabel).toHaveCSS("color", ink);
    await expect(transitLabel).toHaveCSS("color", ink);
    const labelType = (label: Locator) => label.evaluate(node => {
      const style = getComputedStyle(node);
      return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.letterSpacing];
    });
    expect(await labelType(transitLabel)).toEqual(await labelType(natalLabel));
    if (width === 390) {
      // A filled header behind the two tiles visually joins them, even with a CSS gap.
      const column = grid.locator("thead th").filter({ has: page.locator(".full-chart__axis-point") }).first();
      await expect(column).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      const placement = (await column.locator(".full-chart__column-position").boundingBox())!;
      const planet = (await column.locator(".full-chart__axis-point").boundingBox())!;
      expect(planet.y - placement.y - placement.height).toBeCloseTo(2, 0);
    }
    const overflow = report.getByRole("button", { name: "Grid settings" });
    const settings = report.getByRole("menu", { name: "Grid settings" });
    const emptyAxes = settings.getByRole("menuitemcheckbox", { name: "Hide empty rows and columns" });
    await expect(overflow.locator("svg.lucide-settings")).toBeVisible();
    const close = report.getByRole("button", { name: "Close full-screen chart" });
    const surface = await close.evaluate(node => getComputedStyle(node).backgroundColor);
    await expect(overflow).toHaveCSS("background-color", surface);
    await expect(settings).toHaveCount(0);
    const visibleRows = await grid.getByRole("rowheader").count();
    const closedGrid = (await grid.boundingBox())!;
    await overflow.click();
    await expect(overflow).toHaveAttribute("aria-expanded", "true");
    await expect(overflow).toHaveCSS("background-color", surface);
    await expect(settings).toBeInViewport({ ratio: 1 });
    await expect(settings.getByRole("heading")).toHaveCount(0);
    await expect(settings).toHaveText("Hide empty rows and columns");
    await expect(settings).toHaveCSS("position", "absolute");
    await expect(settings).toHaveCSS("border-radius", "20px");
    expect((await grid.boundingBox())!.y).toBeCloseTo(closedGrid.y, 0);
    await expect(settings).toHaveCSS("border-top-width", "0px");
    const anchor = (await overflow.boundingBox())!;
    const settingsBounds = (await settings.boundingBox())!;
    expect(settingsBounds.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
    expect(settingsBounds.x + settingsBounds.width).toBeCloseTo(anchor.x + anchor.width, 0);
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(emptyAxes).toHaveCSS("border-top-width", "0px");
    await expect(emptyAxes).toBeInViewport();
    await expect(natal).toBeInViewport();
    await expect(emptyAxes).toBeFocused();
    await expect(emptyAxes).toBeChecked();
    await expect(text).toBeVisible();
    await expectLegendBelowGrid(grid, symbols);
    await capture("transit-settings");
    await emptyAxes.click();
    await expect(emptyAxes).not.toBeChecked();
    const allRows = await grid.getByRole("rowheader").count();
    expect(allRows).toBeGreaterThan(visibleRows);
    await checkTransitAxes();
    await expectLegendBelowGrid(grid, symbols);
    await checkSquareFills();
    await capture("transit-all");
    if (width === 390) {
      await page.setViewportSize({ width: 320, height: 720 });
      const pageButtons = report.locator(".full-chart__page-dots button");
      await expect(pageButtons).toHaveCount(5);
      const scroller = report.locator(".full-chart__grid-scroll");
      const label = grid.getByRole("rowheader").first();
      const start = (await label.boundingBox())!.x;
      await scroller.evaluate(el => { el.scrollLeft = el.scrollWidth; });
      await expect(pageButtons.last()).toHaveAttribute("aria-current", "page");
      expect(Math.abs((await label.boundingBox())!.x - start)).toBeLessThanOrEqual(1);
      expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await emptyAxes.press("Space");
    await expect(emptyAxes).toBeChecked();
    if (width === 390) {
      await expect(report.locator(".full-chart__page-dots button")).toHaveCount(4);
      await page.setViewportSize({ width, height: 844 });
      await expect(report.locator(".full-chart__page-dots button")).toHaveCount(3);
    }
    await expect(grid.getByRole("rowheader")).toHaveCount(visibleRows);
    await expect(natal).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(emptyAxes).toHaveCount(0);
    await expect(overflow).toBeFocused();
    await expect(overflow).toHaveAttribute("aria-expanded", "false");
    expect(await text.innerText()).not.toBe(skyCopy);
    const natalCopy = await text.innerText();
    await overflow.press("ArrowDown");
    await emptyAxes.click();
    await expect(grid.getByRole("rowheader")).toHaveCount(allRows);
    await page.reload();
    await expect(grid.getByRole("rowheader")).toHaveCount(allRows);
    await overflow.click();
    await expect(emptyAxes).not.toBeChecked();
    await emptyAxes.click();
    await report.locator("h2").click();
    await expect(settings).toHaveCount(0);
    await expect(grid.getByRole("rowheader")).toHaveCount(visibleRows);
    await expect(natal).toHaveAttribute("aria-pressed", "true");
    await expect(text).toHaveText(natalCopy);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page).toHaveURL(/#you(?:\?tab=transits)?$/);
    await expect(transits).toHaveAttribute("aria-selected", "true");
    await expect(transitButton).toBeVisible();
    await page.goto("/#sky?view=aspect-grid");
    await expect(report).toHaveAttribute("data-chart-kind", "sky");
    await expect(report.getByRole("tablist")).toHaveCount(0);
    await expect(contact).toHaveAttribute("aria-pressed", "true");
    await expect(text).toHaveText(skyCopy);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page).toHaveURL(/#sky$/);
    await expect(skyButton).toBeVisible();
  });
}

test.describe("Phone aspect targets", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 740 }, reducedMotion: "reduce" });
  for (const mode of ["sky", "transit"]) test(`${mode} supports taps, swipes and column controls`, async ({ page }) => {
    test.setTimeout(60000);
    await page.clock.setFixedTime(new Date("2026-12-26T19:15:00Z"));
    await prepareChartReport(page, "light", "Fixture Friend");
    await healthyEphemerisProbe(page);
    await page.goto(mode === "sky" ? "/#sky?view=aspect-grid" : "/#you?tab=transits&view=aspect-grid");
    const report = page.locator(".full-chart[data-grid-only]");
    const grid = report.getByRole("table");
    const scroller = report.locator(".full-chart__grid-scroll");
    const dots = report.locator(".full-chart__page-dots");
    const buttons = dots.getByRole("button");
    const pages = mode === "sky" ? 3 : 4;
    await expect(buttons).toHaveCount(pages, { timeout: 30000 });
    // At 320px Jupiter is on the second page. Opening the grid must not scroll to the article.
    await expect(buttons.nth(mode === "sky" ? 0 : 1)).toHaveAttribute("aria-current", "page");
    const opening = grid.locator('button[aria-pressed="true"]');
    await expect(opening).toBeInViewport({ ratio: 1 });
    await expect(report.locator("article.aspect-reading h3")).toBeVisible();
    expect(await report.evaluate(el => el.closest(".full-chart-panel")!.scrollTop)).toBe(0);
    await opening.tap();
    await expect(report.locator("article.aspect-reading")).toHaveCount(0);
    if (mode === "transit") await buttons.first().tap();
    await expect(buttons.first()).toHaveAttribute("aria-current", "page");
    const prompt = report.locator(".full-chart__grid-hint");
    await expect(prompt).toBeInViewport({ ratio: 1 });
    if (mode === "sky") {
      await page.setViewportSize({ width: 720, height: 740 });
      await expect(dots).toHaveCount(0);
      await expectLegendBelowGrid(grid, prompt);
      await page.setViewportSize({ width: 320, height: 740 });
      await expect(buttons.first()).toHaveAttribute("aria-current", "page");
    }
    const rowHeader = grid.getByRole("rowheader").first();
    expect(await report.evaluate(el => el.closest(".full-chart-panel")!.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const rowPlanet = rowHeader.getByText("Sun", { exact: true });
    await expect(rowPlanet).toBeInViewport({ ratio: 1 });
    const planetX = (await rowPlanet.boundingBox())!.x;
    const initial = (await rowHeader.boundingBox())!.x;
    const first = grid.locator("td button").first();
    const cell = (await first.boundingBox())!;
    expect(Math.min(cell.width, cell.height)).toBeGreaterThanOrEqual(44);
    await first.tap({ position: { x: 5, y: 5 } });
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expect(prompt).toHaveCount(0);
    await expect(report.locator("article.aspect-reading h3")).toBeVisible();
    // Direct page jumps must not change the selected reading or require a swipe.
    await buttons.last().tap({ position: { x: 5, y: 5 } });
    await expect(buttons.last()).toHaveAttribute("aria-current", "page");
    await expect.poll(() => scroller.evaluate(el => el.scrollWidth - el.clientWidth - el.scrollLeft)).toBeLessThanOrEqual(1);
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await buttons.first().tap();
    await expect(buttons.first()).toHaveAttribute("aria-current", "page");
    await first.tap();
    await expect(report.locator("article.aspect-reading")).toHaveCount(0);
    await expect(prompt).toBeVisible();
    await buttons.nth(1).tap();
    await expect(buttons.nth(1)).toHaveAttribute("aria-current", "page");
    expect((await rowHeader.boundingBox())!.x).toBeCloseTo(initial, 0);
    expect((await rowPlanet.boundingBox())!.x).toBeCloseTo(planetX, 0);
    await expect(rowPlanet).toBeInViewport({ ratio: 1 });
    await buttons.first().tap();
    await expect(buttons.first()).toHaveAttribute("aria-current", "page");
    const point = (await first.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const y = point.y + point.height / 2;
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 280, y }] });
    for (const x of [250, 212, 166, 120]) {
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] });
    }
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
    await expect.poll(() => scroller.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    await expect(buttons.first()).not.toHaveAttribute("aria-current", "page");
    await expect(report.locator("article.aspect-reading")).toHaveCount(0);
    await scroller.evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await expect(buttons.last()).toHaveAttribute("aria-current", "page");
    await buttons.nth(pages - 2).tap();
    await expect(buttons.nth(pages - 2)).toHaveAttribute("aria-current", "page");
    await buttons.last().tap();
    await expect(buttons.last()).toHaveAttribute("aria-current", "page");
    const far = await grid.locator("td:has(button)").evaluateAll(cells => Math.max(...cells.map(cell => (cell as HTMLTableCellElement).cellIndex)));
    const last = grid.locator(`tbody tr > td:nth-child(${far + 1}) button`).first();
    await last.tap();
    await expect(last).toHaveAttribute("aria-pressed", "true");
    await expect(grid.locator("button[aria-pressed=true]")).toHaveCount(1);
    await expect(report.locator("article.aspect-reading h3")).toBeInViewport();
  });
});

async function houseGeometry(wheel: Locator) {
  return wheel.locator('.synastry-house-labels text').evaluateAll(nodes => nodes.map(node =>
    [node.textContent, node.getAttribute('x'), node.getAttribute('y'), node.getAttribute('transform')]));
}

async function exportedHouses(page: Page, svg: string) {
  return page.evaluate(text => {
    const wheel = new DOMParser().parseFromString(text, 'image/svg+xml').querySelector('svg svg');
    return [...(wheel?.querySelectorAll('text') ?? [])].filter(node => /^(?:[1-9]|1[0-2])$/.test(node.textContent ?? ''))
      .map(node => [node.textContent, node.getAttribute('x'), node.getAttribute('y'), node.getAttribute('transform')]);
  }, svg);
}

async function openReport(page: Page, kind: string) {
  if (kind === "sky") {
    await page.goto("/#sky");
    await page.getByRole("button", { name: "Open full current sky chart", exact: true }).click();
  } else if (kind === "natal" || kind === "transit") {
    await page.goto(kind === "transit" ? "/#you?tab=transits" : "/#you");
    await expect(page.locator(".chart-layout__visual")).toHaveAttribute("data-chart-calculation-status", "ready", { timeout: 30000 });
    if (kind === "natal") await page.getByRole("tab", { name: "Natal Chart", exact: true }).click();
    await page.getByRole("button", { name: `Open full ${kind} chart`, exact: true }).click();
  } else {
    await page.goto("/#friends?tab=charts");
    await page.getByRole("button", { name: "Open Fixture Friend", exact: true }).click();
    const label = kind === "synastry" ? "Synastry" : "Composite";
    const tab = page.getByRole("tab", { name: label, exact: true });
    if (await tab.isVisible()) await tab.click();
    else { await page.getByRole("button", { name: /More, \d+ sections/ }).click(); await page.getByRole("menuitemradio", { name: new RegExp("^" + label) }).click(); }
    await page.getByRole("button", { name: "Full-screen chart", exact: true }).click();
  }
  await expect(page.locator(`.full-chart[data-chart-kind="${kind}"]`)).toBeVisible();
  await expect(page.locator(".full-chart__wheel svg").first()).toBeVisible();
}

async function openDownloadOptions(page: Page, report: Locator) {
  const download = report.getByRole("button", { name: "Download chart", exact: true });
  const menu = report.getByRole("button", { name: "Chart options", exact: true });
  const trigger = await download.isVisible() ? download : menu;
  await trigger.click();
  if (trigger === menu) await page.getByRole("dialog", { name: "Chart options", exact: true })
    .getByRole("button", { name: "Download chart", exact: true }).click();
  return { dialog: page.getByRole("dialog", { name: "Download chart", exact: true }), trigger };
}

type ArtworkWindow = Window & { chartArtworkUnderTest?: Promise<string> };

async function captureArtwork(page: Page) {
  await page.evaluate(() => {
    const holder = window as ArtworkWindow;
    delete holder.chartArtworkUnderTest;
    const create = URL.createObjectURL;
    URL.createObjectURL = (blob) => {
      if (blob instanceof Blob && blob.type.startsWith("image/svg+xml")) {
        holder.chartArtworkUnderTest = blob.text();
        URL.createObjectURL = create;
      }
      return create.call(URL, blob);
    };
  });
}

async function capturedArtwork(page: Page) {
  await page.waitForFunction(() => Boolean((window as ArtworkWindow).chartArtworkUnderTest));
  return page.evaluate(() => (window as ArtworkWindow).chartArtworkUnderTest!);
}

function verifyPng(bytes: Buffer, height: number) {
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  expect(bytes.readUInt32BE(16)).toBe(1080);
  expect(bytes.readUInt32BE(20)).toBe(height);
}

// The December 3 chart handoff defines separate desktop and responsive-web layouts.
for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
  test(`full-page chart follows the ${width} web handoff in ${theme}`, async ({ page }, info) => {
    const height = width === 390 ? 844 : 1000;
    await page.setViewportSize({ width, height });
    await prepareChartReport(page, theme, "Fixture Friend");
    await openReport(page, "natal");
    const report = page.locator(".full-chart");
    await page.evaluate(() => document.fonts.ready);
    const title = report.locator("h2");
    await expect(title).toHaveText("Test Reader");
    await expect(title).toHaveCSS("font-family", /Newsreader/);
    await expect(title).toHaveCSS("font-size", width === 390 ? "24px" : "26px");
    await expect(title).toHaveCSS("font-weight", "400");
    await expect(report.getByRole("tablist")).toHaveCount(0);
    await expect(report.locator(".full-chart__brand")).toContainText("tldrastro.com");
    await expect(report.locator(".full-chart__brand")).toBeInViewport();
    await expect(report.locator(".interactive-zodiac-wheel__caption")).toBeHidden();
    const panel = page.locator(".full-chart-panel");
    const box = (await panel.boundingBox())!;
    const wheel = (await report.locator(".full-chart__wheel").boundingBox())!;
    const grid = (await report.locator(".full-chart__grid").boundingBox())!;
    if (width === 390) {
      expect(box.width).toBe(width);
      expect(wheel.width).toBe(358);
      expect(grid.y).toBeGreaterThan(wheel.y + wheel.height);
      await expect(report.locator(".full-chart__positions li")).toHaveCount(12);
      await expect(report.locator(".full-chart__signatures > span")).toHaveCount(3);
      const cell = (await report.locator(".full-chart__grid td").first().boundingBox())!;
      expect([cell.width, cell.height]).toEqual([16, 16]);
      await expect(report.locator(".full-chart__brand > span").last()).toHaveCSS("font-size", "13px");
      const dimensions = await panel.evaluate(node => [node.scrollHeight, node.clientHeight]);
      expect(dimensions[0]).toBeLessThanOrEqual(dimensions[1] + 1);
    } else {
      expect(box.x).toBeGreaterThan(0);
      expect(wheel.x + wheel.width).toBeLessThan(grid.x);
      await expect(report.getByRole("heading", { name: "Aspects", exact: true })).toBeVisible();
      await expect(report.locator(".full-chart__grid-point").first()).toHaveCSS("border-radius", "8px");
      await expect(report.locator(".full-chart__positions")).toHaveCount(0);
      await expect(report.locator(".full-chart__legend")).toContainText("Trine · Sextile");
      await expect(report.locator(".full-chart__legend")).toContainText("Quincunx");
    }
    await page.screenshot({ path: info.outputPath("full-chart.png") });

    const { dialog: options, trigger } = await openDownloadOptions(page, report);
    const formatControl = options.getByRole("tablist", { name: "Format" });
    await expect(formatControl.getByRole("tab")).toHaveText(["PDF", "PNG"]);
    await expect(options.getByText("Format", { exact: true })).toHaveCSS("font-family", /(?:ui-sans-serif|Atkinson)/);
    const downloadButton = options.getByRole("button", { name: "Download PDF", exact: true });
    await expect(downloadButton).toHaveCSS("background-color", "rgb(0, 75, 69)");
    expect((await formatControl.boundingBox())!.width).toBe((await downloadButton.boundingBox())!.width);
    await page.screenshot({ path: info.outputPath("export-options.png") });
    const optionsBox = (await options.boundingBox())!;
    expect(optionsBox.x).toBeGreaterThanOrEqual(0);
    expect(optionsBox.x + optionsBox.width).toBeLessThanOrEqual(width);
    if (width === 390) expect(Math.round(optionsBox.y + optionsBox.height)).toBe(height);
    await options.getByRole("tab", { name: "PNG", exact: true }).click();
    await options.getByRole("tab", { name: "Hide", exact: true }).click();
    await options.getByLabel("Include name", { exact: true }).uncheck();
    await page.keyboard.press("Escape");
    await expect(options).toBeHidden();
    await expect(trigger).toBeFocused();
    await openDownloadOptions(page, report);
    expect(await options.getByRole("tab", { name: "PNG", exact: true }).getAttribute("aria-selected")).toBe("true");
    await expect(options.getByLabel("Include name", { exact: true })).not.toBeChecked();
    await captureArtwork(page);
    const pending = page.waitForEvent("download");
    await options.getByRole("button", { name: "Download PNG", exact: true }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe("natal-chart-whole-sign.png");
    verifyPng(await readFile((await file.path())!), 1700);
    const svg = await capturedArtwork(page);
    expect(svg).not.toContain("Test Reader");
    expect(svg).not.toContain("Jan 1, 1990");
    expect(svg).toContain("Created with TLDR Astro");
    expect(svg).toContain("tldrastro.com");
    await expect(options.getByRole("button", { name: "Downloaded", exact: true })).toBeVisible();
    await options.getByRole("button", { name: "Close", exact: true }).click();
    const aspect = report.locator(".full-chart__grid button").first();
    await aspect.click();
    await expect(aspect).toHaveAttribute("aria-pressed", "true");
    await expect(report.locator(".full-chart__selection")).toContainText("Orb");
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) for (const theme of ["light", "dark"]) {
  test(`all five full charts, grids and branded PNG ${viewport.width} ${theme}`, async ({ page }, info) => {
    test.setTimeout(120000);
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize(viewport); await prepareChartReport(page, theme, "Fixture Friend");
    for (const kind of ["sky", "natal", "transit", "synastry", "composite"]) {
      await openReport(page, kind);
      const report = page.locator(".full-chart");
      await page.evaluate(() => document.fonts.ready);
      await expect(report.locator("h2")).toHaveText(kind === "sky" ? "Sky now" : /Test Reader|Fixture Friend/);
      await expect(report.locator("h2")).toHaveCSS("font-family", /Newsreader/);
      await expect(report.locator("h2")).toHaveCSS("font-size", viewport.width === 390 ? "24px" : "26px");
      const panel = page.locator(".full-chart-panel");
      const geometry = await panel.evaluate(el => ({ scroll: el.scrollWidth, client: el.clientWidth }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1);
      if (kind === "sky") {
        await expect(report.locator('[data-aspect="quincunx"]')).toHaveCount(0);
        if (viewport.width === 1440) await expect(report.locator(".full-chart__legend")).not.toContainText("Quincunx");
      }
      if (kind === "natal" || kind === "sky") {
        const aspects = report.locator(".full-chart__aspects");
        await expect(aspects.locator("header")).toHaveText("Aspects");
        if (viewport.width === 1440) {
          await expect(aspects).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
          await expect(aspects.locator("table")).toHaveCSS("clip-path", /^polygon\(/);
          const sun = aspects.getByRole("rowheader", { name: /^Sun \d+°\d{2}′ \w+$/u });
          await expect(sun.getByText("Sun", { exact: true })).toBeVisible();
          await expect(sun.locator("span[title] > span:last-child")).toHaveText(/^\d+°\d{2}′$/u);
          await expect(aspects.getByRole("rowheader", { name: /^Moon /u })).toBeVisible();
          if (kind === "natal") await expect(aspects.getByRole("rowheader", { name: /^Mercury .* Rx$/u })).toBeVisible();
        }
      }
      if (kind === "sky") {
        const wheel = (await report.locator(".full-chart__wheel svg").first().boundingBox())!;
        expect(wheel.width).toBeCloseTo(viewport.width === 390 ? 358 : 640);
        if (viewport.width === 390) {
          expect(await panel.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
        }
      }
      const aspect = report.locator(".full-chart__grid button").first();
      await aspect.click();
      await expect(aspect).toHaveAttribute("aria-pressed", "true");
      await expect(report.locator(".full-chart__selection")).toContainText("Orb");
      const { dialog } = await openDownloadOptions(page, report);
      await dialog.getByRole("tab", { name: "PNG", exact: true }).click();
      if (kind === "sky") await dialog.getByLabel("Include date and location", { exact: true }).uncheck();
      else {
        await dialog.getByRole("tab", { name: "Hide", exact: true }).click();
        await dialog.getByRole("checkbox", { name: /^Include names?$/ }).uncheck();
      }
      await captureArtwork(page);
      const pending = page.waitForEvent("download");
      await dialog.getByRole("button", { name: "Download PNG", exact: true }).click();
      const file = await pending;
      verifyPng(await readFile((await file.path())!), 1700);
      expect(file.suggestedFilename()).not.toMatch(/fixture|reader|1990/i);
      const svg = await capturedArtwork(page);
      expect(svg).toContain("tldrastro.com");
      expect(svg).not.toContain("Fixture Friend");
      expect(svg).not.toContain("Test Reader");
      await dialog.getByRole("button", { name: "Close", exact: true }).click();
      await page.screenshot({ path: info.outputPath(`${kind}-overview.png`) });
      await report.getByRole("button", { name: kind === "sky" ? "Back" : "Close full-screen chart", exact: true }).click();
      await expect(report).toBeHidden();
    }
    expect(errors).toEqual([]);
  });
}

for (const width of [320, 390, 1440]) test(`Transit aspect grid fits and shows exact orbs at ${width}px`, async ({ page }, info) => {
  const mobile = width < 760;
  await page.setViewportSize({ width, height: mobile ? 844 : 1180 });
  await page.clock.setFixedTime(new Date("2026-12-06T17:00:00.000Z"));
  await prepareChartReport(page, width === 390 ? "dark" : "light", "Fixture Friend");
  await openReport(page, "transit");
  const report = page.locator(".full-chart");
  const aspects = report.getByRole("region", { name: "Aspects", exact: true });
  const heading = aspects.getByRole("heading", { name: "Aspects" });
  const legend = aspects.locator(".full-chart__legend");
  const region = aspects.getByRole("region", { name: mobile ? "Aspect grid" : "Scrollable aspect grid", exact: true });
  const grid = region.getByRole("table");
  const natalPositions = grid.getByRole("columnheader", { name: "Natal positions" });
  const transitingPositions = grid.getByRole("columnheader", { name: "Transiting positions" });
  const transitingSun = grid.getByRole("rowheader", { name: /^Sun .* Sagittarius$/u });
  const natalSun = grid.getByRole("columnheader", { name: /^Sun .* Capricorn$/u });
  const natalAscendant = grid.getByRole("columnheader", { name: /^Ascendant .* Aries$/u });
  const natalMidheaven = grid.getByRole("columnheader", { name: /^Midheaven .* Capricorn$/u });
  const natalNorthNode = grid.getByRole("columnheader", { name: /^North Node /u });
  expect(await page.locator(".full-chart-panel").evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await expect(grid.getByRole("rowheader")).toHaveCount(17);
  await expect(grid.getByRole("columnheader")).toHaveCount(19);
  await expect(natalPositions).toHaveAttribute("colspan", "17");
  await expect(natalPositions).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(aspects.getByText("Orbs in degrees and minutes", { exact: true })).toBeVisible();
  await expect(legend.locator(":scope > span")).toHaveText([
    /Conjunction/u, /Trine/u, /Sextile/u, /Square/u, /Opposition/u, /Quincunx/u,
  ]);
  expect((await heading.boundingBox())!.y).toBeLessThan((await natalPositions.boundingBox())!.y);
  await expectLegendBelowGrid(grid, legend);
  expect((await natalPositions.boundingBox())!.x).toBeCloseTo((await natalSun.boundingBox())!.x, 0);
  expect((await transitingPositions.boundingBox())!.x).toBeCloseTo((await transitingSun.boundingBox())!.x, 0);
  await expect(transitingSun.getByText(/^♐\uFE0E?$/u)).toBeVisible();
  await expect(natalSun.getByText(/^♑\uFE0E?$/u)).toBeVisible();
  await expect(natalSun.getByText("11°", { exact: true })).toBeVisible();
  await expect(natalSun.getByText("02′", { exact: true })).toBeVisible();
  expect((await natalSun.getByText("02′", { exact: true }).boundingBox())!.y)
    .toBeLessThan((await natalSun.getByText(/^☉\uFE0E?$/u).boundingBox())!.y);
  await expect(natalAscendant.getByText(/^♈\uFE0E?$/u)).toBeVisible();
  await expect(natalAscendant.getByText(mobile ? "↑" : "ASC", { exact: true })).toBeVisible();
  await expect(natalMidheaven.getByText(/^♑\uFE0E?$/u)).toBeVisible();
  await expect(natalMidheaven.getByText("MC", { exact: true })).toBeVisible();
  await expect(grid.getByRole("rowheader", { name: /^Lot of Fortune /u })).toHaveCount(1);
  await expect(natalNorthNode).toHaveCount(1);
  expect(await region.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await aspects.evaluate((node, top) => {
    const panel = node.closest(".full-chart-panel");
    if (panel) panel.scrollTop += node.getBoundingClientRect().top - panel.getBoundingClientRect().top - top;
  }, mobile ? 24 : 112);
  if (mobile) {
    const gridWidth = (await grid.boundingBox())!.width;
    const rowLabelWidth = (await transitingSun.boundingBox())!.width;
    expect(rowLabelWidth).toBeCloseTo(52, 0);
    expect((await natalSun.boundingBox())!.width).toBeCloseTo((gridWidth - rowLabelWidth) / 17, 0);
    await expect(natalMidheaven).toBeInViewport({ ratio: 0.99 });
    await expect(grid.getByRole("rowheader", { name: /^Midheaven /u })).toBeInViewport({ ratio: 0.99 });
  }
  const aspect = grid.getByRole("button", {
    name: "Transiting Sun in Sagittarius sextile natal North Node in Aquarius, orb 2°18′",
    exact: true,
  });
  if (mobile) {
    await expect(aspect.getByText("2°", { exact: true })).toBeVisible();
    await expect(aspect.getByText("18′", { exact: true })).toBeVisible();
  } else {
    await expect(aspect.getByText("2°18′", { exact: true })).toBeVisible();
  }
  const path = info.outputPath("transit-aspect-orbs.png");
  if (mobile) await page.screenshot({ path });
  else await aspects.screenshot({ path });
  await aspect.click();
  await expect(transitingSun.locator(".full-chart__axis-point")).toHaveCSS("outline-style", "solid");
  await expect(natalNorthNode.locator(".full-chart__axis-point")).toHaveCSS("outline-style", "solid");
  await expect(report.locator(".full-chart__selection")).toContainText("Orb 2°18′");
  if (mobile) await expect(aspects.getByRole("status")).toBeInViewport();

  const overflow = report.getByRole("button", { name: "Chart options", exact: true });
  const menu = page.getByRole("dialog", { name: "Chart options", exact: true });
  const filter = menu.getByRole("switch", { name: "Hide empty rows and columns", exact: true });
  const aspectLabels = await grid.locator("tbody button").evaluateAll(buttons =>
    buttons.map(button => button.getAttribute("aria-label")));
  await expect(aspects.getByRole("switch")).toHaveCount(0);
  await overflow.click();
  await expect(filter).toHaveAttribute("aria-checked", "false");
  await filter.click();
  await expect(filter).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(overflow).toBeFocused();
  await expect(grid.getByRole("rowheader")).toHaveCount(7);
  await expect(natalPositions).toHaveAttribute("colspan", "10");
  const occupied = await grid.locator("tbody tr").evaluateAll(rows => rows.map(row =>
    [...row.querySelectorAll("td")].map(cell => Boolean(cell.querySelector("button")))));
  expect(occupied.every(row => row.some(Boolean))).toBe(true);
  expect(occupied[0].every((_, column) => occupied.some(row => row[column]))).toBe(true);
  expect(await grid.locator("tbody button").evaluateAll(buttons =>
    buttons.map(button => button.getAttribute("aria-label")))).toEqual(aspectLabels);
  await expect(aspect).toHaveAttribute("aria-pressed", "true");
  expect(await region.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await overflow.click();
  await expect(filter).toHaveAttribute("aria-checked", "true");
  await filter.press("Space");
  await page.keyboard.press("Escape");
  await expect(grid.getByRole("rowheader")).toHaveCount(17);
  await expect(natalPositions).toHaveAttribute("colspan", "17");
});

for (const height of [600, 1024]) for (const theme of ["light", "dark"]) {
  test(`full-page tablet charts stay stacked at 768×${height} in ${theme}`, async ({ page }, info) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 768, height });
    await prepareChartReport(page, theme, "Fixture Friend");
    for (const kind of ["natal", "synastry", "sky"]) {
      await openReport(page, kind);
      const panel = page.locator(".full-chart-panel");
      const report = panel.locator(".full-chart");
      const wheel = (await report.locator(".full-chart__wheel").boundingBox())!;
      const card = (await report.locator(".full-chart__aspects").boundingBox())!;
      const brand = report.locator(".full-chart__brand");
      await expect(report.getByRole("heading", { name: "Aspects", exact: true })).toBeVisible();
      await expect(report.locator(".full-chart__grid td").first()).toHaveCSS("height", "40px");
      expect((await report.locator(".full-chart__grid td").first().boundingBox())!.width).toBeCloseTo(40);
      expect(wheel.width).toBeCloseTo(640);
      if (kind === "sky") {
        const drawing = (await report.locator(".full-chart__wheel svg").first().boundingBox())!;
        expect(drawing.width).toBeCloseTo(wheel.width);
      }
      expect(wheel.x + wheel.width / 2).toBeCloseTo(384);
      expect(wheel.y + wheel.height).toBeLessThan(card.y);
      expect(card.y + card.height).toBeLessThan((await brand.boundingBox())!.y);
      for (const area of [panel, report.locator(".full-chart__grid-scroll")]) {
        expect(await area.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      }
      const close = report.getByRole("button", { name: kind === "sky" ? "Back" : "Close full-screen chart", exact: true });
      const download = report.getByRole("button", { name: "Download chart", exact: true });
      await expect(download).toHaveAttribute("title", "Download chart");
      await expect(download).toHaveText("");
      for (const action of [download, close]) {
        await expect(action).toBeInViewport();
        const { width, height } = (await action.boundingBox())!;
        expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
      }
      await report.locator(".full-chart__aspects").scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`${kind}-aspect-grid.png`) });
      await brand.scrollIntoViewIfNeeded();
      await expect(brand).toBeInViewport();
      await expect(download).toBeInViewport();
      await expect(close).toBeInViewport();
      await download.click();
      const options = page.getByRole("dialog", { name: "Download chart", exact: true });
      await expect(options.getByRole("button", { name: "Download PDF", exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(download).toBeFocused();
      await close.click();
      await expect(panel).toBeHidden();
    }
  });
}

for (const width of [1081, 1280, 1320]) test(`the Sky aspect grid fits without shrinking its cells at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 850 });
  await prepareChartReport(page, "light", "Fixture Friend");
  await openReport(page, "sky");
  const report = page.locator(".full-chart");
  const wheel = (await report.locator(".full-chart__wheel svg").first().boundingBox())!;
  const card = (await report.locator(".full-chart__aspects").boundingBox())!;
  const cell = (await report.locator(".full-chart__grid td").first().boundingBox())!;
  expect(cell.width).toBeCloseTo(40);
  expect(cell.height).toBeCloseTo(40);
  if (width === 1081) {
    expect(wheel.width).toBeCloseTo(640);
    expect(wheel.y + wheel.height).toBeLessThan(card.y);
  } else {
    expect(wheel.width).toBeGreaterThanOrEqual(480);
    expect(wheel.x + wheel.width).toBeLessThan(card.x);
  }
  expect(await report.locator(".full-chart__grid-scroll").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath("sky-breakpoint.png") });
});

for (const width of [390, 1440]) test(`standard Sky, You and Friend charts offer a single download entry at ${width}px`, async ({ page }, info) => {
  test.setTimeout(90_000);
  const phone = width === 390;
  await page.setViewportSize({ width, height: phone ? 844 : 1000 });
  await prepareChartReport(page, phone ? "dark" : "light", "Fixture Friend");
  const format = phone ? "PNG" : "PDF";
  for (const kind of ["sky", "natal", "transit", "friend-natal", "friend-transit", "synastry", "compatibility", "composite"]) {
    const friend = /friend-|synastry|compatibility|composite/u.test(kind);
    await page.goto(`/?chart-download-check=${kind}${friend ? "#friends?tab=charts" : kind === "sky" ? "#sky" : `#you?tab=${kind === "natal" ? "chart" : "transits"}`}`);
    if (friend) {
      await page.getByRole("button", { name: "Open Fixture Friend", exact: true }).click();
      const label = kind === "friend-natal" ? "Natal" : kind === "friend-transit" ? "Transits" : kind.charAt(0).toUpperCase() + kind.slice(1);
      const tab = page.getByRole("tab", { name: label, exact: true });
      if (await tab.isVisible()) await tab.click();
      else { await page.getByRole("button", { name: /More, \d+ sections/ }).click(); await page.getByRole("menuitemradio", { name: new RegExp(`^${label}`) }).click(); }
      await expect(page.locator("#friend-chart-drawing svg").first()).toBeVisible();
    } else if (kind === "natal") {
      await page.getByRole("tablist", { name: "Natal chart display" }).getByRole("tab", { name: "Table", exact: true }).click();
      await expect(page.getByRole("region", { name: "Your natal placement table" }).getByRole("table")).toBeVisible();
    }
    const header = page.locator(friend ? ".friend-profile-heading" : kind === "sky" ? ".today-hero" : ".profile-heading");
    const label = friend ? "More actions for Fixture Friend" : kind === "sky" ? "Chart options" : "Profile options";
    const entry = header.locator(".full-chart__export").getByRole("button", { name: phone ? label : "Download", exact: true });
    await expect(entry).toHaveCount(1);
    if (phone) await expect(header.getByRole("button", { name: "Download", exact: true })).toHaveCount(0);
    await entry.click();
    if (phone) {
      const menu = page.getByRole("dialog", { name: label, exact: true });
      const item = menu.getByRole(kind === "sky" ? "button" : "menuitem", { name: "Download chart", exact: true });
      if (kind !== "sky") await expect(menu.getByRole("menuitem").first()).toHaveText("Download chart");
      await item.click();
    }
    const options = page.getByRole("dialog", { name: "Download chart", exact: true });
    await expect(options.getByRole("tab", { name: kind === "composite" ? "Chart + aspect grid" : "Full chart", exact: true })).toBeVisible();
    await expect(page.locator(".full-chart-panel")).toHaveCount(0);
    if (kind === "transit" || kind === "friend-transit") await expect(options.getByLabel("Include today’s aspects list")).toBeVisible();
    if (kind === "natal" || kind === "sky" || kind === "composite") {
      if (kind === "sky") await expect(options.getByLabel("Include date and location")).toBeChecked();
      await options.getByRole("tab", { name: format, exact: true }).click();
      const pending = page.waitForEvent("download");
      await options.getByRole("button", { name: `Download ${format}`, exact: true }).click();
      const file = await pending;
      const filename = info.outputPath(`${kind}.${format.toLowerCase()}`);
      await file.saveAs(filename);
      const bytes = await readFile(filename);
      if (phone) verifyPng(bytes, 1700);
      else expect(bytes.subarray(0, 8).toString()).toBe("%PDF-1.4");
      await expect(options.getByRole("button", { name: "Downloaded", exact: true })).toBeVisible();
    }
    await page.keyboard.press("Escape");
    await expect(options).toBeHidden();
    await expect(entry).toBeFocused();
  }
});

test("Natal table download waits for the lazy chart wheel", async ({ page }) => {
  await prepareChartReport(page, "light", "Fixture Friend");
  let releaseDrawing!: () => void;
  const drawingHeld = new Promise<void>(resolve => { releaseDrawing = resolve; });
  let drawingRequested = false;
  await page.route(url => /\/assets\/InteractiveZodiacWheel-[^/]+\.(?:js|css)$/u.test(url.pathname), async route => {
    drawingRequested = true;
    await drawingHeld;
    await route.continue();
  });

  try {
    await page.goto("/?chart-download-check=natal#you?tab=chart", { waitUntil: "domcontentloaded" });
    await page.getByRole("tablist", { name: "Natal chart display" }).getByRole("tab", { name: "Table", exact: true }).click();
    await expect(page.getByRole("region", { name: "Your natal placement table" }).getByRole("table")).toBeVisible();
    await expect.poll(() => drawingRequested).toBe(true);
    await expect(page.locator("#wheel-natal svg")).toHaveCount(0);
    await page.locator(".profile-heading").getByRole("button", { name: "Download", exact: true }).click();
    const options = page.getByRole("dialog", { name: "Download chart", exact: true });
    const pdf = page.waitForEvent("download");
    void pdf.catch(() => undefined);
    await options.getByRole("button", { name: "Download PDF", exact: true }).click();
    await expect(options.getByRole("button", { name: "Preparing your chart…", exact: true })).toBeVisible();
    // Keep the drawing unavailable long enough for the cold export code to load.
    await page.waitForTimeout(750);
    await expect(options.getByRole("alert")).toHaveCount(0);
    releaseDrawing();
    const pdfFile = await pdf;
    expect((await readFile((await pdfFile.path())!)).subarray(0, 8).toString()).toBe("%PDF-1.4");
    await expect(options.getByRole("button", { name: "Downloaded", exact: true })).toBeVisible();

    await options.getByRole("tab", { name: "PNG", exact: true }).click();
    const png = page.waitForEvent("download");
    await options.getByRole("button", { name: "Download PNG", exact: true }).click();
    const pngFile = await png;
    verifyPng(await readFile((await pngFile.path())!), 1700);
  } finally {
    releaseDrawing();
  }
});

for (const kind of ["sky", "natal"]) test(`${kind} full and wheel-only artwork download as PNG and PDF`, async ({ page }, info) => {
  test.setTimeout(90000);
  await prepareChartReport(page, "light", "Fixture Friend");
  await openReport(page, kind);
  const report = page.locator(".full-chart");
  const { dialog } = await openDownloadOptions(page, report);
  for (const format of ["PNG", "PDF"]) {
    await dialog.getByRole("tab", { name: format, exact: true }).click();
    await dialog.getByRole("tab", { name: format === "PNG" ? "Full chart" : "Wheel only", exact: true }).click();
    const pending = page.waitForEvent("download");
    await captureArtwork(page);
    await dialog.getByRole("button", { name: `Download ${format}`, exact: true }).click();
    const file = await pending;
    await file.saveAs(info.outputPath(`${kind}.${format.toLowerCase()}`));
    const bytes = await readFile((await file.path())!);
    const svg = await capturedArtwork(page);
    expect(svg).toContain("tldrastro.com");
    if (format === "PNG") {
      verifyPng(bytes, 1700);
      expect(svg).toContain('viewBox="0 0 1080 1700"');
      if (kind === "natal") {
        expect(svg).toContain("Test Reader");
        expect(svg).toContain("EST");
        expect(svg).toContain(">Chiron</text>");
        expect(file.suggestedFilename()).toMatch(/^test-reader-1990-01-01-natal-chart-whole-sign\.png$/);
      }
    } else {
      expect(bytes.subarray(0, 8).toString()).toBe("%PDF-1.4");
      expect(bytes.toString()).toContain("/Creator (TLDR Astro)");
      expect(svg).toContain('viewBox="0 0 1080 1080"');
      expect(svg).not.toContain(">Chiron</text>");
      expect(file.suggestedFilename()).toMatch(/-wheel\.pdf$/);
    }
  }
});

for (const theme of ["light", "dark"]) test(`download preserves both wheels and handles a failed asset in ${theme}`, async ({ page }, info) => {
  test.setTimeout(120000);
  await prepareChartReport(page, theme, "Fixture Friend");
  await openReport(page, "synastry");
  const report = page.locator(".full-chart");
  const wheel = report.locator('.sky-wheel-synastry');
  await expect(wheel.locator('.synastry-outer-house-labels text')).toHaveCount(12);
  await expect(wheel.locator('.synastry-inner-house-labels text')).toHaveCount(12);
  const houses = await houseGeometry(wheel);
  expect(await houseGeometry(page.locator('.friend-detail-chart-rail .sky-wheel-synastry'))).toEqual(houses);
  const outerAngle = Math.atan2(300 - Number(houses[0][2]), Number(houses[0][1]) - 300);
  const innerAngle = Math.atan2(300 - Number(houses[12][2]), Number(houses[12][1]) - 300);
  expect(Math.abs(Math.sin((outerAngle - innerAngle) / 2))).toBeGreaterThan(0.1);
  const glyphFilters = await report.locator(".full-chart__wheel svg image").evaluateAll(nodes => [...new Set(nodes.map(node => getComputedStyle(node).filter))]);
  const glyphColors = await wheel.locator('feFlood').evaluateAll(nodes => [...new Set(nodes.map(node => getComputedStyle(node).floodColor))]);
  const { dialog } = await openDownloadOptions(page, report);
  await dialog.getByLabel("Include names", { exact: true }).uncheck();
  await dialog.getByRole("tab", { name: "Hide", exact: true }).click();
  await dialog.getByRole("tab", { name: "PNG", exact: true }).click();
  await page.route("**/*.woff2", route => route.abort());
  await dialog.getByRole("button", { name: "Download PNG", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("The download could not be prepared.");
  await expect(dialog.getByRole("button", { name: "Download PNG", exact: true })).toBeEnabled();
  await page.unroute("**/*.woff2");
  await captureArtwork(page);
  const pending = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Try again", exact: true }).click();
  const file = await pending;
  await file.saveAs(info.outputPath("synastry.png"));
  verifyPng(await readFile((await file.path())!), 1700);
  const svg = await capturedArtwork(page);
  expect(svg).toContain("data:font");
  expect(await exportedHouses(page, svg)).toEqual(houses);
  const exportedFilters = await page.evaluate(text => [...new Set([...new DOMParser().parseFromString(text, 'image/svg+xml').querySelectorAll('image')].map(node => (node as SVGElement).style.filter))], svg);
  for (const filter of glyphFilters) {
    const fragment = filter.match(/#([^"')]+)/)?.[1];
    if (fragment) expect(exportedFilters.some(value => value.match(/#([^"')]+)/)?.[1] === fragment && !value.includes('http'))).toBe(true);
    else expect(exportedFilters).toContain(filter);
  }
  const exportedColors = await page.evaluate(text => [...new Set([...new DOMParser().parseFromString(text, 'image/svg+xml').querySelectorAll('feFlood')].map(node => (node as SVGElement).style.getPropertyValue('flood-color')))], svg);
  expect(exportedColors).toEqual(glyphColors);
  expect(svg).toContain("text-transform: uppercase");
  expect(svg).not.toContain("Fixture Friend");
  expect(svg).not.toContain("Test Reader");
  expect(svg).not.toMatch(/(?:href|src)="\//);
});

test("saved unknown-time natal chart stays reliable after reload", async ({ page }) => {
  await prepareChartReport(page, "dark", "Fixture Friend", true);
  for (let visit = 0; visit < 2; visit++) {
    await page.goto("/#friends?tab=charts"); await page.getByRole("button", { name: "Open Fixture Friend", exact: true }).click();
    await page.getByRole("tab", { name: "Natal", exact: true }).click();
    await page.getByRole("button", { name: "Open full natal chart", exact: true }).click();
    const report = page.locator(".full-chart"); await expect(report).toBeVisible();
    await expect(report.locator('.full-chart__grid [title="Ascendant"]')).toHaveCount(0);
    await expect(report.locator('.full-chart__identity p')).not.toContainText('Whole sign');
    await report.getByRole("button", { name: "Close full-screen chart", exact: true }).click(); await page.reload();
    await openReport(page, "synastry");
    const synastry = page.locator('.full-chart');
    await expect(synastry.locator('.synastry-outer-house-labels')).toHaveCount(0);
    await expect(synastry.locator('.synastry-inner-house-labels text')).toHaveCount(12);
    const houses = await houseGeometry(synastry.locator('.sky-wheel-synastry'));
    expect(await houseGeometry(page.locator('.friend-detail-chart-rail .sky-wheel-synastry'))).toEqual(houses);
    const { dialog } = await openDownloadOptions(page, synastry);
    await dialog.getByRole('tab', { name: 'PNG', exact: true }).click();
    await captureArtwork(page);
    const pending = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download PNG', exact: true }).click();
    const file = await pending;
    verifyPng(await readFile((await file.path())!), 1700);
    expect(await exportedHouses(page, await capturedArtwork(page))).toEqual(houses);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await synastry.getByRole('button', {name: 'Close full-screen chart', exact: true}).click();
  }
});
