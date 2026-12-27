import { historicalCalendarRow } from "./lib/calendar-copy-history.mjs";
import { historicalBondRow } from "./lib/bond-copy-approval-history.mjs";
import { verifyLaterSynastrySquare } from "./lib/verified-synastry-square-history.mjs";
import { historicalSynastryRow } from "./lib/synastry-directionality-history.mjs";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  normalizeAspect as normalizeNodeAspect,
  renderNatalAspect as renderNodeNatalAspect,
  renderNatalPlacement as renderNodeNatalPlacement,
  SourceGapError as NodeSourceGapError,
} from "../apps/web/src/content/fallbackArchitectureV3/resolver/renderFallback.mjs";
import {
  createFallbackRenderer,
  normalizeAspect as normalizeBrowserAspect,
  SourceGapError as BrowserSourceGapError,
} from "../apps/web/src/content/fallbackArchitectureV3/resolver/renderFallback.browser.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reviewRoot = "packages/astro-knowledge/review/lived-experience-108-v1";
const workbookPath = `${reviewRoot}/TLDR-LL-FULL-108-LIVED-EXPERIENCE-OWNER-APPROVED.xlsx`;
const packet = JSON.parse(fs.readFileSync(path.join(repoRoot, reviewRoot, "lived-experience-108-payloads.json"), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(repoRoot, reviewRoot, "shipping-manifest.json"), "utf8"));
const repair = JSON.parse(fs.readFileSync(
  path.join(repoRoot, "packages/astro-knowledge/review/v13-duplicate-contentkey-repair-2026-08-11.json"),
  "utf8",
));
const source = JSON.parse(fs.readFileSync(
  path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3/source-rows/fallback-source-rows-v3.json"),
  "utf8",
));
const templates = JSON.parse(fs.readFileSync(
  path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3/templates/fallback-templates-v3.json"),
  "utf8",
));
const placementInterim = JSON.parse(fs.readFileSync(
  path.join(repoRoot, "apps/web/src/content/fallbackArchitectureV3/source-rows/placement-interim-fixes-v1.json"),
  "utf8",
));
const natalMoonFinal = JSON.parse(fs.readFileSync(
  path.join(repoRoot, "packages/astro-knowledge/review/natal-moon-final-rendered-review-v3.json"),
  "utf8",
));
const browser = createFallbackRenderer(
  { templates: [...templates.templates, ...placementInterim.templates] },
  {
    hookRows: source.hookRows,
    vocabularyRows: [...source.vocabularyRows, ...placementInterim.vocabularyRows],
  },
);

const livedPrefixes = [
  "fallback-hook/natal-aspect-lived/",
  "fallback-hook/placement-house-lived/",
  "fallback-hook/placement-sign-lived/",
  "fallback-hook/planet-lived/",
];
const llMatrixV13Release = "ll-matrix-v13-owner-approved-runtime";
const postBaselineOwnerReleases = new Set([
  "owner-authored-lilith-first-house-2026-08-25",
  "owner-authored-lilith-second-house-2026-08-25",
]);
const postBaselineOwnerKeys = new Set([
  verifyLaterSynastrySquare(source.hookRows),
  "fallback-hook/natal-you-placement-complete-final/lilith/sagittarius/3",
]);
const signs = new Set([
  "aries", "taurus", "gemini", "cancer", "leo", "virgo",
  "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces",
]);
const sha256 = (value) => crypto.createHash("sha256").update(value, "utf8").digest("hex");
const normalizeObject = (value) => value.replaceAll("_", "-");

function mappedKey(workbookKey) {
  const parts = workbookKey.split("|");
  if (parts.length === 3) {
    const [a, aspect, b] = parts;
    return `fallback-hook/natal-aspect-lived/${normalizeObject(a)}/${aspect === "inconjunct" ? "quincunx" : aspect}/${normalizeObject(b)}`;
  }
  if (parts.length === 2) {
    const [object, placement] = parts;
    const house = placement.match(/^([1-9]|1[0-2])(?:st|nd|rd|th) house$/u);
    if (house) return `fallback-hook/placement-house-lived/${normalizeObject(object)}/${Number(house[1])}`;
    if (signs.has(placement)) return `fallback-hook/placement-sign-lived/${normalizeObject(object)}/${placement}`;
  }
  if (workbookKey === "jupiter") return "fallback-hook/planet-lived/jupiter";
  throw new Error(`Ambiguous test mapping: ${workbookKey}`);
}

