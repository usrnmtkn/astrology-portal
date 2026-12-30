#!/usr/bin/env node
import { assertFinalSkyCopy } from "../packages/astro-knowledge/scripts/collective-sky-copy.js";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const transitDirectory = path.join(repoRoot, "packages/astro-knowledge/data/transits");
const bundleFile = path.join(os.tmpdir(), "tldrastro-calendar-exact-sky-aspect-routing.bundle.mjs");
const registryBundleFile = path.join(os.tmpdir(), "tldrastro-approved-exact-sky-aspect-registry.bundle.mjs");
const readJson = (filePath) => JSON.parse(fs.readFileSync(filePath, "utf8"));
const canonicalPayloadRelative = process.env.SKY_CALENDAR_OWNER_PAYLOADS_PATH
  ?? "packages/astro-knowledge/review/calendar-collective-pressure-pass-2026-09-07/current-owner-payloads.json";
const canonicalPayloadPath = path.resolve(repoRoot, canonicalPayloadRelative);
if (!canonicalPayloadPath.startsWith(`${repoRoot}${path.sep}`)) {
  throw new Error("SKY_CALENDAR_OWNER_PAYLOADS_PATH must resolve inside the repository.");
}
const ownerRewrites = readJson(canonicalPayloadPath);
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const expectedExactCount = ownerRewrites.rowCount;
const documentedExactUniverse = 454;

assert.ok(Number.isInteger(expectedExactCount) && expectedExactCount > 0, "The current exact owner payload projection must declare a positive row count.");
assert.equal(Object.keys(ownerRewrites.payloads ?? {}).length, expectedExactCount, "The current exact owner payload map changed.");
const currentSetHashInput = Object.entries(ownerRewrites.payloads)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([contentKey, entry]) => ({ contentKey, payloadSha256: entry.sha256 }));
assert.equal(
  sha256(JSON.stringify(currentSetHashInput)),
  ownerRewrites.payloadSetSha256,
  "The current exact owner payload-set hash drifted."
);

const allExactRecords = fs.readdirSync(transitDirectory)
  .filter((name) => name.endsWith(".json"))
  .map((name) => readJson(path.join(transitDirectory, name)))
  .filter((record) => (
    ["APPROVED", "LIVE"].includes(record.status)
    && typeof record.readerCopy?.body === "string"
    && record.readerCopy.body.trim()
  ));
const southNodePoleRecords = allExactRecords.filter((record) => record.other === "south-node");
const canonicalEventRecords = allExactRecords.filter((record) => record.other !== "south-node");
const projectionKeys = new Set(Object.keys(ownerRewrites.payloads ?? {}));
const exactRecords = canonicalEventRecords.filter((record) => (
  projectionKeys.has(`sky.${record.transiting}.${record.aspect}.${record.other}`)
));

assert.equal(exactRecords.length, expectedExactCount, "The selected exact owner projection is not fully represented in the runtime corpus.");
if (southNodePoleRecords.length > 0) {
  assert.equal(
    southNodePoleRecords.length,
    60,
    "Each of the 60 node contacts must retain its independently addressable South Node key."
  );
}

for (const [key, entry] of Object.entries(ownerRewrites.payloads)) {
  const payloadHash = sha256(JSON.stringify(entry.payload));
  assert.equal(payloadHash, entry.sha256, `${key}: approved payload hash drifted.`);
}

// The September 20 replacement supersedes one member of the historical
// projection. Preserve that projection's integrity checks and verify the exact
// replacement independently, as the collective-release contract already does.
const laterRewrite = readJson(path.join(repoRoot,
  "packages/astro-knowledge/review/sky-calendar-moon-sextile-lilith-2026-09-20/owner-authorization.json"));
