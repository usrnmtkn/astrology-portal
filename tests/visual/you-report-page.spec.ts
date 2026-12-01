import { getAstrodienstSky } from "../../apps/web/src/services/ephemeris";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { emptyLastKnownGoodSnapshot } from "../helpers/bundled-publications";
import { readerResponse } from "../helpers/reader-response";

const sourceRows = JSON.parse(readFileSync(new URL("../../apps/web/src/content/fallbackArchitectureV3/source-rows/transit-synastry-rows-v1.json", import.meta.url), "utf8"));
const macroHeadline: string = sourceRows.authoredCards.find((row: { contentKey: string }) => row.contentKey === "authored/sky-lunation-macro/new-moon/virgo").headline;
const macroBody: string = sourceRows.authoredCards.find((row: { contentKey: string }) => row.contentKey === "authored/sky-lunation-macro/new-moon/virgo").body;

const user = {
  id: "00000000-0000-4000-8000-000000000101",
  email: "you-report@example.test",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: { provider: "email" },
  user_metadata: { name: "Report Fixture" }
};
const location = { label: "New York, NY", latitude: 40.7128, longitude: -74.006, timeZone: "America/New_York" };
const profile = {
  id: user.id, name: "Report Fixture", email: user.email, provider: "email",
  currentLocation: location.label, currentLocationData: location,
  charts: [{ id: "fixture-chart", name: "Report Fixture", type: "Birth chart", birthDate: "1990-01-01", birthTime: "12:00 PM", birthCity: location.label, birthLocation: location }]
};
const storageKey = `sb-${new URL(process.env.VITE_SUPABASE_URL ?? "https://visual-smoke.supabase.test").hostname.split(".")[0]}-auth-token`;
const session = {
  access_token: "synthetic-token", refresh_token: "synthetic-refresh",
  expires_at: Date.parse("2026-09-14T16:00:00Z") / 1000, token_type: "bearer", user
};

async function prepare(page: Page, theme: string, signedIn = true, referenceAt = "2026-09-13T16:00:00Z") {
  await page.clock.setFixedTime(new Date(referenceAt));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(({ user, profile, location, storageKey, theme, signedIn }) => {
    localStorage.setItem("tldrastro:userProfile", JSON.stringify(profile));
    localStorage.setItem("tldrastro:selectedLocation", JSON.stringify(location));
    localStorage.setItem("tldrastro:theme", theme);
    if (signedIn) localStorage.setItem(storageKey, JSON.stringify({
      access_token: "synthetic-token", refresh_token: "synthetic-refresh",
      expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user
    }));
  }, { user, profile, location, storageKey, theme, signedIn });
  await page.route("https://tldrastro-api-27165565299.us-central1.run.app/**", route => route.fulfill({ status: 503, body: "Use local fixture calculations." }));
  await page.route("**/api/**", route => route.fulfill({ status: 503, json: { error: "No generation in this fixture." } }));
  // Reports use the bundled approved corpus; generation remains unavailable.
  // A failed public-content request is not an explicitly empty remote plane.
  await emptyLastKnownGoodSnapshot(page);
  await page.route("**/api/content-reader", route => route.fulfill({ json: readerResponse([]) }));
  await page.route("**/auth/v1/**", route => route.fulfill({ json: user }));
  await page.route("**/rest/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/user_profiles")) return route.fulfill({ json: { data: { version: 1, profile } } });
    if (path.endsWith("/social_profiles")) return route.fulfill({ json: { user_id: user.id, display_name: profile.name, handle: "report-fixture" } });
    if (path.endsWith("/user_generated_interpretations")) return route.fulfill({ json: [{
      id: "00000000-0000-4000-8000-000000000102", subject_type: "you_day_reading", subject_id: user.id,
      content_key: "you-day-reading/2026-09-13", status: "DRAFT", body: "A saved synthetic report.",
      headline: "Saved day report", target_date: "2026-09-13", source_snapshot: {},
      you_report_entitlement_id: "fixture-entitlement", created_at: "2026-09-13T12:00:00Z", updated_at: "2026-09-13T12:00:00Z"
    }] });
    return route.fulfill({ json: [] });
  });
}

