#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const bundleFile = path.join(os.tmpdir(), "tldrastro-deferred-fallback-runtime.mjs");

await build({
  absWorkingDir: repoRoot,
  bundle: true,
  format: "esm",
  logLevel: "silent",
  outfile: bundleFile,
  platform: "node",
  stdin: {
    loader: "tsx",
    resolveDir: repoRoot,
    contents: `
      export {
        fallbackArchitectureV3BundledManifestSummary,
        fallbackRendererV3,
        fallbackV3DignityLine,
        fallbackV3PlacementSentence,
        isDeferredFallbackArchitectureV3BundleLoaded,
        isCalendarFallbackArchitectureV3BundleLoaded,
        loadCalendarFallbackArchitectureV3Bundle,
        loadSkyPlacementFallbackArchitectureV3Bundle,
        isEmptyHouseFallbackArchitectureV3BundleLoaded,
        isRelationshipFallbackArchitectureV3BundleLoaded,
        installFallbackArchitectureV3Bundle,
        loadFallbackArchitectureV3BundledManifest,
        loadDeferredFallbackArchitectureV3Bundle,
        loadEmptyHouseFallbackArchitectureV3Bundle,
        loadRelationshipFallbackArchitectureV3Bundle,
        transitSynastryFallbackRendererV3
      } from "./apps/web/src/content/fallbackArchitectureV3Runtime.ts";
    `
  }
});

const runtime = await import(`${pathToFileURL(bundleFile).href}?t=${Date.now()}`);
const skyCoreRows = JSON.parse(fs.readFileSync(
  path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3/bundled-sky-core-rows-v3.json"),
  "utf8"
));
const skyCoreKeys = new Set(skyCoreRows.hookRows.map((row) => row.contentKey));
const skyFacts = {
  a: "venus",
  b: "saturn",
  aspect: "square",
  aSign: "aries",
  bSign: "cancer"
};
const transitFacts = {
  transiting: "pluto",
  natal: "chiron",
  aspect: "square",
  window: "Until Jul 23, 2026"
};
assert.throws(() => runtime.transitSynastryFallbackRendererV3.renderSkyAspectCard(skyFacts), /SOURCE_GAP/u,
  "Article-only aspect sources stay outside the initial placement-list transport.");
const skyPlacementFacts = {
  planet: "sun",
  sign: "leo",
  events: [],
  asOfDate: "2026-08-01",
  entryDate: "July 22, 2026",
  exitDate: "August 23, 2026"
};
const dignityBefore = runtime.fallbackV3DignityLine("fall", "moon", "you");
const placementBefore = runtime.fallbackV3PlacementSentence("moon", "scorpio", "they");
const bundledKeyCount = runtime.fallbackArchitectureV3BundledManifestSummary.keyCount;

assert.ok(bundledKeyCount > 0, "The bundled fallback summary must report its generated key count.");
assert.equal((await runtime.loadFallbackArchitectureV3BundledManifest()).keys.length, bundledKeyCount);
assert.equal(runtime.isDeferredFallbackArchitectureV3BundleLoaded(), false);
assert.equal(runtime.isEmptyHouseFallbackArchitectureV3BundleLoaded(), false);
assert.equal(runtime.isRelationshipFallbackArchitectureV3BundleLoaded(), false);
assert.throws(
  () => runtime.transitSynastryFallbackRendererV3.renderSkyPlacement(skyPlacementFacts),
  /SOURCE_GAP/u,
  "Sky Placement must wait for its canonical package instead of rendering an eager thin article."
);
assert.ok(dignityBefore, "Sky dignity copy must remain in the eager core.");
assert.equal(placementBefore, "", "Natal and friend placement prose must remain deferred.");
assert.ok(
  [...skyCoreKeys].some((key) => key.startsWith("fallback-hook/sky-event/"))
    && [...skyCoreKeys].some((key) => key.startsWith("fallback-hook/transit-effect-hard/"))
    && [...skyCoreKeys].some((key) => key.startsWith("fallback-hook/transit-retro/"))
    && [...skyCoreKeys].some((key) => key.startsWith("fallback-hook/dignity-line/")),
  "The eager source slice must retain every generic dependency used by Sky."
);
assert.ok(
  ![...skyCoreKeys].some((key) => key.startsWith("fallback-hook/synastry-pair/"))
    && ![...skyCoreKeys].some((key) => key.startsWith("fallback-hook/placement-sentence/")),
  "Natal and relationship base rows must not remain in the eager Sky source slice."
);
assert.throws(
  () => runtime.transitSynastryFallbackRendererV3.renderTransitAspect(transitFacts),
  /SOURCE_GAP/u,
  "Personal-transit rendering must remain unavailable until its domain bundle loads."
);
assert.throws(
  () => runtime.fallbackRendererV3.renderNatalEmptyHouse({
    house: 1,
    sign: "pisces",
    rulerHouse: 12,
    rulerSystem: "modern",
    voice: "Friend"
  }),
  /SOURCE_GAP/u,
  "Empty-house V14 copy must remain unavailable until its dedicated bundle loads."
);