assert.equal(laterRewrite.authority, "owner");
assert.equal(laterRewrite.decision, "approve");
assert.equal(laterRewrite.contentKey, "sky.aspect.moon.sextile.lilith");
assert.equal(laterRewrite.legacyProjectionKey, "sky.moon.sextile.lilith");
assert.equal(laterRewrite.payload.body, laterRewrite.ownerExactCopy);
assert.equal(sha256(laterRewrite.payload.summary), laterRewrite.summarySha256);
assert.equal(sha256(laterRewrite.payload.body), laterRewrite.bodySha256);
assert.equal(sha256(JSON.stringify(laterRewrite.payload)), laterRewrite.payloadSha256);
if (ownerRewrites.payloads[laterRewrite.legacyProjectionKey]) {
  assert.deepEqual(ownerRewrites.payloads[laterRewrite.legacyProjectionKey].payload, {
    summary: laterRewrite.supersedes.summary,
    body: laterRewrite.supersedes.body,
  }, "The replacement must supersede this exact historical payload.");
}

await build({
  bundle: true,
  define: { "import.meta.env": "{}" },
  stdin: {resolveDir:repoRoot,loader:"tsx",contents:`
    export {normalizeCalendarEventSurface, liveCalendarEventContent} from './apps/web/src/features/calendar/LunarCalendar';
    export {installContentPublications} from './apps/web/src/content/contentPublicationState';
    export {loadCalendarFallbackArchitectureV3Bundle} from './apps/web/src/content/fallbackArchitectureV3Runtime';
  `},
  format: "esm",
  loader: { ".css": "empty" },
  logLevel: "silent",
  outfile: bundleFile,
  platform: "node"
});

await build({
  bundle: true,
  define: { "import.meta.env": "{}" },
  entryPoints: [path.join(repoRoot, "apps/web/src/content/skyRegistry.ts")],
  format: "esm",
  logLevel: "silent",
  outfile: registryBundleFile,
  platform: "node"
});

const { normalizeCalendarEventSurface, liveCalendarEventContent, installContentPublications, loadCalendarFallbackArchitectureV3Bundle } = await import(
  `${pathToFileURL(bundleFile).href}?t=${Date.now()}`
);
await loadCalendarFallbackArchitectureV3Bundle();
const { approvedExactSkyAspectCopy: exactLookup, resolveSkyAspectReading } = await import(
  `${pathToFileURL(registryBundleFile).href}?t=${Date.now()}`
);

function aspectEvent({ first, second, aspect, fromSign, toSign, id }) {
  return {
    id: id ?? `${first}-${aspect}-${second}`.toLowerCase(),
    type: "aspect",
    title: `${first} ${aspect} ${second}`,
    startsAt: "2026-08-11T12:00:00.000Z",
    dateKey: "2026-08-11",
    planets: [first, second],
    aspect,
    fromSign,
    toSign
  };
}

let routedDirections = 0;

for (const record of exactRecords) {
  const contentKey = `sky.${record.transiting}.${record.aspect}.${record.other}`;
  const approvedPayload = contentKey === laterRewrite.legacyProjectionKey
    ? laterRewrite.payload
    : ownerRewrites.payloads[contentKey]?.payload;
  assert.ok(approvedPayload, `${contentKey}: missing current owner-approved payload.`);
  assertFinalSkyCopy(record, approvedPayload);
  for (const [first, second] of [
    [record.transiting, record.other],
    [record.other, record.transiting]
  ]) {
    const needsFactSlots = record.readerCopy.body.includes("{{")
      || record.readerCopy.calendarLeadIn === "date-placements-collective-level";
    const normalized = normalizeCalendarEventSurface(
      aspectEvent({
        first,
        second,
        aspect: record.aspect,
        fromSign: needsFactSlots ? "Aries" : undefined,
        toSign: needsFactSlots ? "Taurus" : undefined
      }),
      null,
      "On Tuesday, August 11",
      null,
      exactLookup
    );
    const selected = normalized.sections[0];
    const registryCopy = exactLookup(first, record.aspect, second);

    assert.equal(registryCopy?.sourceId, record.id, `${record.id} (${first} first) was absent from the shared registry.`);
    assert.equal(registryCopy?.body, record.readerCopy.body, `${record.id} (${first} first) registry body drifted.`);
    assert.ok(selected, `${record.id} (${first} first) returned no Calendar copy.`);
    assert.equal(
      selected.tier,
      "approved-exact-sky-aspect-v1",
      `${record.id} (${first} first) bypassed approved exact copy for ${selected.tier}.`
    );
    assert.ok(
      selected.sourceKeys.includes(`packages/astro-knowledge/data/transits/${record.id}.json`),
      `${record.id} (${first} first) lost exact-source provenance.`
    );
    if (record.other === "north-node" && southNodePoleRecords.length === 60) {
      assert.equal(selected.body, record.readerCopy.body, record.id + ": the shared node reading must appear once.");
      assert.ok(
        selected.sourceKeys.some((key) => key.endsWith("-south-node.json")),
        `${record.id}: South Node exact-source provenance missing from dual-pole Calendar copy.`
      );
    }
    routedDirections += 1;
  }
}

