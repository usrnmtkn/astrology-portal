import { expect, test, type Page } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { readerResponse } from '../helpers/reader-response';
import { healthyEphemerisProbe } from '../helpers/ephemeris-health';

const weekGuidance = (page: Page, dateKey: string) => page.locator(`#calendar-day-group-${dateKey} .calendar-day-group__blurb`);
const scorpioDayKey = "generated/calendar-moon-fallback/moonContinuation/2026-08-18";
const dayGuidance = (page: Page) => page.locator("[data-calendar-date] [data-guidance-key]").first();

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-09-08T04:06:00Z"));
  await page.route("**/rest/v1/**", route => route.fulfill({ json: [] }));
  await page.route('**/api/content-reader', route => route.fulfill({ json: readerResponse([]) }));
});

for (const cancellation of ['Execution context was destroyed, most likely because of a navigation', 'Cannot find context with specified id']) {
  test(`a cancelled health probe settles reader route cleanup: ${cancellation}`, async ({ page }) => {
    await healthyEphemerisProbe({
      route: page.route.bind(page),
      isClosed: page.isClosed.bind(page),
      evaluate: async () => { throw new Error(cancellation); }
    });
    const failed = page.waitForEvent('requestfailed', request => request.url() === 'https://health-fixture.example.test/api/health?scope=ephemeris');
    await page.evaluate(() => { void fetch('https://health-fixture.example.test/api/health?scope=ephemeris').catch(() => {}); });
    expect((await failed).failure()).not.toBeNull();
    await page.unrouteAll({ behavior: 'wait' });
  });
}

test("offline snapshot publication keeps complete Calendar guidance available during live API failure", async ({ page }) => {
  test.setTimeout(60_000);
  const snapshot = JSON.parse(readFileSync("apps/web/public/content-studio-last-known-good.json", "utf8"));
  // August 18 is a full Scorpio day eligible for an unused authored passage.
  // August 8 is actually the last full Gemini day, so timing copy takes priority.
  const key = "authored/calendar-weekly-moon/scorpio";
  const row = snapshot.rows.find((candidate: { content_key: string }) => candidate.content_key === key);
  let snapshotRequested = false;
  let releaseSnapshot!: () => void;
  let releaseLive!: () => void;
  const heldSnapshot = new Promise<void>(resolve => { releaseSnapshot = resolve; });
  const heldLive = new Promise<void>(resolve => { releaseLive = resolve; });
  await page.addInitScript(() => localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({
    label: "New York, New York", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York"
  })));
  await page.route("**/api/calendar?**", route => route.fulfill({ status: 503, json: {} }));
  await page.route('**/api/content-reader', route => route.fulfill({ status: 503, json: {} }));
  await page.route("**/rest/v1/content_publications*", route => route.fulfill({ status: 503, json: {} }));
  // Keep the independent live overlay request pending. The offline snapshot
  // must install its own rows before announcing their publication identities.
  await page.route("**/rest/v1/rpc/content_runtime_revision", async route => {
    await heldLive;
    await route.fulfill({ status: 503, json: {} }).catch(() => {});
  });
  await page.route("**/content-studio-last-known-good.json", async route => {
    snapshotRequested = true;
    await heldSnapshot;
    await route.fulfill({ json: snapshot }).catch(() => {});
  });
  try {
    await page.goto("/#calendar?view=weekly&date=2026-08-17");
    const weekly = weekGuidance(page, "2026-08-18");
    // Release the actual offline request before its network deadline. Waiting
    // for prose first would require the request we deliberately held to time out.
    await expect.poll(() => snapshotRequested).toBe(true);
    releaseSnapshot();
    await expect.poll(() => page.evaluate(key => {
      const records = JSON.parse(localStorage.getItem("tldrastro:content-publications:v1") ?? "[]");
      return records.some((record: { content_key: string }) => record.content_key === key);
    }, key), { timeout: 15_000 }).toBe(true);
    await expect(weekly).toHaveAttribute("data-guidance-key", key);
    await expect(weekly).toHaveText(row.body);
    await page.goto("/#calendar?view=day&date=2026-08-18");
    const day = dayGuidance(page);
    await expect(day).toHaveAttribute("data-guidance-key", scorpioDayKey, { timeout: 15_000 });
    expect(await day.getAttribute("data-guidance-key")).not.toContain("sky-placement-lived");
    await expect(day).toContainText("The Moon spends another day in Scorpio.");
    await expect(day).not.toContainText(row.body);
  } finally { releaseSnapshot(); releaseLive(); }
});

