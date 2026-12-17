#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { skyEntryPreloadPlugin } from "./sky-entry-preload-plugin.mjs";
import { appStartupHtmlPlugin } from "./app-startup-html-plugin.mjs";

// Exercise route scoping and graph traversal, including cycles and deferred
// article imports, without depending on unstable content hashes.
const preloadPlugin = skyEntryPreloadPlugin();
const chunk = (fileName, imports, extra = {}) => ({ type: "chunk", fileName, imports, ...extra });
const bundle = {
  "assets/calendar.js": chunk("assets/calendar.js", [], { facadeModuleId: "/repo/apps/web/src/routes/CalendarRoute.tsx" }),
  "assets/lunar.js": chunk("assets/lunar.js", [], { facadeModuleId: "/repo/apps/web/src/features/calendar/LunarCalendar.tsx" }),
  "assets/styles-test.css": {type:"asset",fileName:"assets/styles-test.css"},
  "assets/bootstrap.js": chunk("assets/bootstrap.js", ["assets/sky-api.js", "assets/publications.js"], { facadeModuleId: "/repo/apps/web/src/initialSkyBootstrap.ts" }),
  "assets/sky-api.js": chunk("assets/sky-api.js", ["assets/bootstrap.js"], { modules: { "/repo/apps/web/src/services/skyApi.ts": {} } }),
  "assets/publications.js": chunk("assets/publications.js", [], { modules: { "/repo/apps/web/src/services/contentPublications.ts": {} } }),
  "assets/app.js": chunk("assets/app.js", ["assets/react.js"], {
    facadeModuleId: "/repo/apps/web/src/App.tsx", dynamicImports: ["assets/article.js"]
  }),
  "assets/prepared.js": chunk("assets/prepared.js", ["assets/react.js"], { facadeModuleId: "/repo/apps/web/src/PreparedSkyEntry.tsx" }),
  "assets/react.js": chunk("assets/react.js", []),
  "assets/writing.js": chunk("assets/writing.js", ["assets/react.js", "assets/markdown.js"], {
    modules: { "/repo/src/shared/components/FormattedWritingContent.tsx": {} }
  }),
  "assets/markdown.js": chunk("assets/markdown.js", []),
  "assets/article.js": chunk("assets/article.js", []),
  "assets/placements.js": chunk("assets/placements.js", ["assets/react.js"], {
    modules: { "/repo/apps/web/src/content/fallbackArchitectureV3/bundled-sky-placement-rows-v3.json": {} },
    dynamicImports: ["assets/article.js"]
  })
};
const [hint] = preloadPlugin.transformIndexHtml.handler("", { bundle });
for (const [pathname, hash, expected, mode = null] of [
  ["/", "", 7], ["/", "#sky", 7], ["/", "#/sky/", 7], ["/", "#sky", 7, "member"], ["/", "#sky/placement/sun/virgo", 8], ["/", "#sky/placement/north-node", 8], ["/", "#sky/retrograde/venus", 8], ["/", "#sky/archive/sun/virgo/2026", 0], ["/", "#sky/placement/sun/virgo/extra", 0],
  ["/admin/content", "#sky", 0], ["/", "#you", 0]
]) {
  const links = [];
  const listeners = [];
  let scans = 0;
  const localStorage = { getItem: key => key === "tldrastro:portalMode" ? mode : null, length: 0 };
  runInNewContext(hint.children, {
    URL, localStorage, sessionStorage: { length: 0 }, location: { pathname, hash, href: `https://example.test${pathname}${hash}` }, window: {
    localStorage,
    addEventListener(name, listener, options) { assert.equal(name, "tldr:sky-bootstrap-started"); assert.equal(options.once, true); listeners.push(listener); }
  }, document: {
    querySelectorAll: () => { scans++; return links.filter(link => link.rel === "modulepreload"); }, createElement: () => ({ getAttribute(name) { return this[name]; } }),
    head: { appendChild: link => links.push(link) }
  } });
  assert.equal(links.length, expected ? 3 : 0, `${pathname}${hash}: only the independent request graph starts first`);
  assert(links.every(link => link.fetchPriority === "high"));
  // Another script may have discovered a dependency between the two waves.
  if (expected) links.push({ rel: "modulepreload", href: "/assets/react.js", getAttribute(name) { return this[name]; } });
  for (const listener of listeners) listener();
  assert.equal(scans, expected ? 2 : 0, "Scan existing module hints only once per preload wave.");
  const preloads = links.filter(link => link.rel === "modulepreload");
  assert.equal(new Set(preloads.map(link => link.href)).size, preloads.length, "No duplicate module hints.");
  assert.equal(preloads.length, expected, `${pathname}${hash}: preload scope`);
  if (expected && (!hash || /^#\/?sky\/?$/u.test(hash))) {
    assert.equal(preloads.some(link => link.href.endsWith("/prepared.js")), mode === null);
    assert.equal(preloads.some(link => link.href.endsWith("/app.js")), mode === "member");
  }
  assert(links.filter(link=>link.rel==='modulepreload').every(link => !link.href.includes("article")));
  const styles=links.filter(link=>link.rel==='preload');
  assert.equal(styles.length,expected?1:0);
  if(expected)assert.deepEqual([styles[0].as,styles[0].href,styles[0].fetchPriority],['style','/assets/styles-test.css','high']);
}
for (const saved of ['profile', 'friends', 'calendar', 'horoscopes', 'account', 'settings']) {
  const links = [];
  runInNewContext(hint.children, { location: { pathname: '/', hash: '' }, window: { localStorage: { getItem: () => saved } }, document: { head: { appendChild: link => links.push(link) } } });
  assert.equal(links.length, 0, 'Bare entry preserves a saved non-Sky destination.');
}
assert.throws(() => preloadPlugin.transformIndexHtml.handler("", { bundle: {} }), /locate/);
const { "assets/placements.js": _placements, ...withoutPlacements } = bundle;
assert.throws(() => preloadPlugin.transformIndexHtml.handler("", { bundle: withoutPlacements }), /placement rows/);
const { "assets/writing.js": _writing, ...withoutWriting } = bundle;
assert.throws(() => preloadPlugin.transformIndexHtml.handler("", { bundle: withoutWriting }), /writing renderer/);

const pinnedPlugin = skyEntryPreloadPlugin({ VERCEL_SKEW_PROTECTION_ENABLED: "1", VERCEL_DEPLOYMENT_ID: "dpl_sky_fixture" });
const [pinnedHint, , pinnedBootstrap] = pinnedPlugin.transformIndexHtml.handler("", { bundle });
for (const [path, direct] of [
  ["/#calendar", true], ["/#/calendar?view=day", true], ["/?date=2026-10-02#calendar", true],
  ["/#calendars", false], ["/admin/content#calendar", false], ["/?code=test#calendar", false], ["/?auth=login#calendar", false]
]) {
  const links = [];
  runInNewContext(pinnedHint.children, { URL, location: new URL(path, "https://example.test"), document: {
    querySelectorAll: () => [], createElement: () => ({}), head: { appendChild: link => links.push(link) }
  } });
  assert.deepEqual(links.map(link => link.href), direct
    ? ["app", "calendar", "lunar"].map(name => `/assets/${name}.js?dpl=dpl_sky_fixture`) : [], path);
  assert(links.every(link => link.rel === "modulepreload"), "Calendar leaves stylesheet insertion to Vite.");
}
const pinnedLinks = [], pinnedListeners = [];
runInNewContext(pinnedHint.children, { URL, location: { pathname: "/", hash: "#sky", href: "https://example.test/#sky" }, window: {
  addEventListener(_name, listener) { pinnedListeners.push(listener); }
}, document: { querySelectorAll: () => pinnedLinks, createElement: () => ({ getAttribute(name) { return this[name]; } }),
  head: { appendChild: link => pinnedLinks.push(link) } } });
pinnedListeners.forEach(listener => listener());
assert(pinnedLinks.length > 0 && pinnedLinks.every(link => link.href.endsWith("?dpl=dpl_sky_fixture")), "Custom Sky preloads and styles retain their deployment identity.");
assert(pinnedBootstrap.children.includes('/assets/bootstrap.js?dpl=dpl_sky_fixture'), "The independent Sky import uses the same deployment.");

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/App.tsx"), "utf8");
const signupViewSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/auth/SignupView.tsx"),
  "utf8"
);
const manualChartsPanelSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/ManualChartsPanel.tsx"),
  "utf8"
);
const profileViewSource = appSource.slice(appSource.indexOf("function ProfileView"));
const natalSkyEffectStart = appSource.indexOf("    const natalSkyRequestKey = [");
const natalSkyEffectEnd = appSource.indexOf("\n\n  useEffect(() => {", natalSkyEffectStart);
const natalSkyEffectSource = appSource.slice(natalSkyEffectStart, natalSkyEffectEnd);
const friendsLoaderSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/features/friends/friendsExperienceLoader.ts"), "utf8");
const mainSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/main.tsx"), "utf8");
const indexSource = fs.readFileSync(path.join(repoRoot, "apps/web/index.html"), "utf8");
const buildStartupDocument = appStartupHtmlPlugin().transformIndexHtml.handler;
const celestialScript = 'src="/src/startupAnimation.ts"';
const defaultStartup = buildStartupDocument(indexSource);
assert(!defaultStartup.includes(celestialScript), "Orbit must omit the optional Celestial runtime.");
assert(!buildStartupDocument(indexSource.replace('data-loader="orbit"', 'data-loader="moon"')).includes(celestialScript));
assert(buildStartupDocument(indexSource.replace('data-loader="orbit"', 'data-loader="celestial"')).includes(celestialScript));
assert(buildStartupDocument(indexSource.replace('data-loader="orbit"', "")).includes(celestialScript));
const viteSource = fs.readFileSync(path.join(repoRoot, "apps/web/vite.config.ts"), "utf8");
const ephemerisSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/services/ephemeris.ts"), "utf8");
const webSwissEphemerisData = fs.readFileSync(path.join(repoRoot, "apps/web/public/wasm/swisseph.data"));
const readerStylesSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/styles.css"), "utf8");
const reportRouteSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/routes/ReportRoute.tsx"), "utf8");
const reportFixtureEntrySource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/components/reports/ReportArticleFixtureEntry.tsx"),
  "utf8"
);
const reportArticleSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/components/reports/ReportArticle.tsx"), "utf8");
const keyDatesPanelSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/components/KeyDatesPanel.tsx"), "utf8");
const articlePanelStylesSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/styles/article-panels.css"), "utf8");
const friendsStylesSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/styles/friends.css"), "utf8");
const friendDetailStylesSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/styles/friends-detail.css"), "utf8");
const friendChartModalStylesSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/styles/friends-chart-modal.css"), "utf8");
const calendarRouteSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/routes/CalendarRoute.tsx"), "utf8");
const friendsRouteSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/routes/FriendsRoute.tsx"), "utf8");
const friendDetailSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/features/friends/FriendDetail.tsx"), "utf8");
const youPageSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/features/you/YouPage.tsx"), "utf8");
const friendsPageShellSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/components/FriendsPageShell.tsx"), "utf8");
const skyDetailArticleSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/sky/SkyDetailArticle.tsx"),
  "utf8"
);
const friendsWorkspaceShellSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/FriendsWorkspaceShell.tsx"),
  "utf8"
);
const friendChartModelSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/friendChartModel.ts"),
  "utf8"
);
const chartProfileSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/services/chartProfile.ts"),
  "utf8"
);
const locationLabelsSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/utils/locationLabels.ts"),
  "utf8"
);
const friendChartModalSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/features/friends/FriendChartModal.tsx"), "utf8");
const wheelSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/components/charts/Wheels.tsx"), "utf8");
const synastryWheelSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/components/charts/SynastryWheel.tsx"), "utf8");
const placementRowsSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/components/charts/PlacementRows.tsx"), "utf8");
const friendPlacementTablesSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/FriendPlacementTables.tsx"),
  "utf8"
);
const natalChartTableRowsSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/components/charts/natalChartTableRows.ts"),
  "utf8"
);
const relationshipApiSummarySource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/RelationshipApiSummary.tsx"),
  "utf8"
);
const friendCompositeTabSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/FriendCompositeTab.tsx"),
  "utf8"
);
const friendSynastryTabSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/FriendSynastryTab.tsx"),
  "utf8"
);
const friendNatalTabSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/FriendNatalTab.tsx"),
  "utf8"
);
const friendTransitsTabSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/FriendTransitsTab.tsx"),
  "utf8"
);
const friendProfileChartRailSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/FriendProfileChartRail.tsx"),
  "utf8"
);
const relationshipChartFullscreenSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/RelationshipChartFullscreen.tsx"),
  "utf8"
);
const manualChartFormSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/manualChartForm.ts"),
  "utf8"
);
const manualChartsControllerSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/useManualChartsController.ts"),
  "utf8"
);
const relationshipCompareHookSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/useRelationshipCompare.ts"),
  "utf8"
);
const personalTimingHookSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/you/usePersonalTiming.ts"),
  "utf8"
);
const tldrAstroApiSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/services/tldrastroApi.ts"),
  "utf8"
);
const friendProfileWorkSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/features/friends/friendProfileWork.ts"),
  "utf8"
);
const settingsControlsSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/components/SettingsControls.tsx"), "utf8");
const citySearchSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/components/CitySearchField.tsx"), "utf8");
const guestSettingsSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/features/settings/GuestSettingsView.tsx"), "utf8");
const memberSettingsSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/features/settings/MemberSettingsView.tsx"), "utf8");
const accountViewSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/features/account/AccountView.tsx"), "utf8");
const settingsRoutingSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/features/settings/settingsRouting.ts"), "utf8");
const authSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/services/auth.ts"), "utf8");
const phoneAuthSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/services/phoneAuth.ts"), "utf8");
const fallbackRuntimeSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3Runtime.ts"),
  "utf8"
);
const deferredFallbackSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3DeferredBundle.ts"),
  "utf8"
);
const relationshipFallbackSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3RelationshipBundle.ts"),
  "utf8"
);
const emptyHouseFallbackSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3EmptyHouseBundle.ts"),
  "utf8"
);
const deferredSkyPlacementSource = fs.readFileSync(
  path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3SkyPlacementBundle.ts"),
  "utf8"
);
const appImportIndex = mainSource.indexOf('const appModulePromise = import("./App")');
const styleStartIndex = mainSource.indexOf('const readerStylesPromise = import("./styles.css")');
assert.ok(appImportIndex >= 0 && styleStartIndex > appImportIndex, "The App and reader stylesheet downloads must start together.");
assert.match(indexSource, /id="app-startup"[\s\S]*role="status"[\s\S]*Loading TLDR Astro/u, "The HTML document must show loading feedback before React downloads.");
const startupSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/startup.js"), "utf8");
assert.match(startupSource, /vite:preloadError/u, "Startup import failures must have a visible recovery path.");
assert.match(startupSource, /addEventListener\("unhandledrejection"/u, "Rejected startup imports must show an error.");
assert.match(startupSource, /The page could not load/u, "Startup failures must explain the problem.");
// The explicit click may await failed module refresh before reloading. Verify
// the real handler and its bounded body completion, rather than callback syntax.
await import("./test-reader-deployment-recovery.mjs");
assert.doesNotMatch(startupSource, /sessionStorage|document\.body\.innerHTML/u, "Recovery must preserve form state and avoid destructive automatic reloads.");
assert.doesNotMatch(mainSource, /setInterval\s*\(/u, "Blank-restore recovery must not keep a lifetime polling interval.");
assert.match(mainSource, /for \(const delay of \[1000, 5000, 15000\]\)/u, "Startup must keep bounded blank-mount checks.");
assert.match(viteSource, /fallback-content-core/u, "Core fallback content must have a stable cache chunk.");
assert.match(viteSource, /fallback-content-relationships/u, "Relationship fallback content must have a stable cache chunk.");
assert.match(viteSource, /fallback-content-transit/u, "Transit fallback content must have a stable cache chunk.");
assert.match(viteSource, /fallback-content-sky/u, "Sky fallback content must have a stable cache chunk.");
assert.match(viteSource, /fallback-content-sky-core/u, "The eager Sky source partition must have a stable cache chunk.");
assert.match(viteSource, /fallback-content-deferred-core/u, "The deferred natal and relationship source partition must have a stable cache chunk.");
assert.match(viteSource, /fallback-content-empty-house/u, "Empty-house content must have a stable on-demand cache chunk.");
assert.match(viteSource, /fallback-content-sky-placement/u, "The on-demand Sky Placement source partition must have a stable cache chunk.");
assert.match(viteSource, /fallback-content-lunation-book/u, "The on-demand protected lunation book must have a stable cache chunk.");
assert.match(viteSource, /tldr-versioned-swiss-assets/u, "Swiss assets must use an immutable versioned path.");
assert.equal(webSwissEphemerisData.byteLength, 2_409_021, "The normal path loads only sepl_18.se3.");
assert.deepEqual(webSwissEphemerisData, fs.readFileSync(path.join(repoRoot,"packages/swisseph-wasm/wasm/swisseph.data")));
assert.match(ephemerisSource, /engine\.ensureCoverage/u, "Adjacent files must load on date demand.");
assert.doesNotMatch(
  ephemerisSource,
  /\.fixstar(?:2)?(?:_ut|_mag)?\s*\(/u,
  "The trimmed browser data package is invalid if the app begins calling Swiss fixed-star catalogs."
);
assert.match(viteSource, /phone-auth/u, "Phone metadata must have a stable deferred cache chunk.");
assert.doesNotMatch(phoneAuthSource, /libphonenumber-js/u, "Reader boot phone helpers must not import global phone metadata.");
assert.match(
  authSource,
  /import\("\.\/phoneAuthValidation"\)/u,
  "Strict phone validation must load only when a phone auth action begins."
);
assert.match(
  fallbackRuntimeSource,
  /import\("\.\/fallbackArchitectureV3DeferredBundle"\)/u,
  "Transit content must remain behind a dynamic runtime boundary."
);
assert.match(
  fallbackRuntimeSource,
  /import\("\.\/fallbackArchitectureV3RelationshipBundle"\)/u,
  "Relationship content must remain behind its own dynamic runtime boundary."
);
assert.match(
  fallbackRuntimeSource,
  /import\("\.\/fallbackArchitectureV3SkyPlacementBundle"\)/u,
  "Sky Placement article content must remain behind a dynamic runtime boundary."
);
assert.match(
  fallbackRuntimeSource,
  /import\("\.\/fallbackArchitectureV3EmptyHouseBundle"\)/u,
  "Empty-house natal content must remain behind a dynamic runtime boundary."
);
assert.doesNotMatch(
  fallbackRuntimeSource,
  /^import .*source-rows\/sky-(?:planet-frames|placement-inventories|sign-copy).*\.json/mu,
  "Long-form Sky Placement rows must not re-enter the eager reader runtime."
);
assert.match(
  deferredSkyPlacementSource,
  /bundled-sky-placement-rows-v3\.json/u,
  "The Sky Placement route partition must use its generated package slice."
);
assert.match(
  fs.readFileSync(path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3SkyPlacementHouseBundle.ts"), "utf8"),
  /bundled-sky-placement-house-rows-v3\.json/u,
  "Sky Placement house horoscopes must remain in their on-demand package slice."
);
assert.match(
  emptyHouseFallbackSource,
  /bundled-empty-house-rows-v3\.json/u,
  "The Empty House route partition must use its generated package slice."
);
assert.doesNotMatch(
  fallbackRuntimeSource,
  /source-rows\/fallback-source-rows-v3\.json/u,
  "The canonical all-domain source snapshot must not re-enter the reader runtime."
);
assert.doesNotMatch(
  deferredFallbackSource,
  /source-rows\/fallback-source-rows-v3\.json/u,
  "The deferred runtime must use the generated complementary partition instead of duplicating the canonical snapshot."
);
assert.doesNotMatch(
  deferredFallbackSource,
  /transit-synastry-rows-v1\.json/u,
  "The transit runtime must use its generated authored-card partition instead of importing the complete relationship source."
);
assert.match(
  relationshipFallbackSource,
  /bundled-relationship-authored-cards-v3\.json/u,
  "The relationship runtime must use the generated compatibility partition."
);
assert.doesNotMatch(
  fallbackRuntimeSource,
  /^import .*bundled-manifest-v3\.json/mu,
  "The full package key list must not be a static reader dependency."
);
assert.match(
  fallbackRuntimeSource,
  /import\("\.\/fallbackArchitectureV3\/bundled-manifest-v3\.json"\)/u,
  "The full package key list must remain available to dashboard validation on demand."
);
assert.doesNotMatch(
  readerStylesSource,
  /lunar-calendar\.css/u,
  "Calendar-only CSS must not remain in the reader startup stylesheet."
);
assert.doesNotMatch(
  readerStylesSource,
  /report-article\.css/u,
  "Report-only CSS must not remain in the reader startup stylesheet."
);
assert.doesNotMatch(readerStylesSource, /article-panels\.css/u,
  "Shared article-panel CSS must remain outside the reader startup stylesheet.");
for (const entry of ["ReportDeliveryView", "ReportVanityDeliveryView"]) {
  assert.match(reportRouteSource, new RegExp(`const ${entry} = lazy\\(\\(\\) =>\\s*import\\("\\.\\./components/reports/${entry}"\\)`, "u"),
    `${entry} must remain deferred behind the report route.`);
}
assert.match(reportFixtureEntrySource, /import \{ ReportArticleFixtureHarness \} from "\.\/ReportArticleFixtureHarness";/u,
  "The standalone fixture must load the real article renderer through its harness.");
for (const entry of ["ReportDeliveryView", "ReportVanityDeliveryView", "ReportArticleFixtureHarness"]) {
  const source = fs.readFileSync(path.join(repoRoot, `apps/web/src/components/reports/${entry}.tsx`), "utf8");
  assert.match(source, /import \{ ReportArticle\b[^}]*\} from "\.\/ReportArticle";/u,
    `${entry} must retain the shared article renderer and its stylesheet dependency.`);
}
assert.match(reportArticleSource, /import \{ KeyDatesPanel \} from "\.\.\/KeyDatesPanel";/u,
  "ReportArticle must retain the shared disclosure and its stylesheet dependency.");
assert.match(keyDatesPanelSource, /import "\.\.\/styles\/article-panels\.css";/u,
  "The shared disclosure must own its deferred article stylesheet.");
for (const stylesheet of ["report-article", "sky-placement-article"]) {
  assert.match(articlePanelStylesSource, new RegExp(`@import url\\("\\./${stylesheet}\\.css"\\);`, "u"),
    `The shared article stylesheet must include ${stylesheet} styles.`);
}
assert.match(
  readerStylesSource,
  /styles\/responsive\.css/u,
  "Responsive rules must load from the deterministic reader stylesheet entry."
);
assert.match(
  readerStylesSource,
  /styles\/card-systems\.css/u,
  "Shared card rules must load from the deterministic reader stylesheet entry."
);
assert.match(
  calendarRouteSource,
  /import "\.\.\/styles\/lunar-calendar\.css";/u,
  "The lazy Calendar route must own its stylesheet."
);
assert.doesNotMatch(
  readerStylesSource,
  /friends-route\.css/u,
  "Friends-only CSS must not remain in the reader startup stylesheet."
);
assert.doesNotMatch(
  readerStylesSource,
  /friends-compare-picker\.css/u,
  "Friends comparison CSS must not remain in the reader startup stylesheet."
);
assert.match(
  friendsRouteSource,
  /import "\.\.\/styles\/friends-route\.css";/u,
  "The lazy Friends route must own its production layout stylesheet."
);
assert.match(
  friendsRouteSource,
  /import "\.\.\/styles\/friends-compare-picker\.css";/u,
  "The lazy Friends route must own its comparison picker stylesheet."
);
assert.doesNotMatch(
  appSource,
  /import\s+\{[^}]*(?:FriendsPageShell|SegmentedControl|AspectGiftLessonGroup)[^}]*\}\s+from\s+"\.\/components/u,
  "Friends-only shell renderers must not remain static application-shell dependencies."
);
assert.match(
  appSource,
  /import \{[\s\S]*loadManualChartsPanel[\s\S]*from "\.\/features\/friends\/friendsExperienceLoader";[\s\S]*const ManualChartsPanel = lazy\(\(\) =>/u,
  "Friends orchestration must load only when its route renders."
);
assert.match(
  manualChartsPanelSource,
  /const FriendsWorkspaceShell = lazy\(\(\) =>\s*import\("\.\/FriendsWorkspaceShell"\)/u,
  "The Friends workspace shell must remain inside the deferred orchestration boundary."
);
assert.match(
  friendsWorkspaceShellSource,
  /import \{[\s\S]*FriendsPageShell[\s\S]*from "\.\.\/\.\.\/components\/FriendsPageShell";[\s\S]*FriendChartsList[\s\S]*SocialFriendsPanel/u,
  "The deferred Friends workspace must own the landing shell, social panel, and chart list."
);
assert.match(
  manualChartsPanelSource,
  /const FriendProfileChartRail = lazy\(\(\) =>\s*import\("\.\/FriendProfileChartRail"\)/u,
  "The Friends profile chart rail must load independently of the detail shell."
);
assert.doesNotMatch(
  friendDetailSource,
  /from\s+["']\.\/FriendProfileChartRail["']/u,
  "The detail shell must not pull chart graphics into its loading boundary."
);
assert.match(
  manualChartsPanelSource,
  /<Suspense fallback=\{<FriendChartRailPlaceholder \/>\}>\s*<FriendProfileChartRail/u,
  "Loading the chart graphics must preserve the detail shell and reserved chart space."
);
assert.match(
  friendProfileChartRailSource,
  /import \{ ChartFullscreenButton \} from "\.\.\/\.\.\/components\/charts\/ChartFullscreenButton"/u,
  "The deferred profile chart rail must own the chart fullscreen renderer."
);
assert.match(
  appSource,
  /lazy\(\(\)\s*=>\s*\n?\s*import\("\.\/components\/charts\/AspectGiftLessonGroup"\)/u,
  "The Friends aspect grouping renderer must load only when its route renders."
);
assert.match(
  friendsPageShellSource,
  /export function FriendsPageShell/u,
  "The deferred Friends shell module must own its renderer."
);
assert.doesNotMatch(
  friendsStylesSource,
  /\.social-(?:friends-panel|finder-card|people-list|person-row|friend-row|invite-form|search-skeleton)\b/u,
  "Retired social-card selectors must not return to the eager Friends/profile stylesheet."
);
assert.doesNotMatch(
  friendsStylesSource,
  /(?:^|\n)\.friend-detail-page\s*\{/u,
  "Friends detail layout CSS must not remain in the eager Friends/profile stylesheet."
);
assert.match(
  friendDetailSource,
  /import "\.\.\/\.\.\/styles\/friends-detail\.css";/u,
  "The lazy FriendDetail component must own its layout stylesheet."
);
assert.doesNotMatch(
  appSource,
  /import\s+\{[^}]*\bCompatibilityTab\b[^}]*\}\s+from\s+"\.\/features\/friends\/CompatibilityTab"/u,
  "CompatibilityTab must not remain a static application-shell dependency."
);
assert.match(
  manualChartsPanelSource,
  /const loadCompatibilityTab = \(\) =>\s*import\("\.\/CompatibilityTab"\)[\s\S]*const CompatibilityTab = lazy\(loadCompatibilityTab\);/u,
  "CompatibilityTab must load only when its Friends profile surface renders."
);
assert.match(
  appSource,
  /<ManualChartsPanel[\s\S]*profileNatalCalculationStatus=\{profileNatalCalculationStatus\}/u,
  "Friends orchestration must expose profile-calculation state to its relationship loading UI."
);
assert.match(
  manualChartsPanelSource,
  /role="status"[\s\S]*Loading compatibility…/u,
  "Compatibility must present a visible status while the comparison chart is still calculating."
);
assert.doesNotMatch(
  appSource,
  /BlockedAccountsSettings/u,
  "Blocked account rendering must not remain in the application shell."
);
assert.match(
  memberSettingsSource,
  /lazy\(\(\)\s*=>\s*\n?\s*import\("\.\/BlockedAccountsSettings"\)/u,
  "BlockedAccountsSettings must load only when its nested Settings page renders."
);
assert.doesNotMatch(
  appSource,
  /(?:HouseSignLabelToggle|SwitchControl|CalculationMethodSettingsGroup)/u,
  "Settings-only controls must not remain static application-shell dependencies."
);
assert.doesNotMatch(appSource, /import\s+(?!type\b)[^;]+from\s+["']\.\/components\/SettingsControls["']/u, "Global theme controls must not import Settings form controls into startup.");
const themeControlsSource=fs.readFileSync(path.join(repoRoot,"apps/web/src/components/ThemeControls.tsx"),"utf8");
assert.match(themeControlsSource,/export function ThemeToggleButton[\s\S]*export function AppearanceToggle/u,"Standalone surfaces, the menu, and Settings must retain the shared accessible theme controls.");
assert.doesNotMatch(themeControlsSource,/(?:HouseSignLabelToggle|SwitchControl|CalculationMethodSettingsGroup|from ["']\.\/SettingsControls)/u,"Shared theme chrome must stay independent of Settings-only controls.");
assert.doesNotMatch(
  appSource,
  /function (?:GuestSettingsView|SettingsView|MemberSettingsView)/u,
  "Settings page implementations must not remain in the application shell."
);
assert.match(
  appSource,
  /lazy\(\(\)\s*=>\s*\n?\s*import\("\.\/features\/settings\/GuestSettingsView"\)/u,
  "The guest Settings page must load only when its route renders."
);
assert.match(
  appSource,
  /lazy\(\(\)\s*=>\s*\n?\s*import\("\.\/features\/settings\/MemberSettingsView"\)/u,
  "The member Settings page must load only when its route renders."
);
assert.match(
  settingsControlsSource,
  /export function CalculationMethodSettingsGroup/u,
  "The deferred Settings controls module must own calculation-method presentation."
);
assert.match(
  guestSettingsSource,
  /export function GuestSettingsView/u,
  "The deferred Settings module must own the guest page renderer."
);
assert.match(
  memberSettingsSource,
  /export function MemberSettingsView/u,
  "The deferred Settings module must own the member page renderer."
);
assert.doesNotMatch(
  appSource,
  /function AccountView/u,
  "Account state and presentation must not remain embedded in the application shell."
);
assert.match(
  appSource,
  /const AccountView = lazy\(\(\)\s*=>\s*\n?\s*import\("\.\/features\/settings\/MemberSettingsView"\)/u,
  "The Account page must share the deferred authenticated Settings boundary."
);
assert.match(
  accountViewSource,
  /export function AccountView/u,
  "The deferred Account module must own account state and presentation."
);
assert.doesNotMatch(
  profileViewSource,
  /id="wheel-(?:natal|updates-transits)"/u,
  "ProfileView must pass chart data instead of owning You-page wheel presentation."
);
assert.match(
  youPageSource,
  /id="wheel-natal"[\s\S]*id="wheel-updates-transits"/u,
  "The deferred You page must own natal and transit wheel presentation."
);
assert.ok(natalSkyEffectStart >= 0 && natalSkyEffectEnd > natalSkyEffectStart, "The natal-sky effect must remain inspectable.");
assert.doesNotMatch(
  natalSkyEffectSource,
  /userProfile\?\.(?:sun|moon|rising),/u,
  "Derived Big Three updates must not retrigger the natal ephemeris calculation."
);
assert.match(
  appSource,
  /profileNatalSkyRequestRef = useRef<\{ key: string; request: Promise<SkySnapshot> \} \| null>\(null\)/u,
  "Natal ephemeris calculations must retain an in-flight or resolved request for the same birth inputs."
);
assert.match(
  natalSkyEffectSource,
  /profileNatalSkyRequestRef\.current\?\.key === natalSkyRequestKey[\s\S]*profileNatalSkyRequestRef\.current = \{ key: natalSkyRequestKey, request: natalSkyRequest \}/u,
  "Repeated effect runs must reuse the natal ephemeris request when birth inputs are unchanged."
);
assert.match(
  natalSkyEffectSource,
  /userProfile\?\.charts\[0\]\?\.birthDate,[\s\S]*userProfile\?\.charts\[0\]\?\.birthTime,[\s\S]*userProfile\?\.charts\[0\]\?\.birthLocation\?\.latitude,[\s\S]*userProfile\?\.charts\[0\]\?\.birthLocation\?\.longitude,[\s\S]*userProfile\?\.charts\[0\]\?\.birthLocation\?\.timeZone,/u,
  "Birth date, time, and location must continue to retrigger the natal ephemeris calculation."
);
assert.match(
  profileViewSource,
  /const weeklyAssemblyFrame = window\.requestAnimationFrame\(\(\) => \{[\s\S]*weeklyAssemblyTimer = window\.setTimeout\(\(\) => \{[\s\S]*void buildWeeklyHoroscope\(\{[\s\S]*if \(!cancelled\) setWeeklyHoroscopeResult\(\{ selection: weeklySelection, assembly \}\);[\s\S]*\}, 0\);[\s\S]*window\.cancelAnimationFrame\(weeklyAssemblyFrame\);[\s\S]*window\.clearTimeout\(weeklyAssemblyTimer\);/u,
  "Weekly horoscope assembly must yield a browser paint, then start and ignore results after navigation."
);
assert.doesNotMatch(
  profileViewSource,
  /\}, 1_000\);/u,
  "The Horoscope tab must not add an artificial one-second delay before assembly starts."
);
assert.doesNotMatch(
  appSource,
  /\}, \[location, mode, skyDate, skyRefreshKey\]\);/u,
  "Switching app sections must not restart the same current-sky calculation."
);
assert.match(
  appSource,
  /getSkyOnlineFirst\(skyLocation, selectedDateTime, skyCalculationDetail === "placements" \? skyCalculationDetail : true\)[\s\S]*publishFreshSky\(nextSky\)/u,
  "Sky must publish one API-first calculation with the requested scope without starting the browser ephemeris download."
);
assert.match(
  appSource,
  /setSkyTimingStatus\(cachedSky && skySnapshotHasTransitWindows\(cachedSky\) \? "ready" : "loading"\)/u,
  "A verified cached snapshot that already includes transit windows must not keep the Sky reading overlay waiting for another ephemeris pass."
);
assert.doesNotMatch(
  appSource,
  /function (?:CitySearchField|CitySuggestions)/u,
  "Shared city-search renderers must not be embedded in the application shell."
);
assert.match(citySearchSource, /export function CitySearchField/u, "The shared city-search module must own its field renderer.");
assert.match(citySearchSource, /export function CitySuggestions/u, "The shared city-search module must own suggestion rendering.");
assert.doesNotMatch(
  appSource,
  /function (?:settingsSubpageFromUrl|updateSettingsSubpageUrl)/u,
  "Nested Settings routing must not be embedded in the application shell."
);
assert.match(settingsRoutingSource, /export function settingsSubpageFromHref/u, "Settings routing must expose a testable href parser.");
assert.doesNotMatch(
  appSource,
  /import\s+\{[^}]*(?:NatalAspectPatternsSection|NatalAspectPatternActivationsSection)[^}]*\}\s+from\s+"\.\/features\/you\/NatalAspectPatternsSection"/u,
  "Natal aspect-pattern rendering must not remain a static application-shell dependency."
);
assert.equal(
  [...appSource.matchAll(/import\("\.\/features\/you\/NatalAspectPatternsSection"\)/gu)].length,
  2,
  "Both natal aspect-pattern surfaces must load through their lazy feature boundary."
);
assert.doesNotMatch(
  appSource,
  /import\s+\{[^}]*\bNatalChartDataTable\b[^}]*\}\s+from\s+"\.\/components\/charts\/NatalChartDataTable"/u,
  "The natal chart data table must not remain a static application-shell dependency."
);
assert.match(
  friendProfileChartRailSource,
  /import \{ InteractiveZodiacWheel \} from "\.\.\/\.\.\/components\/charts\/LazyInteractiveZodiacWheel"/u,
  "The deferred profile chart rail must keep the interactive natal wheel behind its lazy renderer."
);
assert.doesNotMatch(
  appSource,
  /import\s+\{[^}]*\bSynastryWheel\b[^}]*\}\s+from\s+"\.\/components\/charts\/Wheels"/u,
  "The Friends-only synastry wheel must not remain a static application-shell dependency."
);
assert.match(
  relationshipChartFullscreenSource,
  /import \{ SynastryWheel \}/u,
  "The interaction-only fullscreen module must own its synastry wheel."
);
assert.doesNotMatch(
  wheelSource,
  /export const SynastryWheel/u,
  "The eager Sky wheel module must not contain the relationship renderer."
);
assert.match(
  synastryWheelSource,
  /export const SynastryWheel/u,
  "The deferred relationship module must own the synastry renderer."
);
assert.doesNotMatch(
  appSource,
  /import\s+\{[^}]*(?:FriendPlacementTable|SynastryPlacementsComparison)[^}]*\}\s+from\s+"\.\/components\/charts\/PlacementRows"/u,
  "Friends-only placement tables must not remain static application-shell dependencies."
);
assert.equal(
  [...appSource.matchAll(/import\("\.\/features\/friends\/FriendPlacementTables"\)/gu)].length,
  0,
  "Friends placement tables must load through their owning deferred tabs."
);
assert.doesNotMatch(
  placementRowsSource,
  /export function (?:FriendPlacementTable|SynastryPlacementsComparison)/u,
  "The eager shared placement module must not contain Friends-only renderers."
);
assert.match(
  friendPlacementTablesSource,
  /export function FriendPlacementTable/u,
  "The deferred Friends module must own the friend placement table."
);
assert.match(
  friendPlacementTablesSource,
  /export function SynastryPlacementsComparison/u,
  "The deferred Friends module must own the synastry placement comparison."
);
assert.match(
  manualChartsPanelSource,
  /const FriendSynastryTab = lazy\(loadFriendSynastryTab\)/u,
  "Synastry presentation must load only when its Friends tab renders."
);
assert.match(
  friendSynastryTabSource,
  /import \{ CardReadMore \}[\s\S]*export function FriendSynastryTab[\s\S]*friend-profile-dynamics/u,
  "The deferred Synastry tab must own its Dynamics cards and reading controls."
);
assert.match(
  manualChartsPanelSource,
  /const FriendNatalTab = lazy\(loadFriendNatalTab\)/u,
  "Natal presentation must load only when its Friends tab renders."
);
assert.match(
  friendNatalTabSource,
  /import \{ NatalPlacementSections \}[\s\S]*<NatalPlacementSections[\s\S]*<PlacementTableRow/u,
  "The deferred Natal tab must own the shared placement sections and their interactive rows."
);
assert.match(
  manualChartsPanelSource,
  /const FriendTransitsTab = lazy\(loadFriendTransitsTab\)/u,
  "Transit presentation must load only when its Friends tab renders."
);
assert.match(
  friendTransitsTabSource,
  /export function FriendTransitsTab/u,
  "The deferred Friends module must own transit presentation."
);
assert.doesNotMatch(
  manualChartsPanelSource,
  /<(?:SkyWheel|SynastryWheel|NatalChartDataTable)\b/u,
  "Friends chart graphics must remain deferred; the orchestration panel may reserve placeholder space."
);
assert.match(
  friendProfileChartRailSource,
  /export function FriendProfileChartRail/u,
  "The deferred Friends module must own chart-rail presentation."
);
assert.match(
  manualChartsPanelSource,
  /const FriendProfileChartFullscreen = lazy\(\(\)\s*=>\s*\n?\s*import\("\.\/RelationshipChartFullscreen"\)/u,
  "Fullscreen relationship charts must load only when opened."
);
assert.match(
  relationshipChartFullscreenSource,
  /export function FriendProfileChartFullscreen/u,
  "The deferred fullscreen module must own relationship chart composition."
);
assert.doesNotMatch(
  appSource,
  /function RelationshipApiSummary/u,
  "Relationship API presentation must not remain in the application shell."
);
assert.match(
  manualChartsPanelSource,
  /const FriendCompositeTab = lazy\(loadFriendCompositeTab\)/u,
  "Composite presentation must load only when its Friends tab renders."
);
assert.match(
  relationshipApiSummarySource,
  /export function RelationshipApiSummary/u,
  "The deferred Friends module must own relationship API presentation."
);
assert.doesNotMatch(
  appSource,
  /import\("\.\/features\/friends\/RelationshipApiSummary"\)/u,
  "The relationship summary must load through the Composite tab boundary."
);
assert.match(
  friendCompositeTabSource,
  /import \{ RelationshipApiSummary/u,
  "The deferred Composite tab must own its relationship summary."
);
assert.doesNotMatch(
  appSource,
  /const chartFormCopy/u,
  "Friends chart-form copy must not remain owned by the application shell."
);
assert.match(
  manualChartFormSource,
  /export const manualChartFormCopy/u,
  "The Friends form model must own its chart-type copy."
);
assert.match(
  manualChartsPanelSource,
  /useManualChartsController\(\{/u,
  "ManualChartsPanel must delegate chart loading and persistence to its focused controller hook."
);
assert.match(
  manualChartsControllerSource,
  /export function useManualChartsController/u,
  "The Friends controller hook must own manual-chart loading and persistence."
);
assert.doesNotMatch(
  manualChartsPanelSource,
  /listManualCharts\(chartOwnerUserId\)|const chartsToRepair = charts\.filter/u,
  "ManualChartsPanel must not re-embed chart loading or repair orchestration."
);
assert.match(
  manualChartsPanelSource,
  /useRelationshipCompare\(\{/u,
  "ManualChartsPanel must delegate relationship request state to its focused hook."
);
assert.match(
  relationshipCompareHookSource,
  /export function useRelationshipCompare[\s\S]*compareRelationship\([\s\S]*controller\.abort\(\)/u,
  "The relationship comparison hook must own request state and cancellation."
);
assert.match(
  appSource,
  /usePersonalTiming\(\{/u,
  "The application shell must delegate personal-timing request state to its focused hook."
);
assert.doesNotMatch(
  appSource,
  /setPersonalTimingStatus|getPersonalTiming\(\{/u,
  "The application shell must not re-embed personal-timing request state or cancellation."
);
assert.match(
  tldrAstroApiSource,
  /export function getPersonalTiming\([\s\S]*options\?: TldrAstroRequestOptions[\s\S]*postTldrAstro<PersonalTimingResponse>\("\/timing\/personal", request, options\)/u,
  "Personal-timing API requests must accept cancellation options."
);
assert.match(
  personalTimingHookSource,
  /export function usePersonalTiming[\s\S]*const controller = new AbortController\(\);[\s\S]*getPersonalTiming\([\s\S]*signal: controller\.signal[\s\S]*controller\.abort\(\)/u,
  "Leaving profile timing or changing its inputs must abort obsolete API work."
);
assert.match(
  manualChartsPanelSource,
  /if \(!friendProfileWork\.synastryContacts/u,
  "Inactive Friends tabs must skip synastry contact calculation."
);
assert.match(
  manualChartsPanelSource,
  /friendProfileWork\.composite && selectedChart/u,
  "Composite chart calculation must remain scoped to its active Friends tab."
);
assert.match(
  manualChartsPanelSource,
  /friendProfileWork\.transits && currentSky && selectedChart && selectedFriendReadyNatalChart && !selectedChartIsEvent/u,
  "Friends transit calculation must remain scoped to its active tab."
);
assert.match(
  manualChartsPanelSource,
  /if \(!friendProfileWork\.natal \|\| !selectedChart \|\| !selectedFriendReadyNatalChart\)/u,
  "Friends natal row calculation must remain scoped to its active tab."
);
assert.match(
  manualChartsPanelSource,
  /const chartSettings = useMemo\(\(\) => normalizeChartSettings\(profile\.settings\), \[profile\.settings\]\)/u,
  "Friends calculation dependencies must reuse normalized chart settings across renders."
);
assert.match(
  friendProfileWorkSource,
  /export function friendProfileWorkForTab/u,
  "Friends tab calculation policy must remain independently testable."
);
assert.doesNotMatch(
  appSource,
  /function completeNatalChartTableRows/u,
  "Shared natal table data assembly must not remain owned by the application shell."
);
assert.match(
  natalChartTableRowsSource,
  /export function completeNatalChartTableRows/u,
  "The chart data module must own empty-house completion and row sorting."
);
assert.doesNotMatch(
  friendsStylesSource,
  /(?:^|\n)\.relationship-explainer-card\s*\{/u,
  "Relationship explainer CSS must not remain in the eager Friends/profile stylesheet."
);
assert.match(
  friendDetailStylesSource,
  /(?:^|\n)\.relationship-explainer-card\s*\{/u,
  "The lazy FriendDetail stylesheet must own relationship explainer CSS."
);
assert.match(
  fs.readFileSync(path.join(repoRoot, "apps/web/src/styles/profile-overview.css"), "utf8"),
  /@media \(max-width: 800px\)[\s\S]*\.friend-chart-page\.relationship-detail-layout[\s\S]*grid-template-columns: minmax\(0, 1fr\)/u,
  "The shared lazy profile stylesheet must preserve the mobile one-column layout after FriendDetail loads."
);
assert.match(fs.readFileSync(path.join(repoRoot,"apps/web/src/features/friends/FriendDetail.tsx"),"utf8"),/import ["']\.\.\/\.\.\/styles\/profile-overview\.css["']/u,"FriendDetail must load the shared responsive profile layout.");
assert.doesNotMatch(
  friendsStylesSource,
  /(?:^|\n)\.friend-chart-legend\s*\{/u,
  "Synastry legend and placement CSS must not remain in the eager Friends/profile stylesheet."
);
assert.match(
  friendDetailStylesSource,
  /(?:^|\n)\.friend-chart-legend\s*\{/u,
  "The lazy FriendDetail stylesheet must own synastry legend and placement CSS."
);
assert.doesNotMatch(
  friendsStylesSource,
  /(?:^|\n)\.friend-chart-page\.friend-profile-view \.friend-dynamic-card\s*\{/u,
  "Friends Dynamics CSS must not remain in the eager Friends/profile stylesheet."
);
assert.match(
  fs.readFileSync(path.join(repoRoot, "apps/web/src/styles/friend-profile-refined.css"), "utf8"),
  /(?:^|\n)\.friend-chart-page\.friend-profile-view \.friend-dynamic-card\s*\{/u,
  "The refined Friend profile stylesheet must own its Dynamics cards."
);
assert.match(friendDetailSource, /import "\.\.\/\.\.\/styles\/friend-profile-refined\.css";/u,
  "The refined Friend profile stylesheet must load through the deferred detail shell.");
assert.doesNotMatch(
  friendsStylesSource,
  /(?:^|\n)\.add-chart-field,/u,
  "Add/edit chart field CSS must not remain in the eager Friends/profile stylesheet."
);
assert.match(
  friendChartModalSource,
  /import "\.\.\/\.\.\/styles\/friends-chart-modal\.css";/u,
  "The lazy FriendChartModal component must own its form-control stylesheet."
);
assert.match(
  friendChartModalStylesSource,
  /(?:^|\n)\.add-chart-field,/u,
  "The lazy FriendChartModal stylesheet must contain add/edit chart field CSS."
);
assert.doesNotMatch(
  fallbackRuntimeSource,
  /function createApp(?:Transit|Fallback)Renderer\([^)]*\) \{\s*const readerBundle = readerEligibleBundle/u,
  "Pre-filtered reader bundles must not be filtered again while constructing startup renderers."
);
assert.match(
  appSource,
  /const SignupView = lazy\(\(\) =>\s*import\("\.\/features\/auth\/SignupView"\)/u,
  "Signup and login presentation must stay behind a lazy application boundary."
);
assert.match(
  appSource,
  /const loadSkyDetailArticle = \(\) =>\s*import\("\.\/features\/sky\/SkyDetailArticle"\)\.then\(module => \{\s*if \(module\) loadedSkyDetailArticle = module\.SkyDetailArticle;\s*return module;\s*\}\);[\s\S]*const LazySkyDetailArticle = lazy\(/u,
  "Sky detail presentation must retain guarded dynamic loading and its lazy fallback."
);
assert.doesNotMatch(
  appSource,
  /import\s+(?!type\b)[^;]+from\s+["']\.\/features\/sky\/SkyDetailArticle["']/u,
  "Sky detail presentation must not become an eager runtime import."
);
assert.doesNotMatch(
  appSource,
  /className=["'][^"']*\b(?:sky-detail-article|article-related-aspects)\b/u,
  "Sky detail article markup must remain in its deferred presentation module."
);
assert.match(
  appSource,
  /function SkyDetailArticle\([\s\S]*?const \[Article\] = useState\(\(\) => loadedSkyDetailArticle \?\? LazySkyDetailArticle\);\s*return <Article \{\.\.\.props\} \/>;/u,
  "A mounted Sky reader must keep its resolved-or-lazy component selection stable."
);
assert.match(
  skyDetailArticleSource,
  /export function SkyDetailArticle[\s\S]*article-related-aspects/u,
  "The deferred Sky detail module must retain article and related-aspect presentation."
);
assert.doesNotMatch(
  appSource,
  /function SignupView|signInWithEmail|signUpWithEmail|isPhoneAuthEnabled/u,
  "Signup forms and authentication provider code must not remain in the startup App module."
);
assert.match(
  signupViewSource,
  /export function SignupView[\s\S]*signInWithEmail[\s\S]*signUpWithEmail[\s\S]*Continue with Google/u,
  "The lazy signup module must retain email and provider authentication behavior."
);
assert.match(
  friendsLoaderSource,
  /loadFriendsExperience = \(\) => Promise\.all\(\[\s*import\("\.\.\/\.\.\/routes\/FriendsRoute"\),\s*loadManualChartsPanel\(\),\s*import\("\.\/FriendsWorkspaceShell"\)/u,
  "Friends route, controller and list shell must download in parallel behind Friends intent."
);
assert.match(
  mainSource,
  /friendRoutePromise\.then\(\(\) => \{\s*if \(!isFriendsHref\(window.location.href\)\) return;\s*return preloadFriendsExperience\(\);/u,
  "Direct Friends navigation must preload without waiting for App evaluation."
);
assert.match(appSource, /loadFriendsExperience\(\)\.then\(\(\[module\]\) =>/, "React must reuse the entry point's lazy loader.");
for (const component of ["PortalTopbar", "PortalSiteMenu"]) {
  const source = fs.readFileSync(path.join(repoRoot, `apps/web/src/components/${component}.tsx`), "utf8");
  assert.match(source, /onPointerEnter=\{preloadFriends\}/u, `${component} must preload Friends on pointer intent.`);
  assert.match(source, /onFocus=\{preloadFriends\}/u, `${component} must preload Friends for keyboard users.`);
}
assert.equal(appSource.match(/preloadFriends=\{preloadFriendsExperience\}/gu)?.length, 2);
assert.match(mainSource, /<PreparedSkyEntry[^>]*preloadFriends=\{preloadFriendsExperience\}/u);
const preparedSkySource = fs.readFileSync(path.join(repoRoot, "apps/web/src/PreparedSkyEntry.tsx"), "utf8");
assert.equal(preparedSkySource.match(/preloadFriends=\{preloadFriends\}/gu)?.length, 2);
assert.doesNotMatch(
  appSource,
  /function (?:apiSubjectFromManualChart|buildFriendChartListItems|buildRelationshipComparisonOptions|groupFriendNatalAspects|isSocialBigThreeRow|manualChartBigThree|manualChartSubtitle|planetPositionFromSocialRow)/u,
  "Friends-only chart normalization and view-model assembly must not remain embedded in the startup App module."
);
assert.match(
  friendChartModelSource,
  /export function isSocialBigThreeRow[\s\S]*export function planetPositionFromSocialRow[\s\S]*export function manualChartSubtitle[\s\S]*export function manualChartBigThree[\s\S]*export function buildFriendChartListItems[\s\S]*export function buildRelationshipComparisonOptions[\s\S]*export function apiSubjectFromManualChart[\s\S]*export function groupFriendNatalAspects/u,
  "The Friends chart model must own placement normalization, chart-list and comparison view models, API subjects, and natal aspect grouping."
);
assert.doesNotMatch(
  appSource,
  /function (?:apiSettingsFromChartSettings|apiSubjectFromUserChart|validChartBirthDate|validChartBirthTime)/u,
  "Shared chart validation and API subject mapping must not remain embedded in the startup App module."
);
assert.match(
  chartProfileSource,
  /export function validChartBirthDate[\s\S]*export function validChartBirthTime[\s\S]*export function apiSettingsFromChartSettings[\s\S]*export function apiSubjectFromUserChart/u,
  "The chart-profile service must own reusable birth-data validation and API subject mapping."
);
assert.doesNotMatch(
  appSource,
  /function compactCityLabel/u,
  "Reusable location-label formatting must not remain embedded in the startup App module."
);
assert.match(
  locationLabelsSource,
  /export function compactCityLabel/u,
  "The location-label utility must own compact city formatting."
);

console.log("App startup performance contracts passed.");