test("day report waits for daily aspect calculations before enabling submission", async ({ page }) => {
  test.setTimeout(90_000);
  await prepare(page, "light");
  await page.route("**/rest/v1/user_generated_interpretations**", route => route.fulfill({ json: [] }));
  let requests = 0;
  await page.route("**/api/you-report-request", route => {
    requests += 1;
    return route.fulfill({ status: 202, json: { status: "queued" } });
  });
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    let released = false;
    const pending: Array<() => void> = [];
    (window as any).__releaseDailyPeakCalculation = () => {
      released = true;
      pending.splice(0).forEach(send => send());
    };
    window.Worker = class extends NativeWorker {
      postMessage(message: any, options?: any) {
        if (message.kind === "natal-daily-peaks" && !released) {
          pending.push(() => super.postMessage(message, options));
          return;
        }
        super.postMessage(message, options);
      }
    };
  });
  await page.goto("/#you");
  await expect(page.getByText("Calculating daily aspect peaks…", { exact: true })).toBeVisible({ timeout: 60_000 });
  const create = page.getByRole("button", { name: "Create day report", exact: true });
  await expect(create).toBeVisible();
  await expect(create).toBeDisabled();
  expect(requests).toBe(0);
  await page.evaluate(() => (window as any).__releaseDailyPeakCalculation());
  await expect(create).toBeEnabled({ timeout: 60_000 });
  await create.click();
  await expect(page.getByText("Your day report is being prepared.", { exact: false })).toBeVisible();
  expect(requests).toBe(1);
});