test("Calendar Day waits for full event facts before selecting leftover Moon writing", async ({ page }) => {
  const { getLunarCalendarWeek } = await import("../../apps/web/src/services/ephemeris");
  const location = { label: "New York, New York", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York" };
  const anchor = new Date("2026-08-04T12:00:00Z");
  const full = await getLunarCalendarWeek(location, anchor, { detail: "full" });
  const basic = await getLunarCalendarWeek(location, anchor, { detail: "basic" });
  let holdFull = false;
  let waiting = false;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.addInitScript(({ location, basic }) => {
    localStorage.setItem("tldrastro:selectedLocation", JSON.stringify(location));
    // A pre-fix Day cache must not bypass the full-facts loading requirement.
    localStorage.setItem("tldr-lunar-calendar|v10|week|2026-08-03|40.7128|-74.0060|America/New_York",
      JSON.stringify({ savedAt: Date.now(), calendar: basic }));
  }, { location, basic });
  await page.route("**/api/calendar?**", async route => {
    const detailed = new URL(route.request().url()).searchParams.get("detail") === "full";
    if (detailed && holdFull) { waiting = true; await held; }
    await route.fulfill({ json: { ok: true, calendar: detailed ? full : basic } });
  });
  await page.goto("/#calendar?view=weekly&date=2026-08-04");
  const weekly = weekGuidance(page, "2026-08-04");
  await expect(weekly).toBeVisible({ timeout: 15_000 });
  expect(await weekly.getAttribute("data-guidance-key")).not.toContain("sky-placement-lived");
  const leftoverKey = await weekly.getAttribute("data-guidance-key");
  await page.evaluate(basic => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("tldr-lunar-calendar|")) localStorage.removeItem(key);
    }
    // Current-version entries without a full-detail marker must also be ignored.
    localStorage.setItem("tldr-lunar-calendar|v18|week|2026-08-02|40.7128|-74.0060|America/New_York",
      JSON.stringify({ savedAt: Date.now(), calendar: basic }));
  }, basic);
  holdFull = true;
  try {
    await page.goto("/#calendar?view=day&date=2026-08-04");
    await expect.poll(() => waiting).toBe(true);
    await expect(page.getByRole("region", { name: "Selected week", exact: true })).toBeVisible();
    await expect(page.getByText("Loading this day’s reading…", { exact: true })).toBeVisible();
    await expect(dayGuidance(page)).toHaveCount(0);
    expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("tldr-lunar-calendar|")))).toEqual([]);
  } finally { release(); }
  const day = dayGuidance(page);
  await expect(day).toHaveAttribute("data-guidance-key", leftoverKey ?? "");
  expect(await day.getAttribute("data-guidance-key")).not.toContain("sky-placement-lived");
  await expect(day.locator("p").first()).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("tldr-lunar-calendar|"))
    .every(key => JSON.parse(localStorage.getItem(key)!).detail === "full"))).toBe(true);
});