const llMatrixV13ByContentKey = new Map(source.hookRows
  .filter((row) => row.source_release === llMatrixV13Release)
  .map((row) => [row.contentKey, row]));
const sourceByContentKey = new Map(source.hookRows.map((row) => [row.contentKey, row]));
const laterV15Supersessions = new Set([
  "fallback-hook/natal-aspect-lived/mercury/opposition/midheaven",
  "fallback-hook/natal-aspect-lived/moon/opposition/ascendant",
  "fallback-hook/natal-aspect-lived/moon/opposition/midheaven",
]);
const repairByContentKey = new Map(repair.entries.map((entry) => [entry.contentKey, entry]));
const manifestByWorkbookKey = new Map(manifest.rows.map((row) => [row.workbookKey, row]));
const natalMoonFinalSigns = new Map(natalMoonFinal.signRows.map((row) => [row.runtimeKey, row]));
const natalMoonFinalHouses = new Map(natalMoonFinal.houseRows.map((row) => [row.runtimeKey, row]));
const livedRows = manifest.rows.map((row) => sourceByContentKey.get(row.contentKey)).filter(Boolean);
assert.equal(livedRows.length, 108);
assert.equal(livedRows.filter((row) => row.source_release === llMatrixV13Release).length, 105);
assert.deepEqual(
  livedRows.filter((row) => row.source_release !== llMatrixV13Release).map((row) => row.contentKey).sort(),
  [...laterV15Supersessions].sort(),
);
assert.equal(packet.approvedAt, "2026-08-10");
assert.equal(packet.approvalRecord, workbookPath);
assert.equal(manifest.rowCount, 108);
assert.deepEqual(manifest.familyCounts, {
  "natal-aspect-lived": 97,
  "placement-house-lived": 8,
  "planet-lived": 1,
  "placement-sign-lived": 2,
});

const existingApprovedRows = source.hookRows.map(historicalCalendarRow).map(historicalBondRow).map(historicalSynastryRow).filter((row) => (
  row.review_status === "approved"
  && !livedPrefixes.some((prefix) => row.contentKey.startsWith(prefix))
  && row.source_release !== llMatrixV13Release
  && row.source_release !== "natal-moon-final-rendered-v3"
  && row.source_release !== "natal-sun-square-ascendant-owner-approved-runtime"
  && !postBaselineOwnerReleases.has(row.source_release)
  && !postBaselineOwnerKeys.has(row.contentKey)
  && !row.source_keys?.includes("packages/astro-knowledge/review/angle-aspects-60-v15/ANGLE-ASPECTS-60-V15-OWNER-APPROVAL-CANDIDATE.md")
)).map((row) => {
  // Preserve the frozen historical fingerprint while allowing the later,
  // separately hash-bound Friend house-bridge context release.
  if (row.source_release !== "natal-house-bridge-context-v2") return row;
  const historicalRow = {
    ...row,
    body_you: row.body_you.replace(
      /^Your \{\{planetTitle\}\} is in your/u,
      "It's in your",
    ),
    body_they: row.body_they.replace(
      /^Their \{\{planetTitle\}\} is in their/u,
      "It's in their",
    ),
  };
  delete historicalRow.source_release;
  return historicalRow;
});
assert.equal(
  sha256(JSON.stringify(existingApprovedRows)),
  "1604f82608c891a70324c3d1b3a8c4f321875add3cf4872a137f109d4b4acfc7",
  "Existing approved rows must remain byte-identical after the globally approved reader-punctuation normalization.",
);
// Independently reproduced from clean-history c1ffebffb. Preserve the pre-clean
// historical manifest instead of rewriting its approval record.
assert.equal(manifest.invariants.readerPunctuationNormalizedExistingApprovedRowsSha256, "a47007f4baff255dd43a7e62382d50ee30bb96cf926dd806f039733480a2610a");
assert.equal(manifest.invariants.existingApprovedRowsChanged, 0);
assert.match(
  manifest.invariants.snapshotRepin,
  /v3-2026-08-10c empty-house V14 promotion/u,
  "The container snapshot re-pin must retain its package-version cause."
);