// Calendar needs complete collective Moon/season copy, not the natal and
// personal-transit corpus. Compare every phase/sign and weekly variant with
// the fully installed runtime, including deliberately unavailable passages.
assert.equal(runtime.isCalendarFallbackArchitectureV3BundleLoaded(), false);
assert.equal(await runtime.loadCalendarFallbackArchitectureV3Bundle(), true);
await runtime.loadSkyPlacementFallbackArchitectureV3Bundle(false);
const skyBefore = runtime.transitSynastryFallbackRendererV3.renderSkyAspectCard(skyFacts);
const skySeasonBefore = runtime.transitSynastryFallbackRendererV3.renderSkySeason({ sign: "leo", events: [] });
const skyLunationBefore = runtime.transitSynastryFallbackRendererV3.renderSkyLunation({
  kind: "new-moon",
  sign: "leo",
  dateLine: "August 12, 2026",
  events: []
});
assert.ok(skyBefore.body, "Approved specific Sky aspect copy must be available before the transit bundle loads.");
assert.ok(skySeasonBefore.body && skyLunationBefore.body);

assert.equal(runtime.isCalendarFallbackArchitectureV3BundleLoaded(), true);
assert.equal(runtime.isDeferredFallbackArchitectureV3BundleLoaded(), false);
assert.equal(runtime.fallbackV3PlacementSentence("moon", "scorpio", "they"), "");
const signs = ["aries", "taurus", "gemini", "cancer", "leo", "virgo", "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces"];
const calendarCases = signs.flatMap(sign => [
  ...["new-moon", "waxing-crescent", "first-quarter", "waxing-gibbous", "full-moon", "disseminating", "last-quarter", "balsamic"].map(phase => ["renderCalendarPhase", { phase, sign }]),
  ...[1, 2, 3, 4].map(variant => ["renderWeeklyMoon", { sign, variant }]),
  ...signs.map(nextSign => ["renderVoidOfCourse", { sign, nextSign, nextMoonSignEntryTime: "3:29 PM" }]),
  ...["sun", "moon", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto", "chiron", "north-node", "south-node"].map(planet => ["renderSkyPlacement", { ...skyPlacementFacts, planet, sign, surface: "calendar" }]),
  ...["mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune", "pluto", "chiron"].map(planet => ["renderTransitRetro", { planet, sign, format: "card", window: "fixture window" }]),
  ...["new-moon", "full-moon"].map(kind => ["renderLunationMacro", { kind, sign, dateLine: "fixture date" }])
]);
function calendarResults() {
  return calendarCases.map(([method, facts]) => {
    try { return runtime.transitSynastryFallbackRendererV3[method](facts); }
    catch (error) { assert.match(error.message, /SOURCE_GAP/); return { sourceGap: error.message }; }
  });
}
const voidFacts = { sign: "aries", nextSign: "taurus", nextMoonSignEntryTime: "3:29 PM" };
const voidReading = () => runtime.transitSynastryFallbackRendererV3.renderVoidOfCourse(voidFacts).body;
const installVoidTemplate = body_you => runtime.installFallbackArchitectureV3Bundle({
  transitLib: { authoredCards: [] }, templatesFile: { templates: [] },
  rowsFile: { vocabularyRows: [], hookRows: [{ contentKey: "fallback-hook/moon-void", review_status: "approved", body_you }] }
});
assert.equal(voidReading(), "Moon in VOC until it enters Taurus at 3:29 PM.");
installVoidTemplate("Legacy {{signTitle}} to {{nextSignTitle}}.");
assert.equal(voidReading(), "Moon in VOC until it enters Taurus at 3:29 PM.");
installVoidTemplate("Fixture {{nextSignTitle}} at {{nextMoonSignEntryTime}}.");
assert.equal(voidReading(), "Fixture Taurus at 3:29 PM.");
runtime.installFallbackArchitectureV3Bundle(null);
const calendarBefore = calendarResults();
assert.ok(calendarBefore.filter(result => result.body).length > 300, "Exercise complete rendered prose, not only source gaps");

assert.equal(await runtime.loadDeferredFallbackArchitectureV3Bundle(), true);
assert.deepEqual(calendarResults(), calendarBefore, "Calendar-only and full packages must preserve every field and complete passage");
console.log(`Calendar partition parity passed: ${calendarCases.length} complete-field comparisons.`);
assert.equal(await runtime.loadCalendarFallbackArchitectureV3Bundle(), false);
assert.equal(runtime.isDeferredFallbackArchitectureV3BundleLoaded(), true);
assert.equal(runtime.isEmptyHouseFallbackArchitectureV3BundleLoaded(), false);
assert.throws(
  () => runtime.fallbackRendererV3.renderNatalEmptyHouse({
    house: 1,
    sign: "pisces",
    rulerHouse: 12,
    rulerSystem: "modern",
    voice: "Friend"
  }),
  /SOURCE_GAP/u,
  "The transit/natal deferred bundle must not duplicate the empty-house corpus."
);

assert.equal(await runtime.loadEmptyHouseFallbackArchitectureV3Bundle(), true);
assert.equal(runtime.isEmptyHouseFallbackArchitectureV3BundleLoaded(), true);
const emptyHouseAfter = runtime.fallbackRendererV3.renderNatalEmptyHouse({
  house: 1,
  sign: "pisces",
  rulerHouse: 12,
  rulerSystem: "modern",
  voice: "Friend"
});
assert.equal(emptyHouseAfter.parts.length, 2);
assert.match(emptyHouseAfter.parts[0], /highly responsive to the atmosphere around them/u);
assert.match(emptyHouseAfter.parts[1], /Intuition, dreams, and solitude can become an enormous private world/u);
assert.deepEqual(emptyHouseAfter.sourceKeys, [
  "fallback-hook/empty-house/base/1",
  "fallback-hook/empty-house/sign/1/pisces",
  "fallback-hook/empty-house/rising-ruler/pisces/neptune/12"
]);
assert.equal(await runtime.loadEmptyHouseFallbackArchitectureV3Bundle(), false);

const skyAfter = runtime.transitSynastryFallbackRendererV3.renderSkyAspectCard(skyFacts);
const skySeasonAfter = runtime.transitSynastryFallbackRendererV3.renderSkySeason({ sign: "leo", events: [] });
const skyLunationAfter = runtime.transitSynastryFallbackRendererV3.renderSkyLunation({
  kind: "new-moon",
  sign: "leo",
  dateLine: "August 12, 2026",
  events: []
});
const transitAfter = runtime.transitSynastryFallbackRendererV3.renderTransitAspect(transitFacts);

assert.deepEqual(
  {
    body: skyAfter.body,
    contentKey: skyAfter.contentKey,
    headline: skyAfter.headline,
    templateKey: skyAfter.templateKey
  },
  {
    body: skyBefore.body,
    contentKey: skyBefore.contentKey,
    headline: skyBefore.headline,
    templateKey: skyBefore.templateKey
  },
  "Installing transit content must not change the approved Sky fallback result."
);
assert.deepEqual(skySeasonAfter, skySeasonBefore, "Deferred rows must not change Sky season copy.");
assert.deepEqual(skyLunationAfter, skyLunationBefore, "Deferred rows must not change Sky lunation copy.");
assert.equal(runtime.fallbackV3DignityLine("fall", "moon", "you"), dignityBefore);
assert.match(
  runtime.fallbackV3PlacementSentence("moon", "scorpio", "they"),
  /guard up until they know where they stand/u,
  "Friend placement prose must become available after its domain bundle loads."
);
assert.equal(transitAfter.contentKey, "authored/transit-aspect/pluto/chiron/square");
assert.throws(
  () => runtime.transitSynastryFallbackRendererV3.renderCompat({
    planet: "moon",
    signA: "aries",
    signB: "taurus",
    otherName: "Alex"
  }),
  /SOURCE_GAP/u,
  "Compatibility hooks must remain unavailable until the relationship package loads."
);
assert.equal(await runtime.loadDeferredFallbackArchitectureV3Bundle(), false);

// A hydrated CMS core is only an override layer; it need not contain any
// relationship rows. It must not suppress the lazy relationship package.
runtime.installFallbackArchitectureV3Bundle({
  transitLib: { authoredCards: [] },
  templatesFile: { templates: [] },
  rowsFile: { hookRows: [], vocabularyRows: [] }
});
assert.equal(runtime.isRelationshipFallbackArchitectureV3BundleLoaded(), false,
  "A partial CMS core must not claim the relationship package is ready.");

assert.equal(await runtime.loadRelationshipFallbackArchitectureV3Bundle(), true);
assert.equal(runtime.isRelationshipFallbackArchitectureV3BundleLoaded(), true);
const compatibilityAfter = runtime.transitSynastryFallbackRendererV3.renderCompat({
  planet: "moon",
  signA: "aries",
  signB: "taurus",
  otherName: "Alex"
});
assert.equal(compatibilityAfter.contentKey, "authored/compat-deep/moon/aries/taurus");
assert.ok(compatibilityAfter.body.includes("Alex"));
assert.equal(await runtime.loadRelationshipFallbackArchitectureV3Bundle(), false);

const synastry = runtime.transitSynastryFallbackRendererV3.renderSynastryAspect({
  planetA: "moon", planetB: "neptune", aspect: "sextile", otherName: "Alex",
  romanticAllowed: false
});
assert.equal(synastry.contentKey, "fallback-hook/synastry-pair/moon/neptune/soft");
assert.ok(synastry.body.includes("Alex often knows when you need gentleness"),
  "Approved Synastry copy remains available after a partial CMS core loads first.");

console.log("Deferred fallback runtime parity passed.");