assert.equal(routedDirections, expectedExactCount * 2, "Every row in the selected exact owner projection must route in both planet orders.");

const screenshotCases = [
  {
    event: aspectEvent({
      first: "Venus",
      second: "Uranus",
      aspect: "trine",
      fromSign: "Libra",
      toSign: "Gemini",
      id: "screenshot-venus-trine-uranus"
    }),
    ownerKey: "sky.venus.trine.uranus",
    sourceId: "venus-trine-uranus"
  },
  {
    event: aspectEvent({
      first: "Mercury",
      second: "Neptune",
      aspect: "trine",
      fromSign: "Leo",
      toSign: "Aries",
      id: "screenshot-mercury-trine-neptune"
    }),
    ownerKey: "sky.mercury.trine.neptune",
    sourceId: "mercury-trine-neptune"
  },
  {
    event: aspectEvent({
      first: "Saturn",
      second: "Lilith",
      aspect: "square",
      fromSign: "Aries",
      toSign: "Capricorn",
      id: "owner-saturn-square-lilith"
    }),
    ownerKey: "sky.saturn.square.lilith",
    sourceId: "saturn-square-lilith"
  },
  ...(ownerRewrites.payloads["sky.sun.trine.lilith"] ? [{
    event: aspectEvent({
      first: "Sun",
      second: "Lilith",
      aspect: "trine",
      fromSign: "Virgo",
      toSign: "Capricorn",
      id: "owner-sun-trine-lilith"
    }),
    ownerKey: "sky.sun.trine.lilith",
    sourceId: "sun-trine-lilith"
  }] : []),
  ...(ownerRewrites.payloads["sky.sun.trine.north-node"] ? [{
    event: aspectEvent({
      first: "Sun",
      second: "North Node",
      aspect: "trine",
      fromSign: "Virgo",
      toSign: "Capricorn",
      id: "owner-sun-trine-north-node"
    }),
    ownerKey: "sky.sun.trine.north-node",
    sourceId: "sun-trine-north-node"
  }] : [])
].filter(({ ownerKey }) => ownerRewrites.payloads[ownerKey]);

for (const { event, ownerKey, sourceId } of screenshotCases) {
  const record = exactRecords.find(({ id }) => id === sourceId);
  assert.ok(record, `${sourceId}: screenshot regression record is outside the selected projection.`);
  const ownerText = assertFinalSkyCopy(record).body;
  const normalized = normalizeCalendarEventSurface(
    event,
    null,
    "On Tuesday, August 11",
    null,
    exactLookup
  );
  const selected = normalized.sections[0];

  assert.equal(selected?.tier, "approved-exact-sky-aspect-v1");
  assert.equal(selected?.body, ownerText, ownerKey + ": the complete owner reading must appear once.");
  assert.doesNotMatch(selected?.body ?? "", /untamed side|soften at the edges/iu);

  assert.equal(record.readerCopy.body, ownerText, `${ownerKey}: stored body must be byte-identical to owner text.`);
  assert.equal(Object.hasOwn(record.readerCopy, "calendarLeadIn"), false, `${ownerKey}: obsolete lead-in metadata remains.`);
}

const exactBeforeSignSpecific = normalizeCalendarEventSurface(
  aspectEvent({
    first: "Venus",
    second: "Saturn",
    aspect: "square",
    fromSign: "Aries",
    toSign: "Cancer",
    id: "precedence-exact-over-sign-specific"
  }),
  {
    body: "Generated copy must not outrank exact owner-approved copy.",
    contentKey: "generated/precedence-test",
    headline: "Generated precedence test"
  },
  "On Tuesday, August 11",
  null,
  exactLookup
);