test("Calendar full facts can arrive first without a late basic response replacing them", async ({ page }) => {
  const { getLunarCalendarWeek } = await import("../../apps/web/src/services/ephemeris");
  const location = { label: "New York, New York", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York" };
  const anchor = new Date("2026-08-18T12:00:00Z");
  const full = await getLunarCalendarWeek(location, anchor, { detail: "full" });
  const basic = await getLunarCalendarWeek(location, anchor, { detail: "basic" });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.addInitScript(location => localStorage.setItem("tldrastro:selectedLocation", JSON.stringify(location)), location);
  await page.route("**/api/calendar?**", async route => {
    const detailed = new URL(route.request().url()).searchParams.get("detail") === "full";
    if (!detailed) await held;
    await route.fulfill({ json: { ok: true, calendar: detailed ? full : basic } }).catch(() => {});
  });
  try {
    await page.goto("/#calendar?view=day&date=2026-08-18");
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(key =>
      key.startsWith("tldr-lunar-calendar|") && JSON.parse(localStorage.getItem(key)!).detail === "full"))).toBe(true);
    const basicResponse = page.waitForResponse(response => response.url().includes("/api/calendar?")
      && new URL(response.url()).searchParams.get("detail") === "basic");
    release();
    await basicResponse;
    await expect(dayGuidance(page)).toHaveAttribute("data-guidance-key", scorpioDayKey);
    const stored = await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("tldr-lunar-calendar|"))
      .map(key => JSON.parse(localStorage.getItem(key)!)));
    expect(stored).toHaveLength(1);
    expect(stored[0].calendar.events).toEqual(full.events);
    expect(stored[0].detail).toBe("full");
  } finally { release(); }
});

for (const leaveCalendar of [false, true]) test(`Calendar pending event ${leaveCalendar ? "does not open after leaving" : "opens after the Sky calculation loads"}`, async ({ page }) => {
  test.setTimeout(60_000);
  const { getLunarCalendarWeek } = await import("../../apps/web/src/services/ephemeris");
  const location = { label: "New York, New York", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York" };
  const calendar = await getLunarCalendarWeek(location, new Date("2026-09-10T12:00:00Z"), { detail: "full" });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.addInitScript(location => localStorage.setItem("tldrastro:selectedLocation", JSON.stringify(location)), location);
  await page.route("**/api/calendar?**", route => route.fulfill({ json: { ok: true, calendar } }));
  await page.route(/\/assets\/skyCalculation\.worker-.*\.js$/, async route => {
    await held;
    await route.continue().catch(() => {});
  });
  try {
    await page.goto("/#calendar?view=day&date=2026-09-10");
    await expect(page.getByRole("region", { name: "Selected week", exact: true })).toBeVisible();
    await expect(page.getByText("Loading this day’s reading…", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Venus enters Scorpio", exact: true })).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Event detail" })).toHaveCount(0);
    if (leaveCalendar) {
      await page.getByRole("button", { name: "Sky", exact: true }).first().click();
    }
  } finally { release(); }
  if (leaveCalendar) {
    await expect(page.getByLabel("Daily sky summary")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".sky-detail-article")).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Event detail" })).toHaveCount(0);
    return;
  }
  await page.getByRole("button", { name: "Venus enters Scorpio", exact: true }).click();
  const reading = page.locator('.sky-detail-article');
  await expect(page).toHaveURL(/#sky\/event\/ingress\/venus\/scorpio\/at\//);
  await expect(reading.locator('#sky-detail-title')).toHaveText('Venus in Scorpio', { timeout: 30_000 });
  await expect(reading.locator('.article-body-inner p').first()).not.toBeEmpty();
  await expect(page.getByRole("dialog", { name: "Event detail" })).toHaveCount(0);
});

