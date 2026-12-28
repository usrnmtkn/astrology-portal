#!/usr/bin/env node
import { historicalCalendarRow } from "./lib/calendar-copy-history.mjs";
import { historicalBondRow } from "./lib/bond-copy-approval-history.mjs";
import { verifyLaterSynastrySquare } from "./lib/verified-synastry-square-history.mjs";
import { historicalSynastryRow } from "./lib/synastry-directionality-history.mjs";

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  createFallbackRenderer,
  createKnowledgeMatrixV13Resolver
} from "../apps/web/src/content/fallbackArchitectureV3/dist/tldr-content.js";
import {
  KNOWLEDGE_MATRIX_V13_BASE_PATH,
  loadKnowledgeMatrixV13Runtime,
  renderKnowledgeMatrixV13NatalAspect,
  renderKnowledgeMatrixV13Placement,
  renderKnowledgeMatrixV13WorkbookKey
} from "../apps/web/src/content/knowledgeMatrixV13Runtime.ts";
import { readInlineXlsxSheet } from "./lib/read-inline-xlsx.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workbookRelativePath = "tldr-astro-phrasebank/TLDR-LL-KNOWLEDGE-MATRIX-V13-DIRECT-LANGUAGE-OWNER-APPROVED.xlsx";
const workbookPath = path.join(repoRoot, workbookRelativePath);
const lockedRelativePath = "packages/astro-knowledge/voice/tldr-astro/satori-writer/ll-matrix-v13/knowledge-matrix-v13-owner-approved-locked.json";
const approvalRecordRelativePath = "packages/astro-knowledge/voice/tldr-astro/owner-author-writer/ll-matrix-v13/knowledge-matrix-v13-owner-approved-locked.json";
const publicRelativePath = "apps/web/public/content/knowledge-matrix-v13/v13-direct-language-owner-approved/knowledge-matrix-v13-owner-approved-locked.json";
const lockedPath = path.join(repoRoot, lockedRelativePath);
const publicPath = path.join(repoRoot, publicRelativePath);
const manifest = JSON.parse(fs.readFileSync(
  path.join(repoRoot, "packages/astro-knowledge/review/ll-matrix-v13-runtime-manifest.json"),
  "utf8",
));
const sourceRows = JSON.parse(fs.readFileSync(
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
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const lockedBytes = fs.readFileSync(lockedPath);
const publicBytes = fs.readFileSync(publicPath);
const locked = JSON.parse(lockedBytes.toString("utf8"));
const ownerApprovedServingSubstitutions = new Map([
  [
    "fallback-hook/planet-lived/moon",
    ["what unsettles you", "what puts you on edge"],
  ],
  [
    "fallback-hook/planet-lived/pluto",
    ["the old leverage is gone", "the old advantage is gone"],
  ],
]);
const expectedServingBody = (row) => {
  const substitution = ownerApprovedServingSubstitutions.get(row.contentKey);
  if (!substitution) return row.copy;
  const [before, after] = substitution;
  assert.equal(
    row.copy.split(before).length - 1,
    1,
    `${row.contentKey}: authorized serving substitution source must occur exactly once.`,
  );
  return row.copy.replace(before, after);
};

assert.deepEqual(publicBytes, lockedBytes, "public and governed locked V13 JSON must be byte-identical");
// The clean-history copy already has this hash at the writer-path rename
// (2dae0dfba). Keep the original approval manifest unchanged; below, every
// approved row is independently compared with its original workbook cells.
assert.equal(manifest.lockedRowsSha256, "9ca15c189f5ba7622e1376e4b6a1c67e0f131db5b0d6badcfee452341850aeb9");
assert.equal(sha256(lockedBytes), "08974831b557fd2d8f7ee49c278649d6774aa5e5bf9d3293cd17865005d0af50");
assert.equal(sha256(fs.readFileSync(workbookPath)), manifest.sourceWorkbookSha256);
assert.equal(locked.sourceWorkbook, workbookRelativePath);
assert.equal(locked.sourceWorkbookSha256, manifest.sourceWorkbookSha256);
assert.equal(locked.counts.sourceRows, 1014);
assert.equal(locked.counts.ownerApprovedRows, 301);
assert.equal(locked.counts.excludedUnapprovedRows, 713);
assert.equal(locked.counts.clarityStrictV13Rows, 195);
assert.deepEqual(locked.counts.bySheet, {
  PlacementMeanings: 113,
  AspectMeanings: 165,
  NodesPhasesFortune: 23,
});
assert.deepEqual(locked.counts.byGovernance, {
  "owner-approved-v13-direct-language": 194,
  "owner-lived-experience-ll-v9-owner-approved": 106,
  "owner-approved-clarity-fix-ll-v12": 1,
});
assert.match(locked.governance.canonicalDecision, /195-row ClarityStrictV13 pass.+canonical/iu);
assert.match(locked.governance.canonicalDecision, /Gemini.+discarded.+must not run/iu);

const governanceDecision = readInlineXlsxSheet(workbookPath, "GovernanceLegend")
  .find((row) => row.cells.Label === locked.governance.canonicalDecisionKey);
assert.equal(governanceDecision?.cells.Meaning, locked.governance.canonicalDecision);
const clarityRows = readInlineXlsxSheet(workbookPath, "ClarityStrictV13");
assert.equal(clarityRows.length, 195);
assert.ok(clarityRows.every((row) => row.cells.Status === "OWNER APPROVED 2026-08-10"));

const workbookRows = new Map();
for (const sheet of ["PlacementMeanings", "AspectMeanings", "NodesPhasesFortune"]) {
  for (const row of readInlineXlsxSheet(workbookPath, sheet)) {
    workbookRows.set(`${sheet}\u0000${row.rowNumber}`, row.cells);
  }
}
const sourceByReleaseKey = new Map(
  sourceRows.hookRows
    .filter((row) => row.source_release === "ll-matrix-v13-owner-approved-runtime")
    .map((row) => [row.contentKey, row]),
);
const genericAspectSourceMaterialKeys = new Set([
  "fallback-hook/aspect-lived/sextile",
  "fallback-hook/aspect-lived/quincunx",
]);
const retiredHistoricalSourceKeys = new Set([
  "fallback-hook/natal-moon-phase-lived/balsamic",
]);
const referenceOnlySourceKeys = new Set([...genericAspectSourceMaterialKeys, ...retiredHistoricalSourceKeys]);
const laterV15Supersessions = new Set([
  "fallback-hook/natal-aspect-lived/sun/opposition/ascendant",
  "fallback-hook/natal-aspect-lived/moon/opposition/ascendant",
  "fallback-hook/natal-aspect-lived/jupiter/opposition/ascendant",
  "fallback-hook/natal-aspect-lived/neptune/opposition/ascendant",
  "fallback-hook/natal-aspect-lived/pluto/square/ascendant",
  "fallback-hook/natal-aspect-lived/moon/opposition/midheaven",
  "fallback-hook/natal-aspect-lived/mercury/opposition/midheaven",
  "fallback-hook/natal-aspect-lived/venus/opposition/midheaven",
  "fallback-hook/natal-aspect-lived/saturn/opposition/midheaven",
  "fallback-hook/natal-aspect-lived/pluto/conjunction/midheaven",
]);
const sourceByKey = new Map(sourceRows.hookRows.map((row) => [row.contentKey, row]));
assert.equal(sourceByReleaseKey.size, 291);
assert.equal(sourceByReleaseKey.size + laterV15Supersessions.size, 301);
assert.equal(manifest.rows.length, 301);
const observedServingSubstitutions = new Set();
for (const row of locked.rows) {
  const workbookRow = workbookRows.get(`${row.sheet}\u0000${row.workbookRow}`);
  assert.ok(workbookRow, `${row.sheet}/${row.workbookRow}: workbook provenance missing`);
  assert.equal(workbookRow.Key, row.key);
  assert.equal(workbookRow.Copy, row.copy);
  assert.equal(workbookRow.Governance, row.governance);
  assert.equal(row.authorship, "owner_authored");
  assert.ok(["TRUE", "1"].includes(String(workbookRow.OwnerApproved).toUpperCase()));
  assert.equal(sha256(JSON.stringify({ body: row.copy })), row.payloadSha256);
  assert.equal(row.workbookProvenance.path, workbookRelativePath);
  assert.equal(row.workbookProvenance.sheet, row.sheet);

  const servingRow = sourceByReleaseKey.get(row.contentKey) ?? sourceByKey.get(row.contentKey);
  assert.ok(servingRow, `${row.contentKey}: V13 serving row missing`);
  if (laterV15Supersessions.has(row.contentKey)) {
    assert.match(servingRow.approval?.recordPath ?? "", /angle-aspects-60-v15\/records\//u);
    assert.ok(
      servingRow.source_keys?.includes("packages/astro-knowledge/review/angle-aspects-60-v15/ANGLE-ASPECTS-60-V15-OWNER-APPROVAL-CANDIDATE.md"),
      `${row.contentKey}: later V15 authority must remain explicit`,
    );
    continue;
  }
  const expectedBody = expectedServingBody(row);
  assert.equal(servingRow.body, expectedBody);
  if (expectedBody !== row.copy) observedServingSubstitutions.add(row.contentKey);
  if (retiredHistoricalSourceKeys.has(row.contentKey)) {
    assert.equal(servingRow.review_status, "superseded");
    assert.equal(servingRow.content_role, "source_material");
    assert.equal(servingRow.distribution_lane, "reference");
    assert.equal(servingRow.reader_only, false);
    assert.equal(servingRow.render_policy, "reference-only-never-serve-verbatim");
    assert.equal(servingRow.owner_approved, false);
    assert.equal(servingRow.retirement?.disposition, "historical-source-material");
  } else if (genericAspectSourceMaterialKeys.has(row.contentKey)) {
    assert.equal(servingRow.review_status, "reviewed");
    assert.equal(servingRow.content_role, "source_material");
    assert.equal(servingRow.distribution_lane, "reference");
    assert.equal(servingRow.reader_only, false);
    assert.equal(servingRow.render_policy, "reference-only-generic-aspect-baseline-v1");
    assert.equal(servingRow.source_material?.purpose, "baseline-for-exact-pair-authoring");
    assert.equal(servingRow.source_material?.neverServeVerbatim, true);
  } else {
    assert.equal(servingRow.review_status, "approved");
    assert.equal(servingRow.reader_only, true);
    assert.equal(servingRow.render_policy, "reader-only-exact-lived-v1");
  }
  assert.equal(servingRow.approval?.approvalLevel, "exact_owner_approved");
  assert.equal(servingRow.approval?.recordPath, approvalRecordRelativePath);
  assert.equal(servingRow.approval?.payloadSha256, row.payloadSha256);
  assert.equal(servingRow.source_workbook_row, row.workbookRow);
  assert.equal(servingRow.source_workbook_sha256, locked.sourceWorkbookSha256);
}
assert.deepEqual(
  [...observedServingSubstitutions].sort(),
  [...ownerApprovedServingSubstitutions.keys()].sort(),
  "Only the two enumerated owner-approved serving substitutions may differ from locked V13 history.",
);

const servingApprovedReviews = new Set(["approved", "approved_reuse", "reviewed"]);
// This fingerprint is the frozen pre-V13 baseline. Later owner-approved releases
// have their own hash-bound gates and must not be misclassified as predecessors.
const postV13GovernedReleases = new Set([
  "ll-matrix-v13-incremental-owner-approval-2026-08-17",
  "natal-moon-final-rendered-v3",
  "natal-sun-square-ascendant-owner-approved-runtime",
  "owner-authored-lilith-second-house-2026-08-25",
  "owner-authored-lilith-first-house-2026-08-25",
]);
const postV13GovernedContentKeys = new Set([
  verifyLaterSynastrySquare(sourceRows.hookRows),
  "fallback-hook/natal-you-placement-complete-final/lilith/sagittarius/3",
]);
const priorApprovedRows = sourceRows.hookRows.map(historicalCalendarRow).map(historicalBondRow).map(historicalSynastryRow).filter((row) => (
  // Natal-owned introduction mirrors were added October 6 and are checked separately.
  !row.contentKey.startsWith("fallback-hook/natal/planet-intro/")
  && row.source_release !== "ll-matrix-v13-owner-approved-runtime"
  && !postV13GovernedReleases.has(row.source_release)
  && !postV13GovernedContentKeys.has(row.contentKey)
  && !row.source_keys?.includes("packages/astro-knowledge/review/angle-aspects-60-v15/ANGLE-ASPECTS-60-V15-OWNER-APPROVAL-CANDIDATE.md")
  && !row.contentKey.startsWith("fallback-hook/empty-house/")
  && servingApprovedReviews.has(row.review_status)
)).map((row) => {
  if (row.source_release !== "natal-house-bridge-context-v2") return row;
  const historicalRow = {
    ...row,
    body_you: row.body_you.replace(
      /^Your \{\{planetTitle\}\} is in your/u,
      "It's in your"
    ),
    body_they: row.body_they.replace(
      /^Their \{\{planetTitle\}\} is in their/u,
      "It's in their"
    ),
  };
  delete historicalRow.source_release;
  return historicalRow;
});
assert.equal(
  sha256(JSON.stringify(priorApprovedRows)),
  "6b93d1686ef21bb5374adc6097025efffee76eb2e7d23b9e688943f466f138dd",
  "Every approved row that predates V13 must remain byte-identical after the globally approved reader-punctuation normalization.",
);
// Independently reproduced from clean-history c1ffebffb. Preserve the pre-clean
// historical manifest instead of rewriting its approval record.
assert.equal(manifest.invariants.readerPunctuationNormalizedExistingApprovedRowsSha256, "4ff6161ca8bad3e7fa9b1b0b2ee1c3741ea1b7e82d697c285628f30e7bed51aa");
assert.equal(manifest.invariants.existingApprovedRowsChanged, 0);

const resolver = createKnowledgeMatrixV13Resolver(locked);
assert.deepEqual(resolver.counts, {
  ownerApprovedRows: 301,
  placementRows: 113,
  aspectRows: 165,
  pointRows: 23,
});
assert.equal(resolver.renderNatalPlacement({ planet: "Mars", sign: "Aries" })?.body, locked.rows.find((row) => row.key === "mars|aries")?.copy);
assert.equal(resolver.renderNatalPlacement({ planet: "North_Node", sign: "Capricorn" })?.body, locked.rows.find((row) => row.key === "north-node|capricorn")?.copy);
assert.equal(resolver.renderNatalPlacement({ planet: "Mars", sign: "Aries", house: 4 })?.body, locked.rows.find((row) => row.key === "mars|4th house")?.copy);
const sunMoon = locked.rows.find((row) => row.key === "sun|square|moon");
assert.equal(resolver.renderNatalAspect({ planetA: "sun", aspect: "square", planetB: "moon" })?.body, sunMoon?.copy);
assert.equal(resolver.renderNatalAspect({ planetA: "moon", aspect: "square", planetB: "sun" })?.body, sunMoon?.copy);
assert.equal(
  resolver.renderNatalAspect({ planetA: "mars", aspect: "sextile", planetB: "pluto" }),
  null,
  "The direct V13 natal resolver must not substitute an aspect-only row for a missing natal pair."
);
assert.equal(resolver.renderWorkbookKey("balsamic-moon")?.body, locked.rows.find((row) => row.key === "balsamic-moon")?.copy);
assert.equal(resolver.renderWorkbookKey("unapproved-key"), null);

const unauthorized = structuredClone(locked);
unauthorized.rows[0].ownerApproved = false;
assert.throws(() => createKnowledgeMatrixV13Resolver(unauthorized), /incomplete or unauthorized/u);

const browser = createFallbackRenderer(
  { templates: [...templates.templates, ...placementInterim.templates] },
  {
    hookRows: sourceRows.hookRows,
    vocabularyRows: [...sourceRows.vocabularyRows, ...placementInterim.vocabularyRows],
  },
);
assert.equal(browser.renderNatalPlacement({ planet: "mars", sign: "aries", voice: "you" }).body, resolver.renderNatalPlacement({ planet: "mars", sign: "aries" })?.body);
assert.equal(browser.renderNatalAspect({ planetA: "moon", aspect: "square", planetB: "sun", voice: "you" }).body, sunMoon?.copy);
assert.equal(browser.renderNatalAspect({ planetA: "mars", aspect: "sextile", planetB: "pluto", voice: "you" }).templateKey, "fallback-template/natal.aspect");
const jupiterRows = sourceRows.hookRows.filter((row) => row.contentKey === "fallback-hook/planet-lived/jupiter");
assert.equal(jupiterRows.length, 1, "V13 same-key precedence must leave one canonical Jupiter row.");
assert.equal(jupiterRows[0]?.source_release, "ll-matrix-v13-owner-approved-runtime");
assert.equal(jupiterRows[0]?.body, sourceByReleaseKey.get("fallback-hook/planet-lived/jupiter")?.body);

const materializerTempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tldr-ll-v13-materializer-"));
try {
  const materializerOutput = path.join(materializerTempDir, "rows.json");
  const materializer = spawnSync(process.execPath, [
    path.join(repoRoot, "scripts/materialize-fallback-architecture-v3-dashboard-rows.mjs"),
    `--out=${materializerOutput}`,
  ], { cwd: repoRoot, encoding: "utf8" });
  assert.equal(
    materializer.status,
    0,
    `V13 Supabase serving materialization must succeed.\n${materializer.stderr || materializer.stdout}`,
  );
  const materialized = JSON.parse(fs.readFileSync(materializerOutput, "utf8"));
  const materializedByKey = new Map(materialized.rows.map((row) => [row.content_key, row]));
  const v13Rows = locked.rows.map((row) => materializedByKey.get(row.contentKey));
  assert.equal(v13Rows.filter(Boolean).length, 301);
  for (const [index, row] of v13Rows.entries()) {
    const lockedRow = locked.rows[index];
    if (laterV15Supersessions.has(lockedRow.contentKey)) {
      const servingRow = sourceByKey.get(lockedRow.contentKey);
      assert.equal(row.body, servingRow.body, `${lockedRow.contentKey}: later exact V15 body must materialize.`);
      assert.match(row.sections?.packageRecord?.approval?.recordPath ?? "", /angle-aspects-60-v15\/records\//u);
      continue;
    }
    assert.equal(
      row.body,
      expectedServingBody(lockedRow),
      `${lockedRow.contentKey}: Supabase body must match locked history except enumerated owner-approved substitutions.`,
    );
    if (referenceOnlySourceKeys.has(lockedRow.contentKey)) {
      assert.equal(row.status, "DRAFT", `${lockedRow.contentKey}: reference material must not be published.`);
      assert.equal(row.lane, "reference", `${lockedRow.contentKey}: reference material must stay outside the serving lane.`);
      assert.equal(row.review_state, "fallback-system-reference", `${lockedRow.contentKey}: reference material must retain its dashboard guard.`);
      assert.equal(row.facts?.readerServing, false, `${lockedRow.contentKey}: reference material must fail the reader gate.`);
      assert.equal(row.sections?.packageRecord?.content_role, "source_material");
      continue;
    }
    assert.equal(row.status, "LIVE", `${lockedRow.contentKey}: serving status must be LIVE.`);
    assert.equal(row.lane, "serving", `${lockedRow.contentKey}: serving lane must be explicit.`);
    assert.equal(row.review_state, null, `${lockedRow.contentKey}: reader guard must be clear.`);
    assert.equal(row.facts?.readerServing, true, `${lockedRow.contentKey}: reader guard must allow serving.`);
    assert.equal(row.sections?.packageRecord?.source_release, "ll-matrix-v13-owner-approved-runtime");
  }
} finally {
  fs.rmSync(materializerTempDir, { recursive: true, force: true });
}

const fetchCalls = [];
const runtimeFetch = async (input) => {
  fetchCalls.push(String(input));
  return new Response(publicBytes, { status: 200, headers: { "content-type": "application/json" } });
};
const loadedRuntime = await loadKnowledgeMatrixV13Runtime(runtimeFetch);
assert.deepEqual(loadedRuntime.counts, resolver.counts);
assert.equal(fetchCalls.length, 1);
assert.ok(fetchCalls[0].startsWith(KNOWLEDGE_MATRIX_V13_BASE_PATH));
assert.equal((await renderKnowledgeMatrixV13Placement({ planet: "mars", sign: "aries" }, runtimeFetch))?.body, resolver.renderNatalPlacement({ planet: "mars", sign: "aries" })?.body);
assert.equal((await renderKnowledgeMatrixV13NatalAspect({ planetA: "moon", aspect: "square", planetB: "sun" }, runtimeFetch))?.body, sunMoon?.copy);
assert.equal((await renderKnowledgeMatrixV13WorkbookKey("balsamic-moon", runtimeFetch))?.body, resolver.renderWorkbookKey("balsamic-moon")?.body);

console.log("Knowledge matrix V13 runtime passed: canonical workbook governance exact; 301 approved rows traced to sheet/cell provenance; 713 unapproved rows excluded; V13 exact-key precedence and fail-closed behavior verified.");