assert.equal(exactBeforeSignSpecific.sections[0]?.tier, "approved-exact-sky-aspect-v1");
assert.equal(
  exactBeforeSignSpecific.sections[0]?.body,
  exactLookup("Venus", "square", "Saturn")?.body,
  "Legacy sign-specific copy must not replace an available owner-approved exact aspect body."
);

const phrasebookBeforeGenerated = normalizeCalendarEventSurface(
  aspectEvent({ first: "Sun", second: "Moon", aspect: "trine", id: "precedence-phrasebook-over-generated" }),
  {
    body: "Generated copy must not outrank reviewed pair copy.",
    contentKey: "generated/precedence-test",
    headline: "Generated precedence test"
  },
  "On Tuesday, August 11",
  null,
  null
);

assert.equal(phrasebookBeforeGenerated.sections[0]?.tier, "reviewed-sky-aspect-phrasebook-v1");
assert.equal(exactLookup("Saturn", "square", "Lilith")?.sourceId, "saturn-square-lilith");

console.log("Calendar exact Sky-aspect routing parity passed", {
  selectedProjectionRecords: exactRecords.length,
  canonicalRuntimeRecords: canonicalEventRecords.length,
  poleSpecificSouthNodeContentRecords: southNodePoleRecords.length,
  routedDirections,
  screenshotRegressions: screenshotCases.length,
  historicalSixAspectDifference: documentedExactUniverse - canonicalEventRecords.length,
  remainingMajorGaps: expectedExactCount - exactRecords.length
});

const { buildRows } = await import("./seed-published-calendar-aspect-content-studio.mjs");
// Evaluate the complete baseline, including the mirrored South Node requests
// that do not generate separate Calendar events. Exercise both lookup paths.
const seed = buildRows();
const studio = new Map(seed.map(row => [row.content_key, {
  ...row, contentKey: row.content_key, sourceSnapshot: row.source_snapshot
}]));
assert.equal(studio.size, 439);
assert.equal(allExactRecords.length, 439);
const passages = new Set();
let directions = 0;
for (const row of allExactRecords) {
  const copy = assertFinalSkyCopy(row);
  passages.add(copy.body);
  for (const [first, second] of [[row.transiting, row.other], [row.other, row.transiting]]) {
    const context = { first, second, aspect: row.aspect, firstSign: "Aries", secondSign: "Libra",
      dateLine: "", exactLookup, publications: new Map() };
    const bundled = resolveSkyAspectReading({ ...context, generatedContent: new Map() });
    const hydrated = resolveSkyAspectReading({ ...context, generatedContent: studio });
    assert.equal(bundled?.tier, "approved-exact-sky-aspect-v1");
    assert.equal(hydrated?.tier, "content-studio-exact-sky-aspect-v1");
    assert.equal(bundled.body, copy.body, row.id + ": registry changed the approved passage");
    assert.equal(hydrated.body, copy.body, row.id + ": Studio changed the approved passage");
    directions++;
  }
}
assert.equal(passages.size, 379);
assert.equal(directions, 878);
console.log("Verified 379 complete passages across 439 records and both orders in the knowledge base and Studio catalog.");
const nodeRows = seed.filter((row) => ["sky.aspect.north-node.square.mars", "sky.aspect.south-node.square.mars"].includes(row.content_key));
const nodeMap = new Map(nodeRows.map((row) => [row.content_key, { ...row, contentKey: row.content_key, sourceSnapshot: row.source_snapshot }]));
const paired = normalizeCalendarEventSurface(
  aspectEvent({ first: "Mars", second: "North Node", aspect: "square", fromSign: "Cancer", toSign: "Aries" }),
  nodeMap.get("sky.aspect.north-node.square.mars"), "Today", null, exactLookup, null, nodeMap
);
for (const row of nodeRows) assert.equal(paired.sections[0].body, row.body, `${row.content_key}: Calendar must retain both edited node poles after hydration`);