for (const view of ["weekly", "week"]) test(`Calendar ${view} waits for authored Moon content before choosing copy`, async ({ page }) => {
  test.setTimeout(60_000);
  const key = "authored/calendar-weekly-moon/scorpio";
  const source = JSON.parse(readFileSync("apps/web/src/content/fallbackArchitectureV3/bundled-calendar-rows-v3.json", "utf8"))
    .authoredCards.find((row: { contentKey: string }) => row.contentKey === key);
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/assets\/fallbackArchitectureV3CalendarBundle-.*\.js$/, async route => {
    await held;
    await route.continue().catch(() => {});
  });
  await page.route("**/api/calendar?**", route => route.fulfill({ status: 503, json: {} }));
  await page.addInitScript(() => localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({
    label: "New York, New York", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York"
  })));
  try {
    await page.goto(`/#calendar?view=${view}&date=2026-08-18`, { waitUntil: "domcontentloaded" });
    // Calculation has completed independently of the deliberately held prose bundle.
    await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith("tldr-lunar-calendar|"))), { timeout: 25_000 }).toBe(true);
    await expect(page.locator(".lunar-calendar-body")).toBeVisible();
    await expect(page.getByRole("region", { name: "Selected week", exact: true })).toBeVisible();
    await expect(view === "weekly" ? weekGuidance(page, "2026-08-18") : dayGuidance(page)).toHaveCount(0);
  } finally { release(); }
  const guidance = view === "weekly"
    ? weekGuidance(page, "2026-08-18")
    : dayGuidance(page);
  await expect(guidance).toHaveAttribute("data-guidance-key", view === "weekly" ? key : scorpioDayKey, { timeout: 25_000 });
  expect(await guidance.getAttribute("data-guidance-key")).not.toContain("sky-placement-lived");
  if (view === "weekly") await expect(guidance).toHaveText(source.body);
  else {
    await expect(guidance).toContainText("The Moon spends another day in Scorpio.");
    await expect(guidance).not.toContainText(source.body);
  }
  await expect(page.locator(".lunar-calendar-loading")).toHaveCount(0);
});