for (const viewport of [{ name: "desktop", width: 1440, height: 1000 }, { name: "mobile", width: 390, height: 844 }]) {
  for (const theme of ["light", "dark"]) {
    for (const signedIn of [true, false]) {
      test(`Account route stays separate from You with ${signedIn ? "active" : "cached"} account on ${viewport.name} ${theme}`, async ({ page }) => {
        test.setTimeout(60_000);
        await page.setViewportSize(viewport);
        await prepare(page, theme, signedIn);
        await page.goto("/?date=2026-09-12#you");
        await expect(page.getByRole("region", { name: "In-depth transit reports" })).toBeVisible();
        await page.getByRole("button", { name: "Open menu", exact: true }).click();
        await page.getByRole("menuitem", { name: "Account", exact: true }).click();
        const account = page.locator(".account-page");
        const assertAccount = async () => {
          await expect(account.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
          if (signedIn) {
            await expect(account.getByLabel("Birth date", { exact: true })).toHaveValue("1990-01-01");
            await expect(account.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
          } else {
            await expect(account.getByText(/You are signed out\./)).toBeVisible();
            await expect(account.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
            await expect(account.locator(".settings-profile-row, .account-chart-group, .account-data-group")).toHaveCount(0);
            await expect(account).not.toContainText(profile.name);
            await expect(account).not.toContainText(profile.email);
            expect(await page.evaluate(() => JSON.parse(localStorage.getItem("tldrastro:userProfile")!).id)).toBe(user.id);
          }
          await expect(page.getByRole("region", { name: "In-depth transit reports" })).toBeHidden();
          await expect(page).toHaveURL(/\?date=2026-09-12#account$/);
        };
        await assertAccount();
        // An auth recovery check must not replace the selected destination.
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await assertAccount();
        await page.reload();
        await assertAccount();
        await page.screenshot({ path: test.info().outputPath(`account-${signedIn ? "active" : "cached"}-${viewport.name}-${theme}.png`) });
        await page.goBack();
        await expect(page.getByRole("region", { name: "In-depth transit reports" })).toBeVisible();
        await page.goForward();
        await assertAccount();
      });
    }

    test(`cached You profile offers Google reconnect on ${viewport.name} ${theme}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await prepare(page, theme, false);
      await page.goto("/#you");
      const reports = page.getByRole("region", { name: "In-depth transit reports" });
      await expect(reports.getByText("Sign in to create or read your reports.")).toBeVisible();
      await expect(reports.getByRole("button", { name: "Create day report", exact: true })).toBeDisabled();
      await page.getByRole("button", { name: "Open menu", exact: true }).click();
      await expect(page.getByRole("menuitem", { name: "Sign out", exact: true })).toBeHidden();
      await expect(page.getByRole("menuitem", { name: "Login", exact: true })).toBeVisible();
      await page.getByRole("banner").getByRole("button", { name: "Close menu", exact: true }).click();
      await expect(page.getByRole("menu", { name: "Site menu" })).toBeHidden();
      await expect(page.getByRole("region", { name: "Daily horoscope summary" }).getByRole("heading")).toBeVisible();
      expect(await reports.getByRole("button").evaluateAll(buttons => buttons.every(button => button.scrollWidth <= button.clientWidth + 1))).toBe(true);
      await reports.scrollIntoViewIfNeeded();
      await page.screenshot({ path: test.info().outputPath(`you-reconnect-${viewport.name}-${theme}.png`) });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
      await reports.getByRole("button", { name: "Sign in", exact: true }).click();
      const login = page.getByRole("region", { name: "Log in", exact: true });
      await expect(login.getByRole("button", { name: "Continue with Google", exact: true })).toBeVisible();
      // Sign-in now opens over You; the current page and its desktop header remain behind the dialog.
      await expect(page.getByRole("dialog")).toContainText("Continue with Google");
      await expect(page).toHaveURL(/#you$/);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("tldrastro:userProfile")!).id)).toBe(user.id);
      await login.getByRole("button", { name: "Close", exact: true }).click();
      await expect(reports).toBeVisible();
    });

    test(`signed-in You report strip follows the overview on ${viewport.name} ${theme}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await prepare(page, theme);
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto("/#you");
      const reports = page.getByRole("region", { name: "In-depth transit reports" });
      const summary = page.getByRole("region", { name: "Daily horoscope summary" });
      await expect(reports).toBeVisible();
      await expect(summary).toBeVisible();
      await expect(reports.getByRole("button", { name: "Read day report", exact: true })).toBeEnabled();
      await expect(reports.getByText("Sign in to create or read your reports.")).toBeHidden();
      const reportBox = await reports.boundingBox();
      const summaryBox = await summary.boundingBox();
      const wheelBox = await page.locator('.you-chart-page > .chart-layout > .chart-layout__visual').boundingBox();
      expect(reportBox!.y).toBeGreaterThanOrEqual(Math.max(summaryBox!.y + summaryBox!.height, wheelBox!.y + wheelBox!.height));
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
      expect(errors).toEqual([]);
      await reports.scrollIntoViewIfNeeded();
      await page.screenshot({ path: test.info().outputPath(`you-reports-${viewport.name}-${theme}.png`) });
      await page.reload();
      await expect(reports.getByRole("button", { name: "Read day report", exact: true })).toBeEnabled();
      await expect(reports.getByText("Sign in to create or read your reports.")).toBeHidden();
    });

    // MC/IC admission legitimately changes September 13's ranked four. Keep
    // that case and independently retain a full-day event outside noon on the
    // preceding date. Direct Swiss expectations live in the daily adapter test.
    for (const fixture of [
      { date: "2026-09-13", ids: ["lilith-conjunction-midheaven", "lilith-conjunction-sun", "mercury-square-jupiter", "moon-opposition-ascendant"], outsideNoon: [] },
      { date: "2026-09-12", ids: ["mars-square-ascendant", "moon-sextile-mars", "lilith-opposition-chiron", "moon-square-sun"], outsideNoon: ["moon-square-sun"] }
    ]) {
    test(`daily report request includes complete transit detail sources ${fixture.date} on ${viewport.name} ${theme}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await prepare(page, theme, true, `${fixture.date}T16:00:00Z`);
      await page.route("**/rest/v1/user_generated_interpretations**", route => route.fulfill({ json: [] }));
      // Capture the real app request without creating a report or calling a model.
      await page.route("**/api/you-report-request", route => route.fulfill({ status: 503, json: { error: "Synthetic request captured; generation disabled." } }));
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto("/#you");
      const cards = page.locator('[aria-label="Areas of your life"] a.personal-transit-card');
      await expect(cards.first()).toBeVisible();
      const create = page.getByRole("button", { name: "Create day report", exact: true });
      await expect(create).toBeEnabled();
      const requestPromise = page.waitForRequest(request => new URL(request.url()).pathname === "/api/you-report-request");
      await create.click();
      const { brief } = (await requestPromise).postDataJSON();
      const readings = brief.approvedReaderText.transitReadings as { transitId: string; heading: string; body: string; sourceUnits: string[] }[];
      expect(readings.length).toBeGreaterThan(0);
      expect(readings.length).toBeLessThanOrEqual(4);
      expect(readings.map(reading => reading.transitId)).toEqual(fixture.ids);
      expect(brief.approvedReaderText.sourceGaps).toBeUndefined();
      const contactsOutsideNoon: string[] = [];
      for (const reading of readings) {
        const fact = brief.technicalEvidence.qualifyingTransits.find((transit: { id: string }) => transit.id === reading.transitId);
        expect(fact).toBeTruthy();
        expect(reading.sourceUnits.length).toBeGreaterThan(0);
        const aspect = ({ conjunction: "conjunct", opposition: "opposite" } as Record<string, string>)[fact.aspect] ?? fact.aspect;
        const title = `${fact.transitPlanet} in ${fact.transitSign} ${aspect} your natal ${fact.natalPoint}`;
        const matchingCard = cards.filter({ hasText: title }).first();
        // The handled report response may finish while the transit group hydrates.
        await expect(async () => {
          if (!await matchingCard.isVisible()) {
            const expand=page.getByRole('region',{name:'Short-term transits',exact:true}).getByRole('button',{name:/See all/});
            if(await expand.count() && await expand.getAttribute('aria-expanded')==='false')await expand.click();
          }
          await expect(matchingCard).toBeVisible({timeout: 500});
        }).toPass({timeout: 10000});
        await matchingCard.click();
        const article = page.locator(".you-transit-article-page");
        await expect(article).toBeVisible();
        // Full-day highlights can peak outside the noon orb. Keep the selected
        // day reference while verifying the actual contact used for timing,
        // then compare every source word outside date substitutions.
        expect(fact.calculation.status).toBe("calculated");
        const referenceAt = Date.parse(fact.calculation.referenceAt);
        expect(referenceAt).toBe(Date.parse(`${fixture.date}T16:00:00Z`));
        const contactAt = Date.parse(fact.calculation.contactReferenceAt);
        const currentStart = Date.parse(fact.calculation.currentStart);
        const currentEnd = Date.parse(fact.calculation.currentEnd);
        expect(currentStart).toBeLessThanOrEqual(contactAt);
        expect(currentEnd).toBeGreaterThanOrEqual(contactAt);
        if (fact.calculation.exactOnSelectedDay) {
          const localDate = new Intl.DateTimeFormat("en-CA", {
            year: "numeric", month: "2-digit", day: "2-digit", timeZone: fact.calculation.timeZone
          });
          expect(localDate.format(new Date(contactAt))).toBe(localDate.format(new Date(referenceAt)));
          expect(fact.calculation.exactPasses.some((pass: { exactAt: string }) =>
            Math.abs(Date.parse(pass.exactAt) - contactAt) < 2_000)).toBe(true);
        } else {
          expect(contactAt).toBe(referenceAt);
        }
        if (currentStart > referenceAt || currentEnd < referenceAt) {
          expect(fact.calculation.exactOnSelectedDay).toBe(true);
          contactsOutsideNoon.push(fact.id);
        }
        expect(fact.window).toBe(`Until ${new Intl.DateTimeFormat("en-US", {
          month: "long", day: "numeric", year: "numeric", timeZone: fact.calculation.timeZone
        }).format(new Date(fact.calculation.currentEnd))}`);
        const normalizeDates = (text: string) => text.replace(/\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:,\s+\d{4})?\b/gu, "[date]");
        const rendered = (await article.locator(".article-section p").allTextContents()).join("\n\n");
        expect(normalizeDates(rendered)).toContain(normalizeDates(reading.body));
        await article.getByRole("button", { name: /Back/ }).click();
      }
      expect(contactsOutsideNoon).toEqual(fixture.outsideNoon);
      if (fixture.outsideNoon.length) expect(contactsOutsideNoon.length).toBeGreaterThan(0);
      expect(errors).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
      await page.screenshot({ path: test.info().outputPath(`daily-source-handoff-${fixture.date}-${viewport.name}-${theme}.png`) });
    });
    }

    test(`You macro view expands its complete passage on ${viewport.name} ${theme}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await prepare(page, theme);
      await emptyLastKnownGoodSnapshot(page);
      await page.route("**/api/content-reader", route => route.fulfill({ json: readerResponse([]) }));
      await page.goto("/#you");
      const macro = page.locator(".weekly-horoscope__macro");
      const body = macro.locator(".weekly-horoscope__macro-body");
      const more = macro.getByRole("button", { name: "Read more", exact: true });
      await expect(more).toBeVisible();
      await expect(body.locator('p').first()).toHaveCSS('font-family', /Newsreader/);
      await expect(body.locator('p').first()).toHaveCSS('font-size', '19px');
      await expect(body.locator('p').first()).toHaveCSS('line-height', '28.5px');
      await expect(body.locator('p').nth(1)).toHaveCSS('font-size', '19px');
      const section = page.locator(".lunation-transit");
      const houses = page.getByRole("region", { name: "Planets moving through your houses", exact: true });
      await expect(section.getByRole("heading", { level: 2, name: macroHeadline, exact: true })).toBeVisible();
      await expect(section.locator(".lunation-transit__date")).toHaveText("Thursday, Sep 10");
      await expect(section.locator(".weekly-transit-row")).toHaveCount(1);
      await expect(section.locator(".updates-aspect-row__house")).not.toBeEmpty();
      const headerStyle = (element: Element) => { const s = getComputedStyle(element); return [s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight,s.letterSpacing,s.marginTop,s.marginBottom,s.textTransform,s.textAlign]; };
      expect(await section.locator("h2").evaluate(headerStyle)).toEqual(await houses.locator("h2").evaluate(headerStyle));
      expect(await section.evaluate((el, house) => Boolean(el.compareDocumentPosition(house as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await houses.elementHandle())).toBe(true);
      const macroBox = await macro.boundingBox(), personalBox = await section.locator(".weekly-transit-row").boundingBox();
      if (viewport.width > 800) { expect(Math.abs(macroBox!.y - personalBox!.y)).toBeLessThan(2); expect(macroBox!.width / personalBox!.width).toBeCloseTo(640 / 600, 2); }
      else expect(macroBox!.y + macroBox!.height).toBeLessThan(personalBox!.y);
      await expect(more).toHaveAttribute("aria-expanded", "false");
      await expect(more).toHaveAttribute("aria-controls", await body.getAttribute("id") as string);
      // Shared card previews clamp the complete source in place.
      expect((await body.locator("p").allTextContents()).join("\n\n")).toBe(macroBody);
      expect(await body.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
      await macro.scrollIntoViewIfNeeded();
      await section.screenshot({ path: test.info().outputPath(`you-macro-${viewport.name}-${theme}.png`) });
      await more.focus();
      await page.keyboard.press("Enter");
      const less = macro.getByRole("button", { name: "Read less", exact: true });
      await expect(less).toHaveAttribute("aria-expanded", "true");
      expect(await body.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(false);
      expect((await body.locator("p").allTextContents()).join("\n\n")).toBe(macroBody);
      await expect(body).toContainText("They need a life that does not require you to keep treating yourself as the problem.");
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
      await less.click();
      await expect(more).toHaveAttribute("aria-expanded", "false");
      expect((await body.locator("p").allTextContents()).join("\n\n")).toBe(macroBody);
      expect(await body.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
    });

    test(`You hides the lunation section in a week without a lunation on ${viewport.name} ${theme}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await prepare(page, theme, true, "2026-09-20T16:00:00Z");
      await page.goto("/?date=2026-09-20#you");
      await expect(page.getByRole("button", { name: "Create week report", exact: true })).toBeEnabled({ timeout: 45_000 });
      await expect(page.locator(".lunation-transit")).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Planets moving through your houses", exact: true })).toBeVisible();
    });

    test(`Friends lunation uses the shared layout above house transits on ${viewport.name} ${theme}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize(viewport);
      await prepare(page, theme);
      const natal = { ...await getAstrodienstSky(location, new Date("1990-01-01T17:00:00Z")), birthTimeKnown: true };
      await page.addInitScript(({ natal, location, userId }) => {
        const key = `tldrastro:manualCharts:${userId}`;
        localStorage.setItem(key, JSON.stringify([{ id: "lunar-friend", ownerUserId: userId, chartType: "person", displayName: "Lunar Fixture", firstName: "Lunar", relationshipType: "friend", birthDate: "1990-01-01", birthTime: "12:00 PM", birthTimeUnknown: false, birthPlace: location.label, birthLocation: location, natalChart: natal, createdAt: "2026-09-01T12:00:00Z", updatedAt: "2026-09-01T12:00:00Z" }]));
      }, { natal, location, userId: user.id });
      await page.route("**/rest/v1/manual_charts*", route => route.fulfill({ status: 503, json: { message: "Synthetic offline chart sync" } }));
      await page.goto("/#friends?tab=charts&chart=lunar-friend&view=transits");
      const section = page.locator(".lunation-transit");
      const houses = page.getByRole("region", { name: "House transits", exact: true });
      await expect(section.getByRole("heading", { name: macroHeadline, level: 2, exact: true })).toBeVisible({ timeout: 60_000 });
      await expect(section.locator('.weekly-horoscope__macro-body > p').first()).toHaveCSS('font-size', '19px');
      await expect(section.locator('.weekly-horoscope__macro-body > p').first()).toHaveCSS('line-height', '28.5px');
      await expect(section.locator(".lunation-transit__date")).toHaveText("Thursday, Sep 10");
      await expect(section.locator(".updates-aspect-row__house")).not.toBeEmpty();
      expect(await section.evaluate((el, house) => Boolean(el.compareDocumentPosition(house as Node) & Node.DOCUMENT_POSITION_FOLLOWING), await houses.elementHandle())).toBe(true);
      const macroBox = await section.locator(".weekly-horoscope__macro").boundingBox(), personalBox = await section.locator(".weekly-transit-row").boundingBox();
      if (viewport.width > 800) expect(Math.abs(macroBox!.y - personalBox!.y)).toBeLessThan(2);
      else expect(macroBox!.y + macroBox!.height).toBeLessThan(personalBox!.y);
      await section.getByRole("button", { name: "Read more", exact: true }).click();
      expect((await section.locator(".weekly-horoscope__macro-body p").allTextContents()).join("\n\n")).toBe(macroBody);
      await section.getByRole("button", { name: "Read less", exact: true }).click();
      await section.screenshot({ path: test.info().outputPath(`friends-lunation-${viewport.name}-${theme}.png`) });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
      const title = await section.locator(".weekly-transit-row .updates-aspect-row__title").innerText();
      await section.locator(".weekly-transit-row").click();
      const article = page.locator(".sky-detail-article");
      await expect(article.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
      const fullReading = await article.innerText();
      await page.reload();
      await expect(article.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible({ timeout: 60_000 });
      expect(await article.innerText()).toBe(fullReading);
    });

    test(`You loads the dated lunar article from the sky surface on ${viewport.name} ${theme}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(viewport);
      await prepare(page, theme);
      await emptyLastKnownGoodSnapshot(page);
      const key = "cms/lunation-article/2026-09-11/new-moon/virgo";
      const passage = "The dated lunar fixture begins here.\n\nIts complete ending comes from the same approved article.";
      const requestedKeys: string[] = [];
      await page.route("**/api/content-reader", async route => {
        const request = route.request().postDataJSON() ?? {};
        requestedKeys.push(...(request.keys ?? []));
        const rows = request.keys?.includes(key) ? [{
          id: "dated-you-lunar-fixture", content_key: key, status: "LIVE", lane: "serving",
          review_state: "reviewed", surface: "sky", mode: "article", headline: "Virgo New Moon fixture",
          body: passage, updated_at: "2026-09-11T12:00:00Z"
        }] : [];
        await route.fulfill({ json: readerResponse(rows) });
      });
      await page.goto("/#you");
      const macro = page.locator(".weekly-horoscope__macro");
      await expect(page.locator(".lunation-transit > .you-transit-group__header")).toContainText("Virgo New Moon fixture", { timeout: 45_000 });
      expect((await macro.locator(".weekly-horoscope__macro-body p").allTextContents()).join("\n\n")).toBe(passage);
      expect(requestedKeys).toContain(key);
      expect(requestedKeys).toContain("authored/sky-lunation-macro/new-moon/virgo");
    });
  }
}

test("You recovers a session written by another tab and notices its removal", async ({ page, context }) => {
  await prepare(page, "light", false);
  await page.goto("/#you");
  const reports = page.getByRole("region", { name: "In-depth transit reports" });
  await expect(reports.getByText("Sign in to create or read your reports.")).toBeVisible();
  // Studio writes shared storage directly, without a Supabase broadcast.
  const otherTab = await context.newPage();
  await otherTab.route("**/__session-update", route => route.fulfill({ contentType: "text/html", body: "<title>Session fixture</title>" }));
  await otherTab.goto("/__session-update");
  await otherTab.evaluate(({ storageKey, session }) => localStorage.setItem(storageKey, JSON.stringify(session)), { storageKey, session });
  await expect(reports.getByRole("button", { name: "Read day report", exact: true })).toBeEnabled();
  await expect(reports.getByText("Sign in to create or read your reports.")).toBeHidden();
  await otherTab.evaluate(storageKey => localStorage.removeItem(storageKey), storageKey);
  await expect(reports.getByText("Sign in to create or read your reports.")).toBeVisible();
  await expect(reports.getByRole("button", { name: "Create day report", exact: true })).toBeDisabled();
  await otherTab.close();
});

test("You rechecks the session when returning to the page", async ({ page }) => {
  await prepare(page, "light", false);
  await page.goto("/#you");
  const reports = page.getByRole("region", { name: "In-depth transit reports" });
  await expect(reports.getByText("Sign in to create or read your reports.")).toBeVisible();
  // Model a storage update whose cross-tab notification was missed while away.
  await page.evaluate(({ storageKey, session }) => {
    localStorage.setItem(storageKey, JSON.stringify(session));
    window.dispatchEvent(new Event("focus"));
  }, { storageKey, session });
  await expect(reports.getByRole("button", { name: "Read day report", exact: true })).toBeEnabled();
  await page.evaluate(storageKey => {
    localStorage.removeItem(storageKey);
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  }, storageKey);
  await expect(reports.getByText("Sign in to create or read your reports.")).toBeVisible();
});

for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
  test(`one sign-in opens You and Reports after navigation and reload ${width} ${theme}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 1000 });
    await prepare(page, theme, false);
    let signIns = 0;
    let reportReads = 0;
    let refreshes = 0;
    let activeToken = session.access_token;
    await page.route("**/auth/v1/token?grant_type=password", route => {
      signIns++;
      return route.fulfill({ json: { ...session, expires_in: 86400 } });
    });
    await page.route("**/auth/v1/token?grant_type=refresh_token", route => {
      refreshes++;
      activeToken = "synthetic-renewed-token";
      return route.fulfill({ json: { ...session, access_token: activeToken, expires_in: 86400 } });
    });
    await page.route("**/rest/v1/user_generated_interpretations**", async route => {
      expect(route.request().headers().authorization).toBe(`Bearer ${activeToken}`);
      reportReads++;
      await route.fallback();
    });
    await page.goto("/#you");
    const reports = page.getByRole("region", { name: "In-depth transit reports" });
    await expect(reports.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    // A cached chart must not impersonate a signed-in account in the menu.
    await expect(page.locator(".site-menu-profile")).not.toContainText(profile.name);
    await page.getByRole("dialog", { name: "Navigation" }).getByRole("button", { name: "Close menu", exact: true }).click();
    await reports.getByRole("button", { name: "Sign in", exact: true }).click();
    const login = page.getByRole("region", { name: "Log in", exact: true });
    await login.getByLabel("Email", { exact: true }).fill(user.email);
    await login.getByLabel("Password", { exact: true }).fill("synthetic-password");
    await login.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(reports.getByRole("button", { name: "Read day report", exact: true })).toBeEnabled();
    await expect(reports.getByText("Sign in to create or read your reports.")).toBeHidden();
    await page.reload();
    await expect(reports.getByRole("button", { name: "Read day report", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    await expect(page.locator(".site-menu-profile")).toContainText(profile.name);
    await expect(page.getByRole("menuitem", { name: "Login", exact: true })).toBeHidden();
    await page.getByRole("menuitem", { name: /^Reports/ }).click();
    await expect(page).toHaveURL(/\/reports\/$/);
    await expect(page.locator(".report-library-row")).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeHidden();
    // An expired access token must renew the existing session, not ask for login.
    await page.evaluate(storageKey => {
      const stored = JSON.parse(localStorage.getItem(storageKey)!);
      stored.expires_at = Math.floor(Date.now() / 1000) - 60;
      localStorage.setItem(storageKey, JSON.stringify(stored));
    }, storageKey);
    await page.reload();
    await expect(page.locator(".report-library-row")).toHaveCount(1);
    await page.goto("/#you");
    await expect(reports.getByRole("button", { name: "Read day report", exact: true })).toBeEnabled();
    expect(signIns).toBe(1);
    expect(refreshes).toBe(1);
    expect(reportReads).toBeGreaterThan(0);
    const dismiss = page.getByRole("button", { name: "Dismiss report notification", exact: true });
    if (await dismiss.isVisible()) await dismiss.click();
    await reports.scrollIntoViewIfNeeded();
    await reports.screenshot({ path: test.info().outputPath(`single-sign-in-${width}-${theme}.png`) });
  });
}