// The final PA-092 master must win even for the negative-angle Scorpio/Leo
// contact. Earlier coverage used only the opposite zodiac rotation.
const masterKey = "sky.aspect.mercury.square.mars";
const signedKey = "sky-card/mercury/scorpio/square/mars/leo";
const master = { id: "fixture-pa092-master", contentKey: masterKey, body: "Synthetic master opening.\n\nComplete synthetic final sentence.",
  status: "LIVE", updatedAt: "2026-11-20T12:00:00Z", targetDate: null, sections: null,
  sourceSnapshot: { contentStudioExactAspect: true, exactSkyAspectIdentity: { a: "mercury", b: "mars", aspect: "square" } } };
const signed = { ...master, id: "fixture-signed", contentKey: signedKey, body: "Separate signed reading stays stored unchanged.",
  eventType: "calendar-aspect-owner-approved-revision", sourceSnapshot: { review_status: "approved", owner_approved: true, serving_enabled: true,
    calendarAspectPublication: { schema: "content-studio-calendar-publication/v1", contentKey: signedKey } } };
const contentMap = new Map([master, signed].map(row => [row.contentKey, row]));
const publication = (row, revision = 1, state = "live") => ({ content_key: row.contentKey, state, revision,
  row_id: row.id, row_updated_at: row.updatedAt, updated_at: row.updatedAt });
installContentPublications([publication(master), publication(signed)]);
for (const reverse of [false, true]) for (const fromMotion of ["direct", "retrograde"]) for (const toMotion of ["direct", "retrograde"]) {
  const event = { ...aspectEvent({ first: reverse ? "Mars" : "Mercury", second: reverse ? "Mercury" : "Mars", aspect: "square",
    fromSign: reverse ? "Leo" : "Scorpio", toSign: reverse ? "Scorpio" : "Leo" }), fromMotion, toMotion };
  const selected = liveCalendarEventContent(contentMap, event);
  assert.equal(selected, master, "PA-092 must select the master without modifying either stored reading.");
  const surface = normalizeCalendarEventSurface(event, selected, "Today", null, exactLookup, null, contentMap);
  assert.equal(surface.sections[0]?.body, master.body);
  assert.deepEqual(surface.sections[0]?.sourceKeys, [masterKey]);
  for (const invalid of [null, { ...master, updatedAt: "2026-11-19T12:00:00Z" }, { ...master, sourceSnapshot: {} }]) {
    const unavailable = new Map(contentMap);
    if (invalid) unavailable.set(masterKey, invalid); else unavailable.delete(masterKey);
    assert.equal(liveCalendarEventContent(unavailable, event), null);
    assert.equal(normalizeCalendarEventSurface(event, signed, "Today", null, exactLookup, null, unavailable).status, "not-servable",
      "Missing, stale or invalid pinned masters must not revive the earlier signed reading.");
  }
}
const event = aspectEvent({ first: "Mercury", second: "Mars", aspect: "square", fromSign: "Scorpio", toSign: "Leo" });
installContentPublications([publication(master, 2, "retired")]);
assert.equal(liveCalendarEventContent(contentMap, event), null);
assert.equal(normalizeCalendarEventSurface(event, signed, "Today", null, exactLookup, null, contentMap).status, "not-servable");
installContentPublications([{ ...publication(master, 3), row_id: null, row_updated_at: null }]);
assert.equal(liveCalendarEventContent(contentMap, event)?.body, signed.body, "Explicit baseline restoration retains its existing lifecycle meaning.");
const otherKey = "sky-card/moon/aquarius/sextile/neptune/aries";
const other = { ...signed, contentKey: otherKey, sourceSnapshot: { ...signed.sourceSnapshot,
  calendarAspectPublication: { schema: "content-studio-calendar-publication/v1", contentKey: otherKey } } };
const otherMap = new Map([[otherKey, other]]);
const otherEvent = aspectEvent({ first: "Moon", second: "Neptune", aspect: "sextile", fromSign: "Aquarius", toSign: "Aries" });
assert.equal(liveCalendarEventContent(otherMap, otherEvent)?.body, other.body);
assert.equal(normalizeCalendarEventSurface(otherEvent, other, "Today", null, exactLookup, null, otherMap).sections[0]?.body, other.body);
console.log("PA-092 master precedence, lifecycle and unrelated publication retention passed");
