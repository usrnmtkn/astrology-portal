import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { prepareChartReport } from "../helpers/chart-report-fixture";

test.describe.configure({ mode: "parallel" });

test("chart report calculation model retains precision and phase", async () => {
  await import("../../scripts/test-chart-reports.mts");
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
    await page.goto("/#you");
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

async function openOptions(report: Locator, selector: string) {
  const details = report.locator(selector);
  if (await details.getAttribute("open") === null) await details.locator("summary").click();
}

async function verifyGridPrecision(page: Page, csv: string) {
  const exact: Record<string, number> = { conjunction: 0, sextile: 60, square: 90, trine: 120, quincunx: 150, opposition: 180 };
  const rows = csv.replace(/^\uFEFF/, "").split(/\r?\n/).map(line => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map(match => match[1].replaceAll('""', '"')));
  const positions = new Map<string, number>();
  let section = "", checked = 0;
  for (const row of rows) {
    if (row[0] === "Chart ring") { section = "positions"; continue; }
    if (row[0] === "Row chart") { section = "aspects"; continue; }
    if (row.length !== 7) continue;
    if (section === "positions") positions.set(`${row[0]}|${row[1]}`, Number(row[4]));
    if (section === "aspects") {
      const radians = (positions.get(`${row[0]}|${row[1]}`)! - positions.get(`${row[2]}|${row[3]}`)!) * Math.PI / 180;
      const orb = Math.abs(Math.abs(Math.atan2(Math.sin(radians), Math.cos(radians))) * 180 / Math.PI - exact[row[4]]);
      expect(Math.abs(Number(row[5]) - orb), `${row[1]} ${row[4]} ${row[3]} CSV retains the calculated precision`).toBeLessThan(1e-7);
      // The independent trig calculation above checks numeric precision. At a
      // half-minute boundary its floating-point drift can change rounding, so
      // compare the grid label with the exact exported orb used by that grid.
      const minutes = Math.round(Number(row[5]) * 60), label = `${Math.floor(minutes / 60)}°${String(minutes % 60).padStart(2, "0")}′`;
      const cell = page.locator(".full-chart").getByRole("button", { name: `${row[1]} ${row[4]} ${row[3]}, orb ${label}`, exact: true });
      await expect(cell).toHaveCount(1);
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(0);
  await expect(page.locator(".full-chart__grid button")).toHaveCount(checked);
}

// Owner direction, 2026-11-28: simplify filtering and duplicate downloads,
// follow Cafe Astrology's reading order and proportions around the existing wheel and grid.
for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
  test(`compact full-page chart report ${width} ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 1000 });
    await prepareChartReport(page, theme, "Fixture Friend");
    await openReport(page, "natal");
    const report = page.locator(".full-chart");
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath("report-overview.png") });
    const sections = report.getByRole("heading", { level: 3 });
    await expect(sections).toHaveText(["Planet positions", "Aspect grid", "Chart wheel"]);
    for (const heading of await sections.all()) {
      await expect(heading).toHaveCSS("font-family", /Newsreader/);
      await expect(heading).toHaveCSS("font-size", "22px");
      await expect(heading).toHaveCSS("font-weight", "500");
      await expect(heading).toHaveCSS("line-height", "25.3px");
      await expect(heading).toHaveCSS("letter-spacing", "normal");
    }
    const positionTable = report.getByRole("table", { name: "Planet positions", exact: true });
    await expect(positionTable.getByRole("columnheader")).toHaveText(["Point", "Sign", "Degree", "House"]);
    const sunRow = positionTable.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Sun", exact: true }) });
    await expect(sunRow.getByRole("cell")).toHaveText(["Capricorn", "11°02′", "10"]);
    await expect(positionTable).toBeInViewport();
    await expect(report.locator(".full-chart__positions table")).toHaveCSS("font-size", "15px");
    const panel = (await page.locator(".full-chart-panel").boundingBox())!;
    expect(panel.x).toBe(0); expect(panel.y).toBe(0);
    expect(panel.width).toBe(width); expect(panel.height).toBe(1000);
    const reportBox = (await report.boundingBox())!;
    expect(reportBox.width).toBe(Math.min(width, 760));
    const drawing = await report.locator(".full-chart__wheel svg").first().innerHTML();
    const grid = await report.locator(".full-chart__grid").innerHTML();
    const options = report.locator(".full-chart__downloads summary");
    await options.click();
    await expect(report.getByRole("button", { name: /^Download/ })).toHaveCount(1);
    await expect(report.getByLabel("Download format", { exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath("export-options.png") });
    const optionsBox = (await report.locator(".full-chart__download-fields").boundingBox())!;
    expect(optionsBox.x).toBeGreaterThanOrEqual(0);
    expect(optionsBox.x + optionsBox.width).toBeLessThanOrEqual(width);
    await report.getByLabel("Download format", { exact: true }).selectOption("csv");
    await report.getByLabel("Download content", { exact: true }).selectOption("grid");
    await report.getByLabel("Include names and chart date").uncheck();
    await report.getByLabel("Download format", { exact: true }).press("Escape");
    await expect(report.locator(".full-chart__downloads")).not.toHaveAttribute("open");
    await expect(options).toBeFocused();
    const pending = page.waitForEvent("download");
    await report.getByRole("button", { name: "Download CSV", exact: true }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe("tldr-astro-natal-grid.csv");
    expect(await readFile((await file.path())!, "utf8")).not.toContain("Test Reader");
    await expect(report.getByRole("status").filter({ hasText: "Download ready." })).toBeVisible();
    await report.locator(".full-chart__grid-controls summary").click();
    await report.getByLabel("Show orbs", { exact: true }).uncheck();
    await expect(report.locator(".full-chart__grid button").first().locator("span")).toHaveCount(1);
    await report.getByLabel("Show orbs", { exact: true }).check();
    await report.getByLabel("Points & angles", { exact: true }).check();
    expect(await report.locator(".full-chart__grid td").count()).toBeGreaterThan(100);
    await report.getByLabel("Points & angles", { exact: true }).uncheck();
    expect(await report.locator(".full-chart__grid").innerHTML()).toBe(grid);
    expect(await report.locator(".full-chart__wheel svg").first().innerHTML()).toBe(drawing);
    await report.locator(".full-chart__grid-controls summary").click();
    const navigation = report.getByRole("navigation", { name: "Chart report sections" });
    const route = page.url();
    await navigation.getByRole("button", { name: "Aspect grid", exact: true }).click();
    await expect(report.getByRole("heading", { name: "Aspect grid", exact: true })).toBeFocused();
    await page.screenshot({ path: info.outputPath("aspect-grid.png") });
    await navigation.getByRole("button", { name: "Chart wheel", exact: true }).click();
    await expect(report.getByRole("heading", { name: "Chart wheel", exact: true })).toBeFocused();
    const wheel = report.locator(".full-chart__wheel svg").first();
    await expect(wheel).toBeInViewport({ ratio: 0.99 });
    const wheelBox = (await wheel.boundingBox())!;
    expect(wheelBox.width).toBeLessThanOrEqual(520);
    expect(wheelBox.width).toBeGreaterThanOrEqual(width > 760 ? 500 : 320);
    expect(Math.abs(wheelBox.x + wheelBox.width / 2 - width / 2)).toBeLessThan(2);
    await page.screenshot({ path: info.outputPath("chart-wheel.png") });
    expect(page.url()).toBe(route);
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) for (const theme of ["light", "dark"]) {
  test(`all five full charts, grids and branded CSV ${viewport.width} ${theme}`, async ({ page }, info) => {
    test.setTimeout(120000);
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    await page.setViewportSize(viewport); await prepareChartReport(page, theme, "Fixture Friend");
    for (const kind of ["sky", "natal", "transit", "synastry", "composite"]) {
      await openReport(page, kind);
      const report = page.locator(".full-chart");
      await page.evaluate(() => document.fonts.ready);
      await expect(report.locator("h2")).toHaveText(new RegExp(`^${kind}`, "i"));
      await expect(report.locator("h2")).toHaveCSS("font-family", /Newsreader/);
      await expect(report.locator("h2")).toHaveCSS("font-size", "36px");
      await expect(report.locator("h2")).toHaveCSS("font-weight", "500");
      await expect(report.locator("h2")).toHaveCSS("letter-spacing", "normal");
      await expect(report.locator("h2")).toHaveCSS("line-height", "41.4px");
      await expect(report.locator("h2")).toHaveCSS("margin", "0px");
      await expect(report.locator("h2")).toHaveCSS("text-transform", "none");
      await expect(report.locator("h2")).toHaveCSS("text-align", "start");
      expect(await report.locator("h2,h3").allTextContents()).toEqual([`${kind.charAt(0).toUpperCase() + kind.slice(1)} chart`, "Planet positions", "Aspect grid", "Chart wheel"]);
      if (kind === "transit" || kind === "synastry") {
        const [outer, inner] = await Promise.all(
          (await report.locator(".full-chart__positions table").all()).map(table => table.boundingBox())
        );
        if (viewport.width > 760) {
          expect(outer!.y).toBe(inner!.y);
          expect(outer!.x + outer!.width).toBeLessThan(inner!.x);
          expect(Math.abs(outer!.width - inner!.width)).toBeLessThan(1);
        } else {
          expect(outer!.x).toBe(inner!.x);
          expect(outer!.y + outer!.height).toBeLessThan(inner!.y);
        }
        for (const table of await report.locator(".full-chart__positions").all()) {
          const size = await table.evaluate(element => ({ scroll: element.scrollWidth, client: element.clientWidth }));
          expect(size.scroll).toBeLessThanOrEqual(size.client + 1);
        }
        await expect(report.locator(".full-chart__positions tbody td:nth-child(2)").first()).toHaveCSS("white-space", "nowrap");
      }
      const geometry = await report.evaluate(element => ({ scroll: element.scrollWidth, client: element.clientWidth, document: document.documentElement.scrollWidth, viewport: innerWidth }));
      expect(geometry.scroll).toBeLessThanOrEqual(geometry.client + 1); expect(geometry.document).toBeLessThanOrEqual(geometry.viewport + 1);
      const cells = report.locator(".full-chart__grid td");
      await expect(cells).toHaveCount(100);
      await expect(report.locator(".full-chart__grid-unused")).toHaveCount(["transit", "synastry"].includes(kind) ? 0 : 55);
      const aspect = report.locator(".full-chart__grid button").first();
      await aspect.scrollIntoViewIfNeeded(); await aspect.click();
      await expect(aspect).toHaveAttribute("aria-pressed", "true");
      await expect(report.locator(".full-chart__selection")).toContainText("Orb");
      await expect(report.locator(".full-chart__positions tr[data-highlighted]")).toHaveCount(2);
      await openOptions(report, ".full-chart__grid-controls");
      await report.getByLabel("Points & angles", { exact: true }).check();
      expect(await report.locator(".full-chart__grid td").count()).toBeGreaterThan(100);
      await report.getByLabel("Show orbs", { exact: true }).uncheck();
      await expect(report.locator(".full-chart__grid button").first().locator("span")).toHaveCount(1);
      await openOptions(report, ".full-chart__downloads");
      await report.getByLabel("Download format", { exact: true }).selectOption("csv");
      await report.getByLabel("Include names and chart date").uncheck();
      await openOptions(report, ".full-chart__grid-controls");
      await report.getByLabel("Points & angles", { exact: true }).uncheck();
      await openOptions(report, ".full-chart__downloads");
      await expect(report.getByLabel("Download format", { exact: true })).toHaveValue("csv");
      await expect(report.getByLabel("Include names and chart date")).not.toBeChecked();
      await expect(report.getByLabel("Show orbs", { exact: true })).not.toBeChecked();
      await openOptions(report, ".full-chart__grid-controls");
      await report.getByLabel("Points & angles", { exact: true }).check();
      await openOptions(report, ".full-chart__downloads");
      const pending = page.waitForEvent("download"); await report.getByRole("button", { name: "Download CSV", exact: true }).click();
      const file = await pending; expect(file.suggestedFilename()).toBe(`tldr-astro-${kind}-full.csv`);
      const csv = await readFile((await file.path())!, "utf8"); expect(csv).toContain('"Brand","TLDR Astro"'); expect(csv).toContain('"Orb (degrees)"');
      await verifyGridPrecision(page, csv);
      expect(csv).not.toContain("Fixture Friend"); expect(csv).not.toContain("Test Reader");
      await page.screenshot({ path: info.outputPath(`${kind}-overview.png`) });
      await report.locator(".full-chart__grid-scroll").scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath(`${kind}-grid.png`) });
      await report.getByRole("button", { name: "Chart wheel", exact: true }).click();
      await page.screenshot({ path: info.outputPath(`${kind}-wheel.png`) });
      await report.getByRole("button", { name: kind === "sky" ? "Back" : "Close full-screen chart", exact: true }).click();
      await expect(report).toBeHidden();
    }
    expect(errors).toEqual([]);
  });
}

for (const kind of ["sky", "natal"]) test(`${kind} precise grid matches branded SVG, PNG and PDF downloads`, async ({ page }, info) => {
  test.setTimeout(90000);
  await prepareChartReport(page, "light", "Fixture Friend"); await openReport(page, kind);
  const report = page.locator(".full-chart");
  const gridOrbs = (await report.locator(".full-chart__grid button > span:last-child").allTextContents()).sort();
  for (const format of ["csv", "svg", "png", "pdf"]) {
    await openOptions(report, ".full-chart__downloads");
    await report.getByLabel("Download format", { exact: true }).selectOption(format);
    const pending = page.waitForEvent("download");
    await report.getByRole("button", { name: `Download ${format.toUpperCase()}`, exact: true }).click();
    const file = await pending; await file.saveAs(info.outputPath(`${kind}.${format}`));
    const bytes = await readFile((await file.path())!);
    if (format === "csv") await verifyGridPrecision(page, bytes.toString());
    else if (format === "svg") {
      const orbs = await page.evaluate(text => [...new DOMParser().parseFromString(text, "image/svg+xml").documentElement.children]
        .filter(element => element.localName === "text" && element.getAttribute("font-size") === "11").map(element => element.textContent ?? "").sort(), bytes.toString());
      expect(orbs).toEqual(gridOrbs);
    } else if (format === "png") expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    else { expect(bytes.subarray(0, 8).toString()).toBe("%PDF-1.4"); expect(bytes.toString()).toContain("/Creator (TLDR Astro)"); }
  }
});

for (const theme of ["light", "dark"]) test(`real downloads render as standalone SVG, PNG and branded PDF ${theme}`, async ({ page }, info) => {
  test.setTimeout(120000);
  await prepareChartReport(page, theme, "Fixture Friend"); await openReport(page, "synastry");
  const report = page.locator(".full-chart");
  const wheel = report.locator('.sky-wheel-synastry');
  await expect(wheel.locator('.synastry-outer-house-labels text')).toHaveCount(12);
  await expect(wheel.locator('.synastry-inner-house-labels text')).toHaveCount(12);
  const houses = await houseGeometry(wheel);
  expect(await houseGeometry(page.locator('.friend-detail-chart-rail .sky-wheel-synastry'))).toEqual(houses);
  const outerAngle = Math.atan2(300 - Number(houses[0][2]), Number(houses[0][1]) - 300);
  const innerAngle = Math.atan2(300 - Number(houses[12][2]), Number(houses[12][1]) - 300);
  expect(Math.abs(Math.sin((outerAngle - innerAngle) / 2)), 'The calculated fixture charts have different rising signs').toBeGreaterThan(0.1);
  const glyphFilters = await report.locator(".full-chart__wheel svg image").evaluateAll(nodes => [...new Set(nodes.map(node => getComputedStyle(node).filter))]);
  const glyphColors = await wheel.locator('feFlood').evaluateAll(nodes => [...new Set(nodes.map(node => getComputedStyle(node).floodColor))]);
  await openOptions(report, ".full-chart__downloads");
  await report.getByLabel("Include names and chart date").uncheck();
  await report.getByLabel("Download format", { exact: true }).selectOption("svg");
  await page.route("**/*.woff2", route => route.abort());
  await report.getByRole("button", { name: "Download SVG", exact: true }).click();
  await expect(report.locator(".full-chart__download-status")).toHaveText("The download could not be prepared. Please try again.");
  await expect(report.getByRole("button", { name: "Download SVG", exact: true })).toBeEnabled();
  await page.unroute("**/*.woff2");
  for (const format of ["svg", "png", "pdf"]) {
    await openOptions(report, ".full-chart__downloads");
    await report.getByLabel("Download format", { exact: true }).selectOption(format);
    const pending = page.waitForEvent("download"); await report.getByRole("button", { name: `Download ${format.toUpperCase()}`, exact: true }).click();
    const file = await pending; await file.saveAs(info.outputPath(`synastry.${format}`)); const bytes = await readFile((await file.path())!);
    expect(bytes.length).toBeGreaterThan(10000);
    if (format === "svg") {
      const svg = bytes.toString(); expect(svg).toContain("Created with TLDR Astro"); expect(svg).toContain("data:font");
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
      expect(svg).not.toContain("Fixture Friend"); expect(svg).not.toContain("Test Reader"); expect(svg).not.toMatch(/(?:href|src)="\//);
      const rendered = await page.evaluate(async text => { const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" })); const image = new Image(); image.src = url; await image.decode(); URL.revokeObjectURL(url); return [image.naturalWidth, image.naturalHeight]; }, svg);
      expect(rendered[0]).toBe(1200); expect(rendered[1]).toBeGreaterThan(1000);
    } else if (format === "png") expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    else { expect(bytes.subarray(0, 8).toString()).toBe("%PDF-1.4"); expect(bytes.toString()).toContain("/Creator (TLDR Astro)"); expect(bytes.toString()).toContain("%%EOF"); }
  }
});

test("saved unknown-time natal chart stays reliable after reload", async ({ page }) => {
  await prepareChartReport(page, "dark", "Fixture Friend", true);
  for (let visit = 0; visit < 2; visit++) {
    await page.goto("/#friends?tab=charts"); await page.getByRole("button", { name: "Open Fixture Friend", exact: true }).click();
    await page.getByRole("tab", { name: "Natal", exact: true }).click();
    await page.getByRole("button", { name: "Open full natal chart", exact: true }).click();
    const report = page.locator(".full-chart"); await expect(report).toBeVisible();
    await openOptions(report, ".full-chart__grid-controls");
    await report.getByLabel("Points & angles", { exact: true }).check();
    await expect(report.locator(".full-chart__notes")).toContainText("Birth time unknown");
    await expect(report.locator(".full-chart__positions")).not.toContainText("Ascendant");
    await expect(report.locator(".full-chart__positions tbody td:last-child")).toHaveText(Array(await report.locator(".full-chart__positions tbody tr").count()).fill("—"));
    await report.getByRole("button", { name: "Close full-screen chart", exact: true }).click(); await page.reload();
    await openReport(page, "synastry");
    const synastry = page.locator('.full-chart');
    await expect(synastry.locator('.synastry-outer-house-labels')).toHaveCount(0);
    await expect(synastry.locator('.synastry-inner-house-labels text')).toHaveCount(12);
    const houses = await houseGeometry(synastry.locator('.sky-wheel-synastry'));
    expect(await houseGeometry(page.locator('.friend-detail-chart-rail .sky-wheel-synastry'))).toEqual(houses);
    await openOptions(synastry, ".full-chart__downloads");
    await synastry.getByLabel('Download format', {exact: true}).selectOption('svg');
    const pending = page.waitForEvent('download');
    await synastry.getByRole('button', {name: 'Download SVG', exact: true}).click();
    const file = await pending;
    expect(await exportedHouses(page, await readFile((await file.path())!, 'utf8'))).toEqual(houses);
    await synastry.getByRole('button', {name: 'Close full-screen chart', exact: true}).click();
  }
});