test("Calendar cold mobile and desktop deliver controls and complete reading within budgets", async ({ browser }) => {
  test.setTimeout(120_000);
  for (const width of [390, 1440]) {
    const samples: Array<{ controls: number; reading: number }> = [];
    for (let sample = 0; sample < 3; sample++) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const page = await context.newPage();
        const calculationDownloads: string[] = [];
        const studioEditorDownloads: string[] = [];
        const selectedSkyRequests: string[] = [];
        context.on("request", request => {
          const url = new URL(request.url());
          const path = url.pathname;
          if (path === "/api/sky" || path === "/api/sky-reader") selectedSkyRequests.push(path + ":" + url.searchParams.get("detail"));
          if (/^\/wasm\/(?:[a-f0-9]{16}\/)?swisseph\.(?:wasm|data)$/.test(path)) calculationDownloads.push(path);
          if (/\/assets\/studio-editor-tools-[^/]+\.js$/u.test(path)) studioEditorDownloads.push(path);
        });
        // Freeze calendar dates only. Playwright's clock also replaces the
        // Performance API, which would suppress the real User Timing measures.
        await page.addInitScript(() => {
          const NativeDate = Date;
          const now = NativeDate.parse("2026-09-20T16:00:00Z");
          window.Date = new Proxy(NativeDate, {
            construct(target, args) { return Reflect.construct(target, args.length ? args : [now]); },
            apply() { return new NativeDate(now).toString(); },
            get(target, property) { return property === "now" ? () => now : Reflect.get(target, property); }
          });
        });
        await page.route("**/rest/v1/**", route => route.fulfill({ json: [] }));
        // Each sample owns a new context, so it does not inherit beforeEach's
        // healthy empty reader. Keep the same source plane as the old REST fixture.
        await page.route('**/api/content-reader', route => route.fulfill({ json: readerResponse([]) }));
        await page.route("**/api/calendar?**", route => route.fulfill({ status: 503, json: {} }));
        await page.route("https://tldrastro-api-27165565299.us-central1.run.app/**", route => route.fulfill({ status: 503, json: {} }));
        await page.addInitScript(() => localStorage.setItem("tldrastro:selectedLocation", JSON.stringify({
          label: "New York, New York", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York"
        })));
        const cdp = await context.newCDPSession(page);
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1_000_000, uploadThroughput: 100_000 });
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: width === 390 ? 2 : 1 });
        const compressedAsset = page.waitForResponse(response => /\/assets\/.*\.js$/.test(response.url()));
        await page.goto("/#calendar?view=day&date=2026-09-20", { waitUntil: "domcontentloaded" });
        expect((await compressedAsset).headers()["content-encoding"]).toMatch(/gzip|br/);
        await expect(page.getByRole("region", { name: "Selected week", exact: true })).toBeVisible({ timeout: 8_000 });
        await expect(dayGuidance(page).locator("p").first()).toBeVisible({ timeout: 8_000 });
        await page.waitForFunction(() => performance.getEntriesByName("tldr:calendar.reading:ready").length > 0);
        // Read the app's next-frame marks relative to document navigation; test
        // assertion polling must not be counted as user-visible loading time.
        const completedAt = await page.evaluate(() => {
          const end = (name: string) => {
            const entry = performance.getEntriesByName(`tldr:calendar.${name}:ready`)[0];
            if (!entry) throw new Error(`Missing ${name} completion mark`);
            return Math.round(entry.startTime + entry.duration);
          };
          return { controls: end("controls"), reading: end("reading") };
        });
        samples.push(completedAt);
        await test.info().attach(`calendar-cold-${width}-${sample}.json`, {
          body: JSON.stringify(await page.evaluate(() => performance.getEntriesByType('resource').map(entry => {
            const resource = entry as PerformanceResourceTiming;
            return { path: new URL(resource.name).pathname, start: Math.round(resource.startTime), end: Math.round(resource.responseEnd), bytes: resource.transferSize };
          }))),
          contentType: 'application/json'
        });
        expect(selectedSkyRequests).toEqual(["/api/sky:placements"]);
        expect(studioEditorDownloads).toEqual([]);
        expect(calculationDownloads.sort()).toEqual([
          expect.stringMatching(/^\/wasm\/[a-f0-9]{16}\/swisseph\.data$/),
          expect.stringMatching(/^\/wasm\/[a-f0-9]{16}\/swisseph\.wasm$/)
        ]);
      } finally { await context.close(); }
    }
    console.log(JSON.stringify({ scenario: "cold Calendar with uncached local calculation", width, latencyMs: 150, bytesPerSecond: 1_000_000, samples }));
    expect(Math.max(...samples.map(sample => sample.controls))).toBeLessThanOrEqual(6_000);
    expect(Math.max(...samples.map(sample => sample.reading))).toBeLessThanOrEqual(7_500);
  }
});

test("Calendar failed reading asset stays local and explicit retry reloads the reading", async ({ page }) => {
  test.setTimeout(60_000);
  let fail = true;
  let navigations = 0;
  page.on("request", request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++; });
  await page.route(/\/assets\/fallbackArchitectureV3CalendarBundle-.*\.js$/, route => fail ? route.abort("failed") : route.continue());
  await page.goto("/#calendar?view=day&date=2026-08-18");
  await expect(page.getByRole("region", { name: "Selected week", exact: true })).toBeVisible();
  await expect(page.locator(".calendar-sky-card").getByRole("alert")).toContainText("reading could not load");
  expect(navigations).toBe(1);
  fail = false;
  await page.locator(".calendar-sky-card").getByRole("button", { name: "Try again", exact: true }).click();
  await expect(dayGuidance(page)).toBeVisible();
  expect(navigations).toBe(2);
});

