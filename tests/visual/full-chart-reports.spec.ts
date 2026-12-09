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
  expect((await heading.boundingBox())!.y).toBeLessThan((await legend.boundingBox())!.y);
  expect((await legend.boundingBox())!.y).toBeLessThan((await natalPositions.boundingBox())!.y);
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
  if (mobile) await expect(report.getByRole("status")).toBeInViewport();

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