for (const [workbookKey, entry] of Object.entries(packet.payloads)) {
  assert.equal(sha256(JSON.stringify(entry.payload)), entry.sha256, `${workbookKey}: payload hash mismatch`);
  const contentKey = mappedKey(workbookKey);
  const row = sourceByContentKey.get(contentKey);
  const disposition = repairByContentKey.get(contentKey);
  assert.ok(row, `${contentKey}: V13 canonical serving row missing`);
  assert.ok(disposition, `${contentKey}: V13 supersession disposition missing`);
  if (laterV15Supersessions.has(contentKey)) {
    assert.match(row.approval?.recordPath ?? "", /angle-aspects-60-v15\/records\//u);
    assert.equal(row.body_they_approval?.approvalLevel, "exact_owner_approved");
  } else {
    assert.equal(
      row.body,
      disposition.copyChanged ? disposition.kept.copy.body : entry.payload.body,
      `${contentKey}: canonical body differs from the governed V13 disposition`,
    );
    assert.equal(row.body_you, undefined, `${contentKey}: reader-only row must not synthesize body_you`);
    assert.equal(row.body_they, undefined, `${contentKey}: reader-only row must not synthesize body_they`);
    assert.equal(row.approval?.approvedAt, "2026-08-10");
  }
  assert.equal(row.reader_only, true);
  assert.equal(row.render_policy, "reader-only-exact-lived-v1");
  assert.equal(row.review_status, "approved");

  const manifestRow = manifestByWorkbookKey.get(workbookKey);
  assert.equal(manifestRow?.contentKey, contentKey);
  assert.equal(manifestRow?.payloadSha256, entry.sha256);
  const record = JSON.parse(fs.readFileSync(path.join(repoRoot, manifestRow.recordPath), "utf8"));
  assert.equal(record.contentKey, contentKey);
  assert.equal(record.workbookKey, workbookKey);
  assert.equal(record.payloadSha256, entry.sha256);
  assert.equal(sha256(JSON.stringify(record.payload)), entry.sha256);
  assert.deepEqual(record.payload, entry.payload);
  assert.equal(record.sourceWorkbook.path, workbookPath);
  assert.equal(record.sourceWorkbook.sheet, "OwnerLivedReview");
  assert.equal(record.sourceWorkbook.approvedBodyCell, `E${entry.row + 1}`);
}

assert.equal(normalizeNodeAspect("inconjunct"), "quincunx");
assert.equal(normalizeNodeAspect("quincunx"), "quincunx");
assert.equal(normalizeBrowserAspect("inconjunct"), "quincunx");
assert.equal(normalizeBrowserAspect("quincunx"), "quincunx");

for (const [workbookKey, entry] of Object.entries(packet.payloads)) {
  const parts = workbookKey.split("|");
  if (parts.length === 3) {
    const [rawA, rawAspect, rawB] = parts;
    const planetA = normalizeObject(rawA);
    const planetB = normalizeObject(rawB);
    const aspect = rawAspect === "inconjunct" ? "quincunx" : rawAspect;
    const expectedKey = mappedKey(workbookKey);
    const expectedBody = sourceByContentKey.get(expectedKey)?.body ?? entry.payload.body;
    for (const [label, render] of [
      ["node", renderNodeNatalAspect],
      ["browser", browser.renderNatalAspect],
    ]) {
      const forward = render({ planetA, planetB, aspect, voice: "you" });
      const reverse = render({ planetA: planetB, planetB: planetA, aspect, voice: "you" });
      assert.equal(forward.body, expectedBody, `${label}:${workbookKey}: forward body mismatch`);
      assert.equal(reverse.body, expectedBody, `${label}:${workbookKey}: reverse body mismatch`);
      assert.equal(forward.templateKey, expectedKey, `${label}:${workbookKey}: forward key mismatch`);
      assert.equal(reverse.templateKey, expectedKey, `${label}:${workbookKey}: reverse key mismatch`);
    }
    continue;
  }

  if (parts.length === 2 && / house$/u.test(parts[1])) {
    const object = normalizeObject(parts[0]);
    const house = Number(parts[1].match(/^(1[0-2]|[1-9])(?:st|nd|rd|th) house$/u)?.[1]);
    const finalMoonRow = natalMoonFinalHouses.get(`${object}|${house}${house === 1 ? "st" : house === 2 ? "nd" : house === 3 ? "rd" : "th"} house`);
    const expectedBody = finalMoonRow?.rendered
      ?? llMatrixV13ByContentKey.get(mappedKey(workbookKey))?.body
      ?? entry.payload.body;
    const expectedTemplateKey = finalMoonRow
      ? `fallback-hook/natal-you-placement-house-final/${object}/${house}`
      : mappedKey(workbookKey);
    const expectedCore = expectedBody.startsWith("It's in your ")
      ? expectedBody.split("\n\n").slice(1).join("\n\n")
      : expectedBody;
    const houseLabel = `${house}${house === 1 ? "st" : house === 2 ? "nd" : house === 3 ? "rd" : "th"}`;
    for (const [label, render] of [
      ["node", renderNodeNatalPlacement],
      ["browser", browser.renderNatalPlacement],
    ]) {
      const result = render({ planet: object, sign: "aries", house, voice: "you" });
      assert.match(
        result.parts.at(-1),
        new RegExp(`^Your ${object.split("-").map((part) => part[0].toUpperCase() + part.slice(1)).join(" ")} is in your ${houseLabel} house, meaning`, "u"),
        `${label}:${workbookKey}: final placement section must begin with the contextual house bridge`
      );
      assert.ok(
        result.parts.at(-1).endsWith(expectedCore),
        `${label}:${workbookKey}: approved house core must remain byte-identical after the contextual bridge`
      );
      assert.equal(result.templateKey, expectedTemplateKey);
    }
    continue;
  }

  if (parts.length === 2) {
    const [planet, sign] = parts;
    const finalMoonRow = natalMoonFinalSigns.get(`${planet}|${sign}`);
    const expectedBody = finalMoonRow
      ? `${finalMoonRow.intro}\n\n${finalMoonRow.body}`
      : llMatrixV13ByContentKey.get(mappedKey(workbookKey))?.body ?? entry.payload.body;
    for (const [label, render] of [
      ["node", renderNodeNatalPlacement],
      ["browser", browser.renderNatalPlacement],
    ]) {
      const result = render({ planet, sign, voice: "you" });
      assert.equal(result.parts[0], expectedBody, `${label}:${workbookKey}: sign body mismatch`);
    }
    continue;
  }

  for (const [label, render] of [
    ["node", renderNodeNatalPlacement],
    ["browser", browser.renderNatalPlacement],
  ]) {
    const result = render({ planet: "jupiter", sign: "sagittarius", voice: "you" });
    // The October 6 natal-owned introduction supersedes the generic planet-lived
    // introduction on this surface; the historical V13 row remains checked above.
    const intro = sourceByContentKey.get("fallback-hook/natal/planet-intro/jupiter");
    assert.ok(intro?.body_you, "The natal-owned Jupiter introduction must exist");
    assert.ok(result.parts[0].startsWith(intro.body_you), `${label}: complete natal-owned introduction must lead the placement`);
    assert.match(
      result.parts[0],
      /Your Jupiter is in Sagittarius/u,
      `${label}:${workbookKey}: generic sign copy must not replace the planet-specific composition`,
    );
  }
}

const quincunxKey = mappedKey("jupiter|inconjunct|ascendant");
const quincunxFixture = llMatrixV13ByContentKey.get(quincunxKey)?.body
  ?? packet.payloads["jupiter|inconjunct|ascendant"].payload.body;
assert.throws(
  () => renderNodeNatalAspect({ planetA: "jupiter", planetB: "ascendant", aspect: "quincunx", voice: "Bird" }),
  NodeSourceGapError,
  "Node resolver must not expose reader-only lived copy in named/third-person voice.",
);
assert.throws(
  () => browser.renderNatalAspect({ planetA: "jupiter", planetB: "ascendant", aspect: "quincunx", voice: "Bird" }),
  BrowserSourceGapError,
  "Browser resolver must not expose reader-only lived copy in named/third-person voice.",
);
assert.equal(renderNodeNatalAspect({ planetA: "jupiter", planetB: "ascendant", aspect: "quincunx", voice: "you" }).body, quincunxFixture);

console.log("Lived-experience 108 shipping, provenance, and resolver checks passed.");