for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
  test(`document shell paints before JavaScript at ${width} ${theme}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(value => localStorage.setItem("tldrastro:theme", value), theme);
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/assets\/.*\.js$/, async route => { await held; await route.continue().catch(() => {}); });
    await page.goto("/#sky", { waitUntil: "commit" });
    const loading = page.locator("#app-startup");
    try {
    await expect(loading).toBeVisible();
    await expect(loading).toHaveAttribute("aria-busy", "true");
    await expect(page.getByText("Loading TLDR Astro…", { exact: true })).toBeVisible();
    // Document commit exposes the DOM before the render-blocking stylesheet
    // arrives over a real network. Assert its computed style with a web-first
    // expectation before measuring typography and reduced-motion behavior.
    await expect(loading).toHaveCSS("font-family", /system-ui/);
    // A collapsing startup-card margin used to move the whole document down
    // until the app stylesheet arrived, producing a visible reload jump.
    expect(await page.locator("body").evaluate(el => el.getBoundingClientRect().top)).toBe(0);
    expect(await page.locator("#root").evaluate(el => el.getBoundingClientRect().top)).toBe(0);
    await expect(loading).toHaveAttribute("role", "status");
    await expect(loading).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(loading).toHaveCSS("border-width", "0px");
    const orbit = loading.locator(".startup-orbit");
    await expect(orbit).toBeVisible();
    await expect(orbit).toHaveAttribute("viewBox", "0 0 48 48");
    await expect(orbit).toHaveCSS("animation-name", "none");
    await expect(loading.locator(".startup-artwork__poster")).toBeHidden();
    await expect(loading.locator('.startup-artwork__animation')).toBeHidden();
    expect(await loading.evaluate(el => el.getBoundingClientRect().height)).toBe(900);
    const typography = await loading.evaluate(el => { const s = getComputedStyle(el); return { font: s.fontFamily, size: s.fontSize, weight: s.fontWeight, line: s.lineHeight, tracking: s.letterSpacing }; });
    expect(typography.font).toContain("system-ui");
    expect(typography.weight).toBe("400");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const cdp = await page.context().newCDPSession(page);
    const shot = await cdp.send("Page.captureScreenshot");
    await writeFile(`test-results/loading-${width}-${theme}.png`, Buffer.from(shot.data, "base64"));
    await test.info().attach(`loading-${width}-${theme}`, { body: Buffer.from(shot.data, "base64"), contentType: "image/png" });
    await cdp.detach();
    } finally { release(); }
    await expect(page.getByLabel("Daily sky summary")).toBeVisible({ timeout: 20000 });
    await expect(loading).toHaveCount(0);
  });
}

test("an unavailable entry bundle attempts one guarded recovery before manual reload", async ({ page }) => {
  let navigations = 0;
  page.on("request", request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++; });
  await page.route(/\/assets\/reader-.*\.js$/, route => route.abort("failed"));
  await page.goto("/#sky", { waitUntil: "domcontentloaded" });
  const error = page.getByRole("alert");
  await expect(error).toContainText("The page could not load");
  await expect(error).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(error).not.toHaveCSS("border-width", "0px");
  await expect(page.getByRole("button", { name: "Reload page" })).toBeVisible();
  await page.waitForTimeout(500);
  expect(navigations).toBe(2);
});

test("a preload failure during document navigation cannot reload the departing reader", async ({ page }) => {
  const documents: string[] = [];
  let failureDelivered = false;
  let releaseDocument!: () => void;
  const heldDocument = new Promise<void>(resolve => { releaseDocument = resolve; });
  await page.exposeFunction("recordNavigationPreloadFailure", () => {
    failureDelivered = true;
    releaseDocument();
  });
  page.on("request", request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url());
  });
  await page.goto("/#friends");
  const friends = page.getByRole("heading", { name: "Sign in to see your friends", exact: true });
  await expect(friends).toBeVisible();
  await page.route(/\/\?date=2026-09-09$/u, async route => {
    await heldDocument;
    await route.continue().catch(() => {});
  });
  await page.evaluate(() => window.addEventListener("beforeunload", () => {
    // Run after beforeunload dispatch, while the requested document is held.
    window.setTimeout(() => {
      void (window as any).recordNavigationPreloadFailure();
      window.dispatchEvent(Object.assign(new Event("vite:preloadError", { cancelable: true }), {
        payload: new TypeError("Importing a module script failed.")
      }));
    }, 0);
  }, { once: true }));
  try {
    await page.goto("/?date=2026-09-09#friends");
  } finally { releaseDocument(); }
  await expect(page).toHaveURL(/\/\?date=2026-09-09#friends$/u);
  await expect(friends).toBeVisible();
  expect(failureDelivered).toBe(true);
  expect(documents.map(url => new URL(url).search)).toEqual(["", "?date=2026-09-09"]);
});

test("cancelling an unsaved navigation preserves active reader asset recovery", async ({ page }) => {
  let documents = 0;
  page.on("request", request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents++;
  });
  await page.goto("/#friends");
  const friends = page.getByRole("heading", { name: "Sign in to see your friends", exact: true });
  await expect(friends).toBeVisible();
  await friends.click();
  await page.evaluate(() => window.addEventListener("beforeunload", event => {
    event.preventDefault();
    event.returnValue = "";
  }, { once: true }));
  const dialogPromise = page.waitForEvent("dialog");
  const cancelled = page.evaluate(() => { window.location.href = "/?date=2026-09-09#friends"; });
  const dialog = await dialogPromise;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await cancelled;
  // Finish the same task turn that observes the completed prompt dispatch.
  await page.evaluate(() => new Promise<void>(resolve => window.setTimeout(resolve, 0)));
  await expect(page).toHaveURL(/\/#friends$/u);
  const beforeRecovery = documents;
  await Promise.all([
    page.waitForEvent("framenavigated", frame => frame === page.mainFrame()),
    page.evaluate(() => window.dispatchEvent(Object.assign(new Event("vite:preloadError", { cancelable: true }), {
      payload: new TypeError("Importing a module script failed.")
    })))
  ]);
  await expect(friends).toBeVisible();
  await expect(page).toHaveURL(/\/#friends$/u);
  expect(documents).toBe(beforeRecovery + 1);
});

test("blocked web fonts do not block startup or reader content", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("https://fonts.googleapis.com/**", async route => { await held; await route.abort().catch(() => {}); });
  await page.goto("/#sky", { waitUntil: "domcontentloaded" });
  try {
    await expect(page.getByRole("navigation", { name: "Primary navigation" })).toBeVisible();
    await expect(page.getByLabel("Daily sky summary")).toBeVisible({ timeout: 25_000 });
  }
  finally { release(); }
});

test("lazy Calendar navigation keeps the nav and a visible loading state", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/assets\/CalendarRoute-.*\.js$/, async route => { await held; await route.continue().catch(() => {}); });
  await page.goto("/#sky");
  await expect(page.getByLabel("Daily sky summary")).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: "Calendar", exact: true }).first().click();
  try {
    await expect(page.getByText("Loading calendar…", { exact: true })).toBeVisible();
    const loading = page.getByRole("status").filter({ hasText: "Loading calendar…" });
    await expect(loading).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(loading).toHaveCSS("border-width", "0px");
    await expect(page.locator(".topbar")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sky", exact: true }).first()).toBeVisible();
  } finally { release(); }
  await expect(page.getByRole("region", { name: "Lunar calendar", exact: true })).toBeVisible({ timeout: 20000 });
});

test("a failed lazy route keeps navigation usable", async ({ page }) => {
  await page.route(/\/assets\/CalendarRoute-.*\.js$/, route => route.abort("failed"));
  // The reader retries a missing chunk once. Start on its route so intent
  // preloading cannot reload the previous Sky page before selection.
  await page.goto("/#calendar", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Reply hazy, try again.", exact: true })).toBeVisible();
  await expect(page.locator(".topbar")).toBeVisible();
  await page.getByRole("button", { name: "Sky", exact: true }).first().click();
  await expect(page.getByLabel("Daily sky summary")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("failed astronomy shows Try again and recovers on the same route", async ({ page }) => {
  const workerAssets = /\/assets\/skyCalculation\.worker-.*\.js$/;
  await page.route(workerAssets, async route => {
    const retryClicked = await page.evaluate(() => document.documentElement.dataset.testSkyRetryClicked === "true");
    await (retryClicked ? route.continue() : route.abort("failed"));
  });
  await page.goto("/#sky");
  await expect(page.getByRole("heading", {name:"Reply hazy, try again.", exact:true})).toBeVisible();
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  // Keep the worker unavailable until the real click. Unrouting beforehand
  // lets a concurrent calculation recover and remove Retry before it is clicked.
  await retry.evaluate(button => button.addEventListener("click", () => {
    document.documentElement.dataset.testSkyRetryClicked = "true";
  }, { capture: true, once: true }));
  await retry.click();
  await expect(page.getByLabel("Daily sky summary")).toBeVisible({ timeout: 15000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page).toHaveURL(/\/#sky$/);
});

test("a signed-out Friends link explains what is needed instead of staying blank", async ({ page }) => {
  await page.goto("/#friends");
  await expect(page.getByRole("heading", { name: "Sign in to see your friends", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Email", exact: true })).toBeVisible();
  await expect(page.locator('input[type="password"]')).toBeVisible();
});

for (const { title, navigate } of [
  { title: "reopening the account dialog while the portal loads keeps the new sign-in request", navigate: false },
  { title: "leaving Sky while the portal loads discards a pending sign-in request", navigate: true }
]) test(title, async ({ page }) => {
  let releaseApp!: () => void;
  let releaseReading!: () => void;
  const app = new Promise<void>(resolve => { releaseApp = resolve; });
  const reading = new Promise<void>(resolve => { releaseReading = resolve; });
  let requestedApp = false;
  await page.route(/\/assets\/App-.*\.js$/u, async route => {
    requestedApp = true;
    await app;
    await route.continue().catch(() => {});
  });
  await page.route("**/api/sky-reader?**", async route => {
    await reading;
    await route.fulfill({ status: 503, json: {} }).catch(() => {});
  });

  try {
    await page.goto("/#sky", { waitUntil: "domcontentloaded" });
    const profile = page.getByRole("button", { name: "Your profile", exact: true });
    const dialog = page.getByRole("dialog", { name: "Account", exact: true });
    await expect(profile).toBeVisible();
    expect(requestedApp).toBe(false);

    await profile.click();
    await expect(dialog.getByText("Loading sign-in…", { exact: true })).toBeVisible();
    await expect.poll(() => requestedApp).toBe(true);

    if (navigate) {
      await page.evaluate(() => { window.location.hash = "#calendar"; });
      releaseApp();
      releaseReading();
      await expect(page.getByRole("region", { name: "Lunar calendar", exact: true })).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Email", exact: true })).toHaveCount(0);
    } else {
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await profile.click();
      await expect(dialog.getByText("Loading sign-in…", { exact: true })).toBeVisible();
      releaseApp();
      await expect(page.getByRole("textbox", { name: "Email", exact: true })).toBeVisible();
    }
  } finally {
    releaseReading();
    releaseApp();
  }
});

test("reports and Studio have document feedback before their bundles arrive", async ({ page }) => {
  for (const routePath of ["/reports", "/admin/content"]) {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const matcher = /\/assets\/.*\.js$/;
    await page.route(matcher, async route => { await held; await route.continue().catch(() => {}); });
    await page.goto(routePath, { waitUntil: "commit" });
    try {
      const loading = page.locator("#app-startup");
      await expect(loading).toBeVisible();
      await expect(loading).toHaveCSS("font-family", /system-ui/);
      await expect(loading).toHaveAttribute("role", "status");
      await expect(loading).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(loading).toHaveCSS("border-width", "0px");
    }
    finally { release(); }
    await expect(page.locator("#app-startup")).toHaveCount(0);
    await page.unroute(matcher);
  }
});
