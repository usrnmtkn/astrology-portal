import { publicationRpcFixture } from "../tests/helpers/studio-publication-rpc.mjs";
import { readerRouteResponse, fixturePublications } from "../tests/helpers/content-reader-route.mjs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import os from "node:os";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { lunationKey, lunationOriginal, lunationRevision, lunationPublicationDraft } from "../tests/helpers/lunation-publication.mjs";

process.env.NODE_ENV = "test";
process.env.CONTENT_GENERATION_SECRET = "content-studio-api-test-secret";
process.env.SUPABASE_URL = "https://content-studio-api-test.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "content-studio-api-test-service-role";

const { default: generatedContentHandler } = await import("../api/admin/generated-content.ts");

// The endpoint loads local development configuration during import. Reassert
// the isolated credentials so a developer's environment cannot change this
// test's authorization or database boundary.
process.env.CONTENT_GENERATION_SECRET = "content-studio-api-test-secret";
process.env.SUPABASE_URL = "https://content-studio-api-test.invalid";
process.env.SUPABASE_SERVICE_ROLE_KEY = "content-studio-api-test-service-role";

const bundleFile = path.join(os.tmpdir(), "tldrastro-content-studio-reader-api.bundle.mjs");

await build({
  bundle: true,
  define: {
    "import.meta.env": JSON.stringify({
      VITE_SUPABASE_URL: "https://content-studio-api-test.invalid",
      VITE_SUPABASE_PUBLISHABLE_KEY: "content-studio-api-test-publishable-key"
    })
  },
  stdin: { loader: "ts", resolveDir: process.cwd(), contents: `
    export * from "./apps/web/src/services/generatedContent.ts";
    export { packageFallbackArchitectureV3CoreRows } from "./apps/web/src/services/fallbackArchitectureV3CorePackaging.ts";
    export { installContentPublications } from "./apps/web/src/content/contentPublicationState.ts";
    export { installFallbackArchitectureV3Bundle, fallbackRendererV3, fallbackV3ApprovalLevelForContentKey, loadDeferredFallbackArchitectureV3Bundle, transitSynastryFallbackRendererV3 } from "./apps/web/src/content/fallbackArchitectureV3Runtime.ts";
    export { isFriendsAcceptedApprovalLevel } from "./apps/web/src/content/fallbackApproval.ts";
  ` },
  format: "esm",
  logLevel: "silent",
  outfile: bundleFile,
  platform: "node"
});

const runtime = await import(
  `${pathToFileURL(bundleFile).href}?t=${Date.now()}`
);

const { loadLiveGeneratedContentForKeys } = runtime;
const contentKey = "cms/qa/content-studio-api-roundtrip";
const rowId = "content-studio-api-roundtrip-row";
let row = {
  id: rowId,
  content_key: contentKey,
  surface: "sky",
  mode: "feed",
  status: "LIVE",
  lane: "serving",
  review_state: null,
  event_type: "cms-surface-override",
  target_date: null,
  facts: {},
  knowledge_ids: [],
  source_snapshot: {
    allowedSlots: [],
    contentSystem: "cms-surface-override"
  },
  headline: "Original API headline",
  summary: "Original API summary",
  body: "Original API body.",
  sections: [],
  block_type: "essay",
  flags: [],
  provider: "manual-admin",
  prompt_version: "manual-admin",
  model: "manual",
  reviewer_notes: "",
  evergreen: false,
  evergreen_at: null,
  evergreen_by: null,
  judge_score: null,
  judge_verdict: null,
  judge_gate: null,
  judge_why: null,
  reviewed_at: "2026-08-29T12:00:00.000Z",
  published_at: "2026-08-29T12:00:00.000Z",
  updated_at: "2026-08-29T12:00:00.000Z",
  created_at: "2026-08-29T12:00:00.000Z"
};

const requests = [];
const compatibilitySupportRows = [
  {
    ...row,
    id: "compatibility-reference-vocabulary",
    content_key: "vocab/relationship/repair",
    lane: "reference",
    status: "DRAFT",
    block_type: "vocabulary_phrase"
  },
  {
    ...row,
    id: "compatibility-reference-template",
    content_key: "slot-template/compatibility/planet-card",
    lane: "reference",
    status: "REVIEWED",
    block_type: "template"
  }
];

function matchesFilter(params, name, value) {
  const filter = params.get(name);
  if (!filter) return true;
  if (filter === "is.null") return value === null || value === undefined;
  if (filter.startsWith("eq.")) return String(value ?? "") === filter.slice(3);
  if (filter.startsWith("neq.")) return String(value ?? "") !== filter.slice(4);
  if (filter.startsWith("in.(") && filter.endsWith(")")) {
    const values = filter
      .slice(4, -1)
      .split(",")
      .map((item) => decodeURIComponent(item.replace(/^"|"$/gu, "")));
    return values.includes(String(value ?? ""));
  }
  throw new Error(`Unhandled test filter ${name}=${filter}`);
}

const packageRevisions = new Map();
let packageRevisionSequence = 0;
const fixtureRows = () => [row, ...[...packageRevisions.values()].filter(revision =>
  revision.source_snapshot.targetRowId === row.id && revision.content_key === row.content_key)];
const atomicPublication = publicationRpcFixture(() => [...fixtureRows(), ...compatibilitySupportRows], saved => {
  for (const item of saved) {
    if (item.id === row.id) row = { ...row, ...item };
    else if (packageRevisions.has(item.id)) packageRevisions.set(item.id, item);
  }
});
globalThis.fetch = async (input, init = {}) => {
  const operation = await atomicPublication(input, init); if (operation) return operation;
  const reader = await readerRouteResponse(input, init); if (reader) return reader;
  const url = new URL(String(input));
  const method = init.method ?? "GET";
  requests.push({ method, url: url.toString() });

  assert.equal(url.origin, "https://content-studio-api-test.invalid");
  if (url.pathname === "/rest/v1/content_publications") return Response.json(fixturePublications([...fixtureRows(), ...compatibilitySupportRows]));
  assert.equal(url.pathname, "/rest/v1/generated_interpretations");

  if (method === "PATCH") {
    const target = fixtureRows().find(candidate => url.searchParams.get("id") === `eq.${candidate.id}`);
    if (!target || !matchesFilter(url.searchParams, "updated_at", target.updated_at)) return Response.json([]);
    const patch = JSON.parse(String(init.body));
    assert.notEqual(patch.mode, "card", "The production mode constraint rejects the Studio card alias.");
    const saved = { ...target, ...patch };
    if (target.id === row.id) row = saved;
    else packageRevisions.set(target.id, saved);
    return Response.json([saved]);
  }

  if (method === "DELETE") {
    if (!["id", "status", "updated_at"].every((key) => matchesFilter(url.searchParams, key, row[key]))) return Response.json([]);
    const removed = row;
    row = { id: "deleted", content_key: "deleted" };
    return Response.json([removed]);
  }

  if (method === "POST") {
    const created = JSON.parse(String(init.body));
    assert.notEqual(created.mode, "card", "The production mode constraint rejects the Studio card alias.");
    const privateRevision = created.event_type === "studio-package-source-draft";
    const saved = {
      id: privateRevision ? `qa-package-revision-${++packageRevisionSequence}` : "content-studio-created-row",
      target_date: null,
      updated_at: "2026-09-01T04:00:00.000Z",
      created_at: "2026-09-01T04:00:00.000Z",
      ...created
    };
    if (privateRevision) packageRevisions.set(saved.id, saved);
    else row = saved;
    return Response.json([saved]);
  }

  if (method === "GET") {
    if (url.searchParams.has("or") && !url.searchParams.has("lane")) {
      return Response.json(compatibilitySupportRows);
    }
    const fields = ["id", "content_key", "status", "lane", "mode", "target_date", "review_state"];
    return Response.json(fixtureRows().filter(candidate =>
      fields.every(field => matchesFilter(url.searchParams, field, candidate[field]))));
  }

  throw new Error(`Unexpected Supabase test request: ${method} ${url}`);
};

function apiRequest(method, url, body, secret = "content-studio-api-test-secret") {
  // Existing cases model an editor with the currently loaded baseline. Explicit
  // stale versions remain unchanged; missing versions have a dedicated suite.
  if (method === "PATCH" && body && !Object.hasOwn(body, "expectedUpdatedAt")) body = { ...body, expectedUpdatedAt: row.updated_at };
  if (method === "DELETE" && !url.includes('expectedUpdatedAt=')) url += `&expectedUpdatedAt=${encodeURIComponent(row.updated_at)}`;

  const req = body === undefined
    ? Readable.from([])
    : Readable.from([JSON.stringify(body)]);
  req.method = method;
  req.url = url;
  req.headers = { authorization: `Bearer ${secret}` };
  return req;
}

function responseResult() {
  let resolve;
  const completed = new Promise((done) => { resolve = done; });
  const res = {
    headers: {},
    statusCode: 0,
    setHeader(name, value) { this.headers[name] = value; },
    end(value) {
      resolve({
        payload: value ? JSON.parse(value) : null,
        status: this.statusCode
      });
    }
  };
  return { completed, res };
}

async function invokeApi(method, url, body, secret) {
  const { completed, res } = responseResult();
  await generatedContentHandler(apiRequest(method, url, body, secret), res);
  return completed;
}

function approveSavedPackage(revision) {
  return invokeApi("PATCH", "/api/admin/generated-content", {
    id: revision.id, expectedUpdatedAt: revision.updated_at, ownerAction: "approve-package-revision"
  });
}

const unauthorized = await invokeApi(
  "PATCH",
  "/api/admin/generated-content",
  { id: rowId, body: "This edit must not persist." },
  "wrong-secret"
);
assert.equal(unauthorized.status, 401);
assert.equal(row.body, "Original API body.");

const editedCopy = {
  headline: "Edited through Content Studio",
  summary: "This summary was saved through the admin API.",
  body: "This reader-facing passage was saved through the Content Studio API."
};
const saved = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: rowId,
  ...editedCopy
});

assert.equal(saved.status, 200);
assert.equal(saved.payload.ok, true);
assert.equal(saved.payload.rows[0].headline, editedCopy.headline);
assert.equal(saved.payload.rows[0].summary, editedCopy.summary);
assert.equal(saved.payload.rows[0].body, editedCopy.body);

const readBack = await invokeApi(
  "GET",
  `/api/admin/generated-content?status=all&contentKey=${encodeURIComponent(contentKey)}&limit=1`
);
assert.equal(readBack.status, 200);
assert.equal(readBack.payload.rows.length, 1);
assert.equal(readBack.payload.rows[0].body, editedCopy.body);

const compatibilityInventory = await invokeApi(
  "GET",
  "/api/admin/generated-content?status=all&visibility=all&scope=compatibility&limit=2"
);
assert.equal(compatibilityInventory.status, 200);
assert.equal(compatibilityInventory.payload.nextCursor, "compatibility-reference-template");
await invokeApi(
  "GET",
  `/api/admin/generated-content?status=all&visibility=all&scope=compatibility&limit=2&cursor=${encodeURIComponent(compatibilityInventory.payload.nextCursor)}`
);
const compatibilityRequest = requests
  .filter(({ method }) => method === "GET")
  .map(({ url }) => new URL(url))
  .find((url) => url.searchParams.get("limit") === "2" && url.searchParams.has("or") && !url.searchParams.has("id"));
assert.ok(compatibilityRequest, "Compatibility must use a server-scoped inventory query.");
assert.equal(compatibilityRequest.searchParams.has("lane"), false, "Compatibility inventory must include reference-lane support rows.");
assert.deepEqual(
  compatibilityInventory.payload.rows.map(({ id }) => id),
  ["compatibility-reference-vocabulary", "compatibility-reference-template"],
  "Reference-lane Compatibility support rows must remain discoverable through the API."
);
const compatibilityCursorRequest = requests
  .filter(({ method }) => method === "GET")
  .map(({ url }) => new URL(url))
  .find((url) => url.searchParams.get("id") === "gt.compatibility-reference-template");
assert.ok(compatibilityCursorRequest, "Compatibility pagination must continue from the stable server cursor.");

const readerContent = await loadLiveGeneratedContentForKeys([contentKey]);
assert.ok(readerContent.has(contentKey));
assert.equal(readerContent.get(contentKey)?.headline, editedCopy.headline);
assert.equal(readerContent.get(contentKey)?.summary, editedCopy.summary);
assert.equal(readerContent.get(contentKey)?.body, editedCopy.body);

const demoted = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: rowId,
  status: "DRAFT"
});
assert.equal(demoted.status, 200);
assert.equal(demoted.payload.rows[0].status, "DRAFT");

const hiddenFromReader = await loadLiveGeneratedContentForKeys([contentKey]);
assert.equal(hiddenFromReader.size, 0, "Draft Content Studio rows must not reach the reader API.");

// Exact source-bank candidate: draft/reopen/publication goes through the real
// handler and serving loader. The attachment's claims grant no approval.
const beforeBank = structuredClone(row);
// Collective Sky templates must roundtrip as held writing references, including
// editor-only guidance. An old editor must not overwrite a newer saved template.
const { skyForecastTemplates } = await import("../apps/admin/src/skyForecastTemplates.ts");
const { calendarMoonPassages } = await import("../apps/admin/src/calendarPreviewModel.ts");
for (const template of Object.values(skyForecastTemplates)) {
  const guidance = "Editor-only source and structure guidance for this fixture.";
  const overviewSections = { calendarOverview: { monthlyOverview: "Fixture complete overview opening.\n\n{{zodiacSeason}}\n\nFixture final sentence.", weeklyIntegration: "Fixture closing passage." }, preservedMetadata: "Fixture existing metadata" };
  const created = await invokeApi("POST", "/api/admin/generated-content", {
    contentKey: template.contentKey, surface: "sky", mode: "card", status: "DRAFT",
    lane: "reference", reviewState: "EDITORIAL_REVIEW_REQUIRED", blockType: "fallback_template", eventType: "fallback-template",
    headline: template.headline, body: template.body, summary: guidance, sections: overviewSections,
    sourceSnapshot: { contentType: "template", contentSystem: "fallback", content_role: "template" }
  });
  assert.equal(created.status, 200, JSON.stringify(created.payload));
  assert.equal(created.payload.rows[0].block_type, "fallback_template");
  const opened = await invokeApi("GET", `/api/admin/generated-content?contentKey=${encodeURIComponent(template.contentKey)}&status=all&visibility=all`);
  assert.equal(opened.payload.rows[0].body, template.body);
  assert.equal(opened.payload.rows[0].summary, guidance);
  assert.deepEqual(opened.payload.rows[0].sections, overviewSections);
  assert.equal(opened.payload.rows[0].lane, "reference");
  const previewQuery = new URLSearchParams({ status: "all", visibility: "all", limit: "1000" });
  for (const key of [template.contentKey, "cms/sky-daily-summary/sun/virgo", "authored/calendar-weekly-moon/aries"]) previewQuery.append("contentKeys", key);
  const previewRead = await invokeApi("GET", `/api/admin/generated-content?${previewQuery}`);
  assert.equal(previewRead.status, 200, JSON.stringify(previewRead.payload));
  const previewTemplate = previewRead.payload.rows.find(candidate => candidate.content_key === template.contentKey);
  assert.equal(previewTemplate.body, template.body);
  assert.equal(previewTemplate.summary, guidance);
  assert.deepEqual(previewTemplate.sections, overviewSections);
  const moonSource = previewRead.payload.rows.find(candidate => candidate.content_key === "authored/calendar-weekly-moon/aries");
  assert.equal(calendarMoonPassages(previewRead.payload.rows, "Aries")[0]?.body, moonSource.sections.packageRecord.body);
  assert.equal((await loadLiveGeneratedContentForKeys([template.contentKey])).size, 0);
  const version = row.updated_at;
  row = { ...row, updated_at: "2026-09-14T16:00:00.000Z" };
  const stale = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: version, body: "Stale replacement", status: "DRAFT"
  });
  assert.equal(stale.status, 409);
  assert.equal(row.body, template.body);
}
row = structuredClone(beforeBank);
const { suppliedSkySummaryCandidate, skySummaryCandidateReceipt } = await import("../apps/admin/src/skySummarySourceBank.ts");
const suppliedBank = JSON.parse(readFileSync("apps/admin/src/skySummarySourceBank.json", "utf8"));
for (const key of ["cms/sky-daily-summary/sun/aries", "cms/sky-daily-summary/moon/aries/newMoon"]) {
  const candidate = suppliedSkySummaryCandidate(key, suppliedBank);
  row = { ...beforeBank, content_key: key, sections: null, facts: {}, status: "DRAFT", lane: "serving", review_state: "EDITORIAL_REVIEW_REQUIRED",
    source_snapshot: { contentSystem: "cms-surface-override", contentType: "mustache-template", allowedSlots: [] } };
  const saved = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at, body: candidate.body, status: "DRAFT", lane: "serving", reviewState: "EDITORIAL_REVIEW_REQUIRED",
    sourceSnapshot: { ...row.source_snapshot, suppliedBank: skySummaryCandidateReceipt(key, candidate.body, suppliedBank) }
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.payload));
  assert.equal((await loadLiveGeneratedContentForKeys([key])).size, 0);
  const reopened = await invokeApi("GET", `/api/admin/generated-content?contentKey=${encodeURIComponent(key)}&status=all`);
  assert.equal(reopened.payload.rows[0].body, candidate.body);
  const published = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at, status: "LIVE", lane: "serving", reviewState: null
  });
  assert.equal(published.status, 200, JSON.stringify(published.payload));
  assert.equal((await loadLiveGeneratedContentForKeys([key])).get(key)?.body, candidate.body);
  assert.equal(row.source_snapshot.suppliedBank.bodySha256, candidate.sha256);
}
row = beforeBank;

// Transition-day grammar is editable through the same real handler and reader
// boundary. Only isolated fixture rows are written by this contract.
const { skyAssemblyFields } = await import('../apps/web/src/content/skyDailySummaryCatalog.ts');
for (const template of skyAssemblyFields.filter(field => /\/sunIngress(?:Before|After)$/.test(field.key))) {
  const created = await invokeApi('POST', '/api/admin/generated-content', {
    contentKey: template.key, surface: 'sky', mode: 'feed', eventType: 'sky-daily-summary',
    status: 'DRAFT', lane: 'serving', reviewState: 'EDITORIAL_REVIEW_REQUIRED', body: template.body,
    sourceSnapshot: { contentSystem: 'cms-surface-override', contentType: 'mustache-template', allowedSlots: template.allowedSlots }
  });
  assert.equal(created.status, 200, JSON.stringify(created.payload));
  assert.equal((await loadLiveGeneratedContentForKeys([template.key])).size, 0);
  const reopened = await invokeApi('GET', `/api/admin/generated-content?contentKey=${encodeURIComponent(template.key)}&status=all`);
  assert.equal(reopened.payload.rows[0].body, template.body);
  const version = row.updated_at;
  const published = await invokeApi('PATCH', '/api/admin/generated-content', {
    id: row.id, expectedUpdatedAt: version, status: 'LIVE', lane: 'serving', reviewState: null
  });
  assert.equal(published.status, 200, JSON.stringify(published.payload));
  assert.equal((await loadLiveGeneratedContentForKeys([template.key])).get(template.key)?.body, template.body);
  const conflict = await invokeApi('PATCH', '/api/admin/generated-content', {
    id: row.id, expectedUpdatedAt: version, status: 'DRAFT', body: 'Stale fixture replacement.'
  });
  assert.equal(conflict.status, 409);
  assert.equal(row.body, template.body);
}
row = beforeBank;

// New Sun variants must survive the real create/publish/reader boundary.
for (const sign of ["libra", "aries"]) {
  const key = `cms/sky-daily-summary/sun/${sign}/ruler-retrograde`;
  const body = "With the {sunPlacement}, this is a complete fixture passage. {rulerName} is retrograde. The fixture ends here.";
  const created = await invokeApi("POST", "/api/admin/generated-content", {
    contentKey: key, surface: "sky", mode: "card", eventType: "sky-daily-summary",
    status: "DRAFT", lane: "serving", reviewState: "EDITORIAL_REVIEW_REQUIRED", body,
    sourceSnapshot: { contentSystem: "cms-surface-override", contentType: "mustache-template", allowedSlots: ["sunPlacement", "rulerName"] }
  });
  assert.equal(created.status, 200, JSON.stringify(created.payload));
  assert.equal((await loadLiveGeneratedContentForKeys([key])).size, 0);
  assert.equal((await invokeApi("GET", `/api/admin/generated-content?contentKey=${encodeURIComponent(key)}&status=all`)).payload.rows[0].body, body);
  const version = row.updated_at;
  const published = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: version, status: "LIVE", lane: "serving", reviewState: null
  });
  assert.equal(published.status, 200, JSON.stringify(published.payload));
  assert.equal((await loadLiveGeneratedContentForKeys([key])).get(key)?.body, body);
  assert.equal((await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: version, body: "Stale fixture."
  })).status, 409);
  assert.equal(row.body, body);
}
row = beforeBank;

// Complete combination readings use the real CRUD, publication and reader boundary.
for (const audience of ["you", "they"]) {
  const key = `cms/natal-insight/complete/v1/${audience}/home-belonging/house-4-libra/venus-leo/house-2`;
  const body = `### Libra on the 4th house\n\n**${audience === "they" ? "{{ownerName}}" : "You"} have a complete fixture opening.** Saved as a whole reading.\n\nComplete ${audience} fixture ending.`;
  const created = await invokeApi("POST", "/api/admin/generated-content", {
    contentKey: key, surface: "natal", mode: "article", eventType: "natal-insight-complete", status: "DRAFT", lane: "serving",
    reviewState: "EDITORIAL_REVIEW_REQUIRED", body,
    sourceSnapshot: { contentSystem: "cms-surface-override", contentType: "mustache-template", allowedSlots: [] }
  });
  assert.equal(created.status, 200, JSON.stringify(created.payload));
  assert.equal((await loadLiveGeneratedContentForKeys([key], { requireFresh: true })).size, 0);
  assert.equal((await invokeApi("GET", `/api/admin/generated-content?contentKey=${encodeURIComponent(key)}&status=all`)).payload.rows[0].body, body);
  const deniedSlot = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at, status: "LIVE", lane: "serving", reviewState: null,
    body: `${body} {{privateBirthDate}}`, sourceSnapshot: { ...row.source_snapshot, allowedSlots: ["privateBirthDate"] }
  });
  assert.equal(deniedSlot.status, 400, JSON.stringify(deniedSlot.payload));
  const firstVersion = row.updated_at;
  const revised = body + "\n\nEdited complete fixture ending.";
  const saved = await invokeApi("PATCH", "/api/admin/generated-content", { id: row.id, expectedUpdatedAt: firstVersion, body: revised, status: "DRAFT" });
  assert.equal(saved.status, 200, JSON.stringify(saved.payload));
  assert.equal((await invokeApi("PATCH", "/api/admin/generated-content", { id: row.id, expectedUpdatedAt: firstVersion, body: "Stale fixture." })).status, 409);
  assert.equal(row.body, revised);
  const published = await invokeApi("PATCH", "/api/admin/generated-content", { id: row.id, expectedUpdatedAt: row.updated_at, status: "LIVE", lane: "serving", reviewState: null });
  assert.equal(published.status, 200, JSON.stringify(published.payload));
  assert.equal((await loadLiveGeneratedContentForKeys([key], { requireFresh: true })).get(key)?.body, revised);
  const other = key.replace(`/${audience}/`, audience === "you" ? "/they/" : "/you/");
  assert.equal((await loadLiveGeneratedContentForKeys([other], { requireFresh: true })).size, 0);
}
for (const invalidKey of [
  "cms/natal-insight/complete/v1/you/home-belonging/house-4-libra/venus-leo/house-3",
  "cms/natal-insight/complete/v1/you/home-belonging/person-private-fingerprint"
]) {
  const denied = await invokeApi("POST", "/api/admin/generated-content", { contentKey: invalidKey, surface: "natal", mode: "article", eventType: "natal-insight-complete", status: "LIVE", lane: "serving", body: "Invalid shared fixture." });
  assert.notEqual(denied.status, 200, JSON.stringify(denied.payload));
}
row = beforeBank;

// An unsaved Studio summary starts with the legacy UI mode "card". Exercise
// creation as well as editing; patching a pre-existing fixture missed this.
const createdSummary = await invokeApi("POST", "/api/admin/generated-content", {
  contentKey: "cms/sky-daily-summary/sun/aries", surface: "sky", mode: "card",
  eventType: "sky-daily-summary", status: "DRAFT", lane: "serving",
  reviewState: "EDITORIAL_REVIEW_REQUIRED", body: suppliedBank.rows[0].body,
  sourceSnapshot: { contentSystem: "cms-surface-override", contentType: "mustache-template", allowedSlots: [] }
});
assert.equal(createdSummary.status, 200, JSON.stringify(createdSummary.payload));
assert.equal(createdSummary.payload.rows[0].mode, "feed");
const publishedSummary = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id, expectedUpdatedAt: row.updated_at, mode: "card", status: "LIVE", lane: "serving", reviewState: null
});
assert.equal(publishedSummary.status, 200, JSON.stringify(publishedSummary.payload));
assert.equal(publishedSummary.payload.rows[0].mode, "feed");
assert.equal((await loadLiveGeneratedContentForKeys([row.content_key])).get(row.content_key)?.body, suppliedBank.rows[0].body);
row = beforeBank;

const natalAspectContentKey = "fallback-hook/natal-aspect-lived/lilith/square/ascendant";
const createdApprovedNatalAspect = await invokeApi("POST", "/api/admin/generated-content", {
  contentKey: natalAspectContentKey,
  surface: "you",
  mode: "in_depth",
  eventType: "fallback-hook",
  blockType: "fallback_hook",
  headline: "Lilith Square Ascendant",
  summary: "Exact natal aspect writing for the reader's birth chart.",
  body: "Exact reader copy.",
  reviewStatus: "approved",
  sections: {
    packageRecord: {
      contentKey: natalAspectContentKey,
      content_role: "full_copy",
      reader_only: true,
      render_policy: "reader-only-exact-lived-v1",
      body_you: "Exact reader copy.",
      body_they: "{Name} receives exact friend-view copy.",
      review_status: "approved"
    }
  },
  facts: { fallbackArchitectureV3: true },
  sourceSnapshot: {
    sourcePackage: "tldrastro-fallback-architecture-v3",
    review_status: "approved"
  }
});
assert.equal(createdApprovedNatalAspect.status, 200);
assert.equal(createdApprovedNatalAspect.payload.rows[0].status, "LIVE", "A newly approved package row must publish on its first save.");
assert.equal(createdApprovedNatalAspect.payload.rows[0].lane, "serving");
assert.equal(createdApprovedNatalAspect.payload.rows[0].review_state, null);
assert.equal(createdApprovedNatalAspect.payload.rows[0].provider, "tldrastro-fallback-architecture-v3");
assert.equal(createdApprovedNatalAspect.payload.rows[0].facts.review_status, "approved");
assert.equal(createdApprovedNatalAspect.payload.rows[0].source_snapshot.review_status, "approved");
assert.equal(createdApprovedNatalAspect.payload.rows[0].sections.packageRecord.review_status, "approved");
assert.equal(createdApprovedNatalAspect.payload.rows[0].sections.packageRecord.body_they, "{{Name}} receives exact friend-view copy.");
assert.equal(createdApprovedNatalAspect.payload.rows[0].sections.body_they, "{{Name}} receives exact friend-view copy.");

row = {
  ...row,
  status: "DRAFT",
  lane: "reference",
  review_state: "needs-review",
  sections: {
    ...row.sections,
    body_they: "{Name} receives older saved friend-view copy.",
    packageRecord: {
      ...row.sections.packageRecord,
      body_they: "{Name} receives older saved friend-view copy.",
      review_status: "approved"
    }
  }
};
const recoveredApprovedNatalAspect = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id,
  headline: row.headline,
  summary: row.summary,
  body: row.body,
  sections: row.sections,
  facts: row.facts,
  sourceSnapshot: row.source_snapshot,
  reviewStatus: "approved"
});
assert.equal(recoveredApprovedNatalAspect.status, 200);
assert.equal(recoveredApprovedNatalAspect.payload.rows[0].status, "LIVE", "An approved package row stuck in Draft must recover on Save & publish.");
assert.equal(recoveredApprovedNatalAspect.payload.rows[0].sections.packageRecord.body_they, "{{Name}} receives older saved friend-view copy.");


const chironBaseline = structuredClone(row);
const chironCopy = JSON.parse(readFileSync("docs/content-management/owner-copy/chiron-jupiter-hard-2026-09-07.json", "utf8"));
for (const field of ["body_you", "body_they"]) {
 assert.equal(createHash("sha256").update(chironCopy[field]).digest("hex"), chironCopy[field + "_sha256"]);
 assert.equal(chironCopy[field].trim().split(/\s+/u).length, chironCopy[field + "_word_count"]);
}
const transitSources = JSON.parse(readFileSync("apps/web/src/content/fallbackArchitectureV3/source-rows/transit-synastry-rows-v1.json", "utf8"));
const chironOriginal = transitSources.authoredCards.find(record => record.contentKey === chironCopy.contentKey);
row = { ...row, id: "qa-chiron-real-package", content_key: chironCopy.contentKey,
 surface: "you", mode: "feed", headline: "", summary: "", body: chironOriginal.body_you,
 provider: "tldrastro-fallback-architecture-v3", status: "DRAFT", lane: "reference", review_state: "needs-review",
 sections: { packageRecord: structuredClone(chironOriginal), body_you: chironOriginal.body_you, body_they: chironOriginal.body_they },
 facts: { fallbackArchitectureV3: true }, source_snapshot: { sourcePackage: "tldrastro-fallback-architecture-v3" } };
for (let attempt = 0; attempt < 2; attempt++) {
 const nextYou = attempt === 0 ? chironOriginal.body_you : chironCopy.body_you;
 const savedChiron = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id, expectedUpdatedAt: row.updated_at, headline: row.headline, summary: row.summary, body: nextYou,
  sections: { ...row.sections, packageDraft: { ...row.sections.packageRecord, body_you: nextYou, body_they: chironCopy.body_they } },
  facts: row.facts, sourceSnapshot: row.source_snapshot, reviewStatus: "needs_review"
 });
 assert.equal(savedChiron.status, 200, JSON.stringify(savedChiron.payload));
 const revision = savedChiron.payload.rows[0];
 if (attempt === 1) {
   assert.notEqual(revision.id, row.id);
   assert.equal(revision.source_snapshot.targetRowUpdatedAt, row.updated_at);
   assert.equal(row.status, "LIVE");
   assert.equal(row.sections.packageRecord.body_you, chironOriginal.body_you);
 }
 const publishedChiron = await approveSavedPackage(revision);
 assert.equal(publishedChiron.status, 200, JSON.stringify(publishedChiron.payload));
 assert.equal(row.sections.packageRecord.body_you, nextYou);
 assert.equal(row.sections.packageRecord.body_they, chironCopy.body_they);
}
await runtime.loadDeferredFallbackArchitectureV3Bundle();
const chironFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => String(input).includes("/rpc/content_runtime_revision") ? Response.json(row.updated_at) : chironFetch(input, init);
const chironBundle = await runtime.loadFallbackArchitectureV3DashboardBundle();
assert.ok(chironBundle?.transitLib.authoredCards.some(item => item.contentKey === chironCopy.contentKey));
runtime.installFallbackArchitectureV3Bundle(chironBundle);
for (const [voice, field] of [["you", "body_you"], ["Nikki", "body_they"]]) {
 const rendered = runtime.transitSynastryFallbackRendererV3.renderTransitAspect({ transiting: "chiron", natal: "jupiter", aspect: "square", voice, window: "Until September 30" });
 assert.equal(rendered.contentKey, chironCopy.contentKey);
 const expected = chironCopy[field].replaceAll("{{Name}}", "Nikki").replaceAll("{{aspectWord}}", "square").replaceAll("{{untilDate}}", "September 30");
 assert.equal(rendered.parts.join("\n\n"), expected);
}
globalThis.fetch = chironFetch;
runtime.installFallbackArchitectureV3Bundle(null);
row = chironBaseline;

const packageRegressionBaseline = structuredClone(row);
// Both directions of a bond opening have a calculated holder1 name, including
// versions whose original wording did not use that declared runtime variable.
const bondNameKey = 'fallback-hook/bond-effect-soft/uranus/variant-3';
const bondOriginal = {
  contentKey: bondNameKey, content_role: 'fallback_hook',
  body_you: 'The two of you try something different.',
  body_they: 'The two of you enjoy a change.', review_status: 'approved'
};
row = {
  ...structuredClone(packageRegressionBaseline), id: 'qa-bond-new-name-slot',
  content_key: bondNameKey, event_type: 'fallback-hook', surface: 'relationship',
  body: bondOriginal.body_you,
  sections: { packageRecord: bondOriginal, packageOriginalRecord: structuredClone(bondOriginal) },
  facts: { fallbackArchitectureV3: true, content_role: 'fallback_hook', review_status: 'approved' },
  source_snapshot: { sourcePackage: 'tldrastro-fallback-architecture-v3', content_role: 'fallback_hook', review_status: 'approved' }
};
const bondNamed = { ...bondOriginal,
  body_you: 'You enjoy trying something different with {{holder1}}.',
  body_they: '{{holder1}} enjoys trying something different with you.' };
for (const invalid of ['{{holder2}}', '{{unknownName}}']) {
  const rejected = await invokeApi('PATCH', '/api/admin/generated-content', {
    id: row.id, sections: { ...row.sections, packageDraft: { ...bondNamed, body_you: `You talk to ${invalid}.` } },
    reviewStatus: 'needs_review'
  });
  assert.equal(rejected.status, 400, 'Bond openings must refuse variables the runtime does not supply.');
}
const savedNamedBond = await invokeApi('PATCH', '/api/admin/generated-content', {
  id: row.id, sections: { ...row.sections, packageDraft: bondNamed }, reviewStatus: 'needs_review'
});
assert.equal(savedNamedBond.status, 200, JSON.stringify(savedNamedBond.payload));
assert.equal(savedNamedBond.payload.rows[0].sections.packageDraft.body_you, bondNamed.body_you);
assert.equal(savedNamedBond.payload.rows[0].sections.packageDraft.body_they, bondNamed.body_they);
const publishedNamedBond = await approveSavedPackage(savedNamedBond.payload.rows[0]);
assert.equal(publishedNamedBond.status, 200, JSON.stringify(publishedNamedBond.payload));
assert.equal(publishedNamedBond.payload.rows[0].status, 'LIVE');
assert.equal(publishedNamedBond.payload.rows[0].sections.packageRecord.body_you, bondNamed.body_you);
assert.equal(publishedNamedBond.payload.rows[0].sections.packageRecord.body_they, bondNamed.body_they);
const { resolveBondEffect } = await import('../apps/web/src/content/fallbackArchitectureV3/resolver/relationshipTemplate.mjs');
for (const endpointOwner of ['reader', 'friend']) {
  const resolved = resolveBondEffect(new Map([[bondNameKey, publishedNamedBond.payload.rows[0].sections.packageRecord]]),
    { transiting: 'uranus', aspect: 'sextile', family: 'soft', variant: 3, endpointOwner, otherName: 'River' }, Error);
  assert.equal(resolved.effect, bondNamed[endpointOwner === 'reader' ? 'body_you' : 'body_they'].replace('{{holder1}}', 'River'));
}
row = structuredClone(packageRegressionBaseline);
// Connection activation and bridge sources have independent draft/publication
// contracts. These handler fixtures never write production content.
const connectionContract = await import('../apps/web/src/content/connectionTransit.ts');
for (const [key, contentType, initial, revised] of [
  ['authored/connection-activation/ascendant/square/saturn', 'connection-activation',
    { body_you: '', body_they: '' }, { body_you: 'You speak directly with {{holder1}}.', body_they: '' }],
  [connectionContract.connectionBridgeTemplates[0].contentKey, 'connection-transit-bridge',
    { body: connectionContract.connectionBridgeTemplates[0].body }, { body: '{{transitPlanet}} is {{transitAspectWord}} your {{endpointPoint}}. This contact also involves {{holder1}}.' }]
]) {
  const original = {contentKey:key,content_role:contentType==='connection-activation'?'full_copy':'template',grammar_frame:'complete_sentence',review_status:'needs_review',...initial};
  row = {...structuredClone(packageRegressionBaseline),id:'qa-'+contentType,content_key:key,event_type:contentType,surface:'friends',status:'DRAFT',lane:'reference',review_state:'needs-review',body:initial.body??'',
    sections:{packageRecord:original,packageOriginalRecord:structuredClone(original)},facts:{fallbackArchitectureV3:true,review_status:'needs_review'},
    source_snapshot:{sourcePackage:'tldrastro-fallback-architecture-v3',contentType,review_status:'needs_review',content_role:original.content_role}};
  if(contentType==='connection-activation') {
    const empty=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,ownerAction:'approve-package-revision'});
    assert.notEqual(empty.status,200,'An empty activation must remain unpublished');
    assert.equal(row.status,'DRAFT');
  }
  const field=contentType==='connection-activation'?'body_you':'body';
  const invalid=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,sections:{...row.sections,packageDraft:{...original,[field]:'Hello {{unknownConnectionVariable}}.'}},reviewStatus:'needs_review'});
  assert.equal(invalid.status,400);
  const savedConnection=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,sections:{...row.sections,packageDraft:{...original,...revised}},reviewStatus:'needs_review'});
  assert.equal(savedConnection.status,200,JSON.stringify(savedConnection.payload));
  assert.equal(row.status,'DRAFT');
  const publishedConnection=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,ownerAction:'approve-package-revision'});
  assert.equal(publishedConnection.status,200,JSON.stringify(publishedConnection.payload));
  assert.equal(row.sections.packageRecord[field],revised[field]);
  assert.equal(row.source_snapshot.contentType,contentType);
}
row = structuredClone(packageRegressionBaseline);
const placeholderTransitContentKey = "authored/transit-aspect/venus/moon/hard";
const placeholderOriginalBody = "The affection comes out as management. Venus {{aspectWord}} your Moon until {{untilDate}} stays high on feeling.";
const placeholderRevisedBody = "A partner may feel smothered instead of loved. Venus {{aspectWord}} your Moon until {{untilDate}} runs high on feeling and low on discussion.";
row = {
  ...row,
  id: "qa-transit-aspect-placeholder-package-revision",
  content_key: placeholderTransitContentKey,
  surface: "you",
  mode: "feed",
  status: "LIVE",
  lane: "serving",
  review_state: null,
  body: placeholderOriginalBody,
  provider: "tldrastro-fallback-architecture-v3",
  sections: {
    body_you: placeholderOriginalBody,
    packageRecord: {
      contentKey: placeholderTransitContentKey,
      content_role: "full_copy",
      body_you: placeholderOriginalBody,
      review_status: "approved"
    },
    packageDraft: {
      contentKey: placeholderTransitContentKey,
      content_role: "full_copy",
      body_you: placeholderRevisedBody,
      review_status: "approved"
    }
  },
  facts: { fallbackArchitectureV3: true, content_role: "full_copy", review_status: "approved" },
  source_snapshot: {
    sourcePackage: "tldrastro-fallback-architecture-v3",
    content_role: "full_copy",
    review_status: "approved"
  }
};
const savedPlaceholderTransitRevision = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id,
  headline: row.headline,
  summary: row.summary,
  body: placeholderRevisedBody,
  sections: row.sections,
  facts: row.facts,
  sourceSnapshot: row.source_snapshot,
  reviewStatus: "needs_review"
});
assert.equal(savedPlaceholderTransitRevision.status, 200, "A body_you-only transit row must accept its existing placeholders when saving a revision.");
assert.equal(savedPlaceholderTransitRevision.payload.rows[0].status, "DRAFT");
assert.equal(savedPlaceholderTransitRevision.payload.rows[0].lane, "reference");
assert.equal(savedPlaceholderTransitRevision.payload.rows[0].sections.packageDraft.body_you, placeholderRevisedBody);

const placeholderFriendBody = "{{Name}} may need to cool down before answering. Venus {{aspectWord}} their Moon until {{untilDate}} keeps the relationship tension visible.";
row = {
  ...packageRegressionBaseline,
  id: "qa-transit-aspect-placeholder-friend-revision",
  content_key: placeholderTransitContentKey,
  surface: "you",
  mode: "feed",
  status: "LIVE",
  lane: "serving",
  review_state: null,
  body: placeholderOriginalBody,
  provider: "tldrastro-fallback-architecture-v3",
  sections: {
    body_you: placeholderOriginalBody,
    body_they: null,
    packageRecord: {
      contentKey: placeholderTransitContentKey,
      content_role: "full_copy",
      body_you: placeholderOriginalBody,
      review_status: "approved"
    },
    packageDraft: {
      contentKey: placeholderTransitContentKey,
      content_role: "full_copy",
      body_you: placeholderOriginalBody,
      body_they: placeholderFriendBody,
      review_status: "approved"
    }
  },
  facts: { fallbackArchitectureV3: true, content_role: "full_copy", review_status: "approved" },
  source_snapshot: {
    sourcePackage: "tldrastro-fallback-architecture-v3",
    content_role: "full_copy",
    review_status: "approved"
  }
};
const savedPlaceholderTransitFriendRevision = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id,
  headline: row.headline,
  summary: row.summary,
  body: row.body,
  sections: row.sections,
  facts: row.facts,
  sourceSnapshot: row.source_snapshot,
  reviewStatus: "needs_review"
});
assert.equal(savedPlaceholderTransitFriendRevision.status, 200, "A blank transit body_they baseline must accept body_you transit placeholders plus {{Name}}.");
assert.equal(savedPlaceholderTransitFriendRevision.payload.rows[0].sections.packageDraft.body_they, placeholderFriendBody);

const publishedPlaceholderTransitFriendRevision = await approveSavedPackage(savedPlaceholderTransitFriendRevision.payload.rows[0]);
assert.equal(publishedPlaceholderTransitFriendRevision.status, 200);
assert.equal(publishedPlaceholderTransitFriendRevision.payload.rows[0].sections.packageRecord.body_they, placeholderFriendBody);
assert.equal(publishedPlaceholderTransitFriendRevision.payload.rows[0].sections.body_they, placeholderFriendBody);

const secondPlaceholderFriendBody = "{{Name}} can answer more clearly after a pause. Venus {{aspectWord}} their Moon until {{untilDate}} still asks for a direct conversation.";
const savedSecondPlaceholderTransitFriendRevision = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id,
  headline: row.headline,
  summary: row.summary,
  body: row.body,
  sections: {
    ...row.sections,
    packageDraft: {
      ...row.sections.packageRecord,
      body_they: secondPlaceholderFriendBody
    }
  },
  facts: row.facts,
  sourceSnapshot: row.source_snapshot,
  reviewStatus: "needs_review"
});
assert.equal(savedSecondPlaceholderTransitFriendRevision.status, 200, "A published Friends transit must be editable again without reloading the package.");
assert.equal(savedSecondPlaceholderTransitFriendRevision.payload.rows[0].sections.packageDraft.body_they, secondPlaceholderFriendBody);
row = packageRegressionBaseline;

const installedPackageRecord = {
  ...row.sections.packageRecord,
  studio_editable_fields: [
    { path: "body_you" },
    { path: "body_they" },
    { path: "era_layer.frame" }
  ],
  era_layer: { frame: "Original nested package copy." }
};
const proposedPackageRecord = structuredClone(installedPackageRecord);
proposedPackageRecord.body_you = "Revised exact reader copy saved from Content Studio.";
proposedPackageRecord.body_they = "{{Name}} receives revised exact friend-view copy.";
proposedPackageRecord.era_layer.frame = "Revised nested package copy.";
row = {
  ...row,
  status: "LIVE",
  lane: "serving",
  review_state: null,
  body: installedPackageRecord.body_you,
  sections: {
    ...row.sections,
    body_you: installedPackageRecord.body_you,
    body_they: installedPackageRecord.body_they,
    packageRecord: installedPackageRecord,
    packageOriginalRecord: structuredClone(installedPackageRecord),
    packageDraft: proposedPackageRecord
  },
  facts: { ...row.facts, review_status: "approved" },
  source_snapshot: { ...row.source_snapshot, review_status: "approved" }
};

const savedPackageRevision = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id,
  headline: row.headline,
  summary: row.summary,
  body: row.body,
  sections: row.sections,
  facts: row.facts,
  sourceSnapshot: row.source_snapshot,
  reviewStatus: "approved"
});
assert.equal(savedPackageRevision.status, 200);
assert.equal(savedPackageRevision.payload.rows[0].status, "DRAFT", "Saving revised package copy must hold it for explicit approval.");
assert.equal(savedPackageRevision.payload.rows[0].lane, "reference");
assert.equal(savedPackageRevision.payload.rows[0].review_state, "owner-review-required");
assert.equal(savedPackageRevision.payload.rows[0].facts.review_status, "needs_review");
assert.equal(savedPackageRevision.payload.rows[0].sections.packageRecord.body_you, installedPackageRecord.body_you, "A normal Save must not silently replace the installed reader copy.");
assert.equal(savedPackageRevision.payload.rows[0].sections.packageDraft.body_you, proposedPackageRecord.body_you);

const publishedPackageRevision = await approveSavedPackage(savedPackageRevision.payload.rows[0]);
assert.equal(publishedPackageRevision.status, 200);
assert.equal(publishedPackageRevision.payload.rows[0].status, "LIVE", "Approve & publish revision must make the saved package revision reader-eligible.");
assert.equal(publishedPackageRevision.payload.rows[0].lane, "serving");
assert.equal(publishedPackageRevision.payload.rows[0].review_state, null);
assert.equal(publishedPackageRevision.payload.rows[0].facts.review_status, "approved");
assert.equal(publishedPackageRevision.payload.rows[0].source_snapshot.review_status, "approved");
assert.equal(publishedPackageRevision.payload.rows[0].sections.packageDraft, undefined);
assert.equal(publishedPackageRevision.payload.rows[0].sections.packageRecord.body_you, proposedPackageRecord.body_you);
assert.equal(publishedPackageRevision.payload.rows[0].sections.packageRecord.body_they, proposedPackageRecord.body_they);
assert.equal(publishedPackageRevision.payload.rows[0].sections.packageRecord.era_layer.frame, proposedPackageRecord.era_layer.frame, "Nested studio-editable fields must publish with the rest of the revision.");
assert.equal(publishedPackageRevision.payload.rows[0].body, proposedPackageRecord.body_you, "The reader-facing mirror must update with the approved package revision.");

const sourceMaterialRecord = {
  ...publishedPackageRevision.payload.rows[0].sections.packageRecord,
  content_role: "source_material",
  review_status: "approved"
};
row = {
  ...publishedPackageRevision.payload.rows[0],
  sections: {
    ...publishedPackageRevision.payload.rows[0].sections,
    packageRecord: sourceMaterialRecord,
    packageDraft: {
      ...sourceMaterialRecord,
      body_you: "Revised source ingredient that must never become exact reader copy."
    }
  },
  source_snapshot: {
    ...publishedPackageRevision.payload.rows[0].source_snapshot,
    content_role: "source_material",
    review_status: "approved"
  }
};
const savedSourceMaterial = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id,
  sections: row.sections,
  facts: row.facts,
  sourceSnapshot: row.source_snapshot,
  reviewStatus: "approved"
});
assert.equal(savedSourceMaterial.status, 200);
assert.equal(savedSourceMaterial.payload.rows[0].status, "DRAFT", "Approved source material must remain outside the reader-serving lane.");
assert.equal(savedSourceMaterial.payload.rows[0].lane, "reference");
assert.equal(savedSourceMaterial.payload.rows[0].review_state, "owner-review-required");
const rejectedSourceMaterialPublish = await approveSavedPackage(savedSourceMaterial.payload.rows[0]);
assert.equal(rejectedSourceMaterialPublish.status, 400, "Source ingredients must reject exact-copy publishing actions.");

assert.ok(
  requests.some(({ method, url }) => method === "PATCH" && url.includes(`id=eq.${rowId}`)),
  "The Content Studio endpoint must persist edits through Supabase REST."
);
assert.ok(
  requests.some(({ method, url }) => (
    method === "GET"
    && url.includes("status=eq.LIVE")
    && url.includes("lane=eq.serving")
    && url.includes("review_state=is.null")
  )),
  "The reader must reload saved copy through the serving-only API query."
);

// Exact Calendar rows use capitalized Summary/Body fields. Exercise the same
// save/sign-off path as the Studio editor, including a second revision.
const beforeCalendar = row;
const exactRecord = {
  contentKey: "sky.aspect.mercury.sextile.mars", Headline: "Mercury Sextile Mars",
  Summary: "Original summary.", Body: "Original summary. Original ending.",
  content_role: "full_copy", review_status: "approved",
  render_policy: "content-studio-exact-sky-aspect-v1", studio_content_type: "aspect",
  studio_editable_fields: [{ path: "Summary" }, { path: "Body" }]
};
row = { ...row, content_key: exactRecord.contentKey, status: "LIVE", lane: "serving", review_state: null,
  event_type: "sky-aspect-owner-approved-exact", headline: exactRecord.Headline,
  summary: exactRecord.Summary, body: exactRecord.Body,
  sections: { packageRecord: exactRecord, packageOriginalRecord: structuredClone(exactRecord), body_you: exactRecord.Body, body_they: exactRecord.Body },
  facts: { fallbackArchitectureV3: true, content_role: "full_copy", review_status: "approved" },
  source_snapshot: { sourcePackage: "tldrastro-fallback-architecture-v3", contentStudioExactAspect: true, exactSkyAspectIdentity: { a: "mercury", aspect: "sextile", b: "mars" }, content_role: "full_copy", review_status: "approved" }
};
for (const revision of [1, 2]) {
  const summary = `Calendar QA summary ${revision}.`;
  const body = `${summary} Calendar QA final sentence ${revision}.`;
  const previousBody = row.body;
  const saved = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at,
    sections: { ...row.sections, packageDraft: { ...row.sections.packageRecord, Summary: summary, Body: body } },
    reviewStatus: "needs_review"
  });
  assert.equal(saved.status, 200);
  assert.equal(row.body, previousBody, "Saving a draft preserves the approved passage.");
  assert.equal(saved.payload.rows[0].sections.packageDraft.Body, body);
  const published = await approveSavedPackage(saved.payload.rows[0]);
  assert.equal(published.status, 200, JSON.stringify(published.payload));
  assert.equal(row.status, "LIVE");
  assert.equal(row.summary, summary, "Sign Off must publish the capitalized Summary field.");
  assert.equal(row.body, body, "Sign Off must publish the capitalized Body field.");
  assert.equal(row.sections.body_you, body);
  assert.equal(row.sections.body_they, body);
  assert.equal(row.sections.packageRecord.Body, body);
  assert.equal(row.sections.packageDraft, undefined);
  // This single-row store models the returned live target after revision
  // publication; the real target retains its original feed identity.
  row.mode = "feed";
}
// Exercise the authenticated package path with the final owner CSV. A saved
// proposal cannot transfer authorship to the previous published version.
{
  const previous = structuredClone(row);
  const { buildRows } = await import("./seed-published-calendar-aspect-content-studio.mjs");
  const source = buildRows().find(r => r.content_key === previous.content_key);
  const record = { ...previous.sections.packageRecord, BodyA: "mercury", BodyB: "mars",
    AspectType: "sextile", owner_approved: true, studio_provenance: source.sections.packageRecord.studio_provenance };
  row.sections.packageRecord = record;
  const saved = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at, ownerAuthoredWording: true, reviewStatus: "needs_review",
    sections: { ...row.sections, packageDraft: { ...record, Body: source.body, Summary: "" } }
  });
  assert.equal(saved.status, 200);
  assert.equal(row.body, previous.body);
  assert.equal(row.sections.packageRecord.owner_authored, undefined);
  const published = await approveSavedPackage(saved.payload.rows[0]);
  assert.equal(published.status, 200);
  assert.equal(row.body, source.body);
  assert.equal(row.summary, "");
  assert.equal(row.sections.packageRecord.owner_authored, true);
  for (const field of ["body_you", "body_they"]) {
    assert.equal(row.sections[field], source.body);
    assert.equal(row.sections.packageRecord[field + "_authorship"], "owner_authored");
  }
  row = previous;
}
// A retained Calendar source can contain a banned word the editor is replacing.
// Draft validation must check the proposal, then publication must promote it.
{
  const publishedCalendarRow = structuredClone(row);
  const retained = "Handle something before frustration has to become the main engine.";
  const replacement = "Under the Moon trine Mars, you are armed with the audacity to ask for exactly what you want. Instead of letting minor frustrations simmer into arguments, speak up now. Instead of hoping someone notices you’re carrying too much, ask for a lifeline. You don’t need to wait until you're angry to set a firm boundary, and you don’t have to reach the point of burnout to deserve support. Channel this assertive energy to initiate the conversation you’ve been avoiding, or to dive into a passion project that excites you. Just remember: having extra energy isn't an invitation for others to drain it.";
  const exactRecord = {
    contentKey: "sky.aspect.moon.trine.mars", Headline: "Moon Trine Mars",
    Summary: "Action becomes easier.", Body: retained,
    content_role: "full_copy", review_status: "approved",
    render_policy: "content-studio-exact-sky-aspect-v1", studio_content_type: "aspect",
    studio_editable_fields: [{ path: "Summary" }, { path: "Body" }]
  };
  row = {
    ...publishedCalendarRow, content_key: exactRecord.contentKey, status: "LIVE", lane: "serving", review_state: null,
    event_type: "sky-aspect-owner-approved-exact", headline: exactRecord.Headline,
    summary: exactRecord.Summary, body: retained,
    sections: { packageRecord: exactRecord, packageOriginalRecord: structuredClone(exactRecord), body_you: retained, body_they: retained },
    facts: { fallbackArchitectureV3: true, content_role: "full_copy", review_status: "approved" },
    source_snapshot: { sourcePackage: "tldrastro-fallback-architecture-v3", contentStudioExactAspect: true, exactSkyAspectIdentity: { a: "moon", aspect: "trine", b: "mars" }, content_role: "full_copy", review_status: "approved" }
  };
  const savedVersion = row.updated_at;
  const saved = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: savedVersion,
    sections: { ...row.sections, packageDraft: { ...exactRecord, Body: replacement } },
    reviewStatus: "needs_review"
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.payload));
  assert.equal(row.body, retained, "Saving the replacement must keep the original body.");
  assert.equal(row.sections.packageRecord.Body, retained);
  assert.equal(row.sections.packageDraft.Body, replacement);
  assert.equal(row.summary, exactRecord.Summary);
  const stale = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: savedVersion,
    sections: { ...row.sections, packageDraft: { ...exactRecord, Body: `${replacement} Stale write.` } },
    reviewStatus: "needs_review"
  });
  assert.equal(stale.status, 409, JSON.stringify(stale.payload));
  assert.equal(row.sections.packageDraft.Body, replacement, "A stale draft save must not replace the current proposal.");
  const bannedDraft = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at,
    sections: { ...row.sections, packageDraft: { ...exactRecord, Body: "The engine starts." } },
    reviewStatus: "needs_review"
  });
  assert.equal(bannedDraft.status, 400, JSON.stringify(bannedDraft.payload));
  assert.match(bannedDraft.payload.error, /^packageDraft\.Body contains banned word "engine"\./u);
  assert.equal(row.body, retained);
  assert.equal(row.sections.packageDraft.Body, replacement);
  const emDashDraft = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at,
    sections: { ...row.sections, packageDraft: { ...exactRecord, Body: "New copy—draft." } },
    reviewStatus: "needs_review"
  });
  assert.equal(emDashDraft.status, 400, JSON.stringify(emDashDraft.payload));
  assert.match(emDashDraft.payload.error, /^packageDraft\.Body contains an em dash\./u);
  assert.equal(row.sections.packageDraft.Body, replacement);
  const published = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at, ownerAction: "approve-package-revision"
  });
  assert.equal(published.status, 200, JSON.stringify(published.payload));
  assert.equal(row.body, replacement, "Publication must promote the reviewed replacement.");
  assert.equal(row.sections.packageRecord.Body, replacement);
  assert.equal(row.sections.body_you, replacement);
  assert.equal(row.sections.body_they, replacement);
  assert.equal(row.sections.packageDraft, undefined);
  assert.equal(row.body.includes("engine"), false);
  row = publishedCalendarRow;
}
// Lunar Calendar articles use their authored key and lowercase body field.
const moonRecord = JSON.parse(readFileSync(new URL("../apps/web/src/content/fallbackArchitectureV3/source-rows/transit-synastry-rows-v1.json", import.meta.url))).authoredCards
  .find((item) => item.contentKey === "authored/calendar-weekly-moon/libra/variant-2");
assert.ok(moonRecord);
row = {
  ...row, content_key: moonRecord.contentKey, body: moonRecord.body,
  event_type: "fallback-hook", mode: "in_depth", status: "LIVE", lane: "serving", review_state: null,
  sections: { packageRecord: structuredClone(moonRecord) },
  facts: { fallbackArchitectureV3: true, content_role: "full_copy", review_status: "approved_reuse" },
  source_snapshot: { sourcePackage: "tldrastro-fallback-architecture-v3", content_role: "full_copy", review_status: "approved_reuse" }
};
for (const revision of [1, 2]) {
  const original = row.body;
  const body = `${moonRecord.body}\nQA revision ${revision}.`;
  const saved = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at,
    sections: { ...row.sections, packageDraft: { ...row.sections.packageRecord, body } },
    reviewStatus: "needs_review"
  });
  assert.equal(saved.status, 200);
  assert.equal(row.body, original);
  assert.equal(saved.payload.rows[0].sections.packageDraft.body, body);
  const published = await approveSavedPackage(saved.payload.rows[0]);
  assert.equal(published.status, 200, JSON.stringify(published.payload));
  assert.equal(row.content_key, moonRecord.contentKey);
  assert.equal(row.body, body);
  assert.equal(row.sections.packageRecord.body, body);
  assert.equal(row.sections.packageDraft, undefined);
  const reader = await loadLiveGeneratedContentForKeys([moonRecord.contentKey]);
  assert.equal(reader.get(moonRecord.contentKey)?.body, body);
}
row = beforeCalendar;

console.log(JSON.stringify({
  adminReadBack: readBack.payload.rows[0].body,
  contentKey,
  draftHiddenFromReader: hiddenFromReader.size === 0,
  readerReadBack: readerContent.get(contentKey)?.body,
  status: "PASS",
  unauthorizedWriteBlocked: unauthorized.status === 401
}, null, 2));

// Repeat save, publish, edit, and save again with the real editor wire shape.
packageRevisions.clear();
row = { ...packageRegressionBaseline, updated_at: row.updated_at,
  sections: { packageRecord: { ...packageRegressionBaseline.sections.packageRecord, headline: "Original title", summary: "Original purpose", editorial_notes: "Original notes" } } };
for (const [field, value] of [["body_you", "First revised copy."], ["summary", "Updated purpose"], ["headline", "Updated title"], ["editorial_notes", "Updated editor notes"], ["body_you", "Second revised copy."]]) {
  const result = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at,
    sections: { ...row.sections, packageDraft: { ...row.sections.packageRecord, [field]: value } },
    reviewStatus: "needs_review"
  });
  assert.equal(result.status, 200, `The editor must be able to save ${field}: ${JSON.stringify(result.payload)}`);
  assert.equal(result.payload.rows[0].sections.packageDraft[field], value);
  const published = await approveSavedPackage(result.payload.rows[0]);
  assert.equal(published.status, 200, JSON.stringify(published.payload));
  assert.equal(published.payload.rows[0].sections.packageRecord[field], value);
}
const stale = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id, expectedUpdatedAt: "2000-01-01T00:00:00.000Z", body: "Do not overwrite a newer edit."
});
assert.equal(stale.status, 409);
const readonly = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id, expectedUpdatedAt: row.updated_at,
  sections: { ...row.sections, packageDraft: { ...row.sections.packageRecord, content_role: "template" } }
});
assert.notEqual(readonly.status, 200, "Structural fields must remain protected.");
const selectedSources = await invokeApi("GET", "/api/admin/generated-content?status=all&contentKeys=fallback-hook%2Fplanet-best%2Furanus&contentKeys=fallback-hook%2Fnatal-you-placement-sign-final%2Furanus%2Fscorpio");
assert.equal(selectedSources.status, 200);
assert(selectedSources.payload.rows.some((source) => source.content_key === "fallback-hook/natal-you-placement-sign-final/uranus/scorpio"));
console.log("PASS: repeat-save metadata, publish, stale-write rejection, structure protection, and package source starters");

// Full lifecycle through the actual handler, including reopen and repeat save.
row = structuredClone(readBack.payload.rows[0]);
const liveDelete = await invokeApi("DELETE", `/api/admin/generated-content?id=${row.id}`);
assert.equal(liveDelete.status, 409);
for (const status of ["DRAFT", "REVIEWED", "LIVE", "ARCHIVED", "DRAFT"]) {
  const result = await invokeApi("PATCH", "/api/admin/generated-content", {
    id: row.id, expectedUpdatedAt: row.updated_at, status, lane: "serving", reviewState: null
  });
  assert.equal(result.status, 200, JSON.stringify(result.payload));
  assert.equal(row.status, status);
  const reopened = await invokeApi("GET", `/api/admin/generated-content?id=${row.id}&status=all&visibility=all`);
  assert.equal(reopened.payload.rows[0].status, status);
}
for (const body of ["QA edit after restore.", "QA second edit after restore."]) {
  const result = await invokeApi("PATCH", "/api/admin/generated-content", { id: row.id, expectedUpdatedAt: row.updated_at, body });
  assert.equal(result.status, 200);
  assert.equal(row.body, body);
}
const staleDelete = await invokeApi("DELETE", `/api/admin/generated-content?id=${row.id}&expectedUpdatedAt=2000-01-01T00%3A00%3A00.000Z`);
assert.equal(staleDelete.status, 409);
const deletedId = row.id;
const deletedVersion = row.updated_at;
const deleted = await invokeApi("DELETE", `/api/admin/generated-content?id=${row.id}&expectedUpdatedAt=${encodeURIComponent(row.updated_at)}`);
assert.equal(deleted.status, 200);
assert.equal((await invokeApi("GET", `/api/admin/generated-content?id=${deletedId}&status=all`)).payload.rows.length, 0);
assert.equal((await invokeApi("DELETE", `/api/admin/generated-content?id=${deletedId}&expectedUpdatedAt=${encodeURIComponent(deletedVersion)}`)).status, 404);
row = structuredClone(packageRegressionBaseline);
for (const action of ["archive", "restore"]) {
  const result = await invokeApi("PATCH", "/api/admin/generated-content", { id: row.id, expectedUpdatedAt: row.updated_at, sourceLifecycleAction: action });
  assert.equal(result.status, 200, JSON.stringify(result.payload));
  assert.equal(row.status, action === "archive" ? "ARCHIVED" : "DRAFT");
  assert.equal(row.sections.packageRecord.body_you, packageRegressionBaseline.sections.packageRecord.body_you);
}
console.log("PASS: read/reopen, draft/review/publish/archive/restore, repeat-save after restore, guarded hard delete, and package lifecycle");

// Starting another draft from the live row must not overwrite pending work.
row = { ...packageRegressionBaseline, status: "LIVE", mode: "feed", target_date: null,
  sections: { packageRecord: exactRecord }, content_key: exactRecord.contentKey };
const normalFetch = globalThis.fetch;
let revisionCreates = 0;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  if (url.searchParams.get("mode") === "eq.studio-draft") {
    return Response.json([{ id: "other-editors-revision", status: "DRAFT", updated_at: row.updated_at }]);
  }
  if (init.method === "POST") revisionCreates += 1;
  return normalFetch(input, init);
};
const parallelRevision = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id, expectedUpdatedAt: row.updated_at,
  sections: { ...row.sections, packageDraft: { ...exactRecord, Body: "Conflicting new draft." } }, reviewStatus: "needs_review"
});
assert.equal(parallelRevision.status, 409, JSON.stringify(parallelRevision.payload));
assert.equal(revisionCreates, 0, "Existing pending copy must not be sent to an upsert.");
globalThis.fetch = normalFetch;
console.log("PASS: another editor's pending revision is preserved");
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  if (url.searchParams.get("mode") === "eq.studio-draft") return Response.json([]);
  if (init.method === "POST") {
    assert.match(init.headers.prefer, /resolution=ignore-duplicates/);
    return Response.json([]); // Another request inserted the revision after lookup.
  }
  return normalFetch(input, init);
};
const creationRace = await invokeApi("PATCH", "/api/admin/generated-content", {
  id: row.id, expectedUpdatedAt: row.updated_at,
  sections: { ...row.sections, packageDraft: { ...exactRecord, Body: "Concurrent first save." } }, reviewStatus: "needs_review"
});
assert.equal(creationRace.status, 409, JSON.stringify(creationRace.payload));
globalThis.fetch = normalFetch;
console.log("PASS: simultaneous first revision insert cannot replace another save");

const natalKey = "fallback-hook/natal-aspect-lived/lilith/square/ascendant";
row = { ...row, id: "qa-new-natal-aspect", content_key: natalKey, provider: "tldrastro-fallback-architecture-v3", status: "DRAFT", lane: "reference", review_state: "needs-review", mode: "in_depth", surface: "you", event_type: "fallback-hook", block_type: "fallback_hook", body: "QA natal aspect opening. QA natal aspect ending.", sections: { packageRecord: { contentKey: natalKey, content_role: "full_copy", grammar_frame: "complete_sentence", reader_only: true, render_policy: "reader-only-exact-lived-v1", review_status: "needs_review", body: "QA natal aspect opening. QA natal aspect ending.", body_they: "{{Name}} receives the QA natal aspect." } }, facts: { fallbackArchitectureV3: true, review_status: "needs_review" }, source_snapshot: { sourcePackage: "tldrastro-fallback-architecture-v3", review_status: "needs_review" } };
const pendingNatalRecord = structuredClone(row.sections.packageRecord);
row.sections.packageRecord.body = "";
row.sections.packageRecord.body_they = "";
const emptyNatal = await invokeApi("PATCH", "/api/admin/generated-content", { id: row.id, expectedUpdatedAt: row.updated_at, reviewStatus: "approved" });
assert.equal(emptyNatal.status, 400, "Empty natal drafts must not return a successful publication.");
assert.equal(row.status, "DRAFT");
row.sections.packageRecord = pendingNatalRecord;
const approvedNatal = await invokeApi("PATCH", "/api/admin/generated-content", { id: row.id, expectedUpdatedAt: row.updated_at, reviewStatus: "approved" });
assert.equal(approvedNatal.status, 200, JSON.stringify(approvedNatal.payload));
assert.equal(row.sections.packageRecord.approval.approvalLevel, "exact_owner_approved");
assert.match(row.sections.packageRecord.approval.payloadSha256, /^[a-f0-9]{64}$/);
globalThis.fetch = async (input, init) => String(input).includes("/rpc/content_runtime_revision") ? Response.json(row.updated_at) : normalFetch(input, init);
const natalBundle = await runtime.loadFallbackArchitectureV3DashboardBundle();
assert.equal(natalBundle?.rowsFile.hookRows.some((item) => item.contentKey === natalKey), true, "The actual reader loader must accept the newly published aspect.");
runtime.installFallbackArchitectureV3Bundle(natalBundle);
assert.equal(runtime.fallbackRendererV3.renderNatalAspect({ planetA: "lilith", aspect: "square", planetB: "ascendant", voice: "you" }).body, row.body, "The shipped reader must render the exact saved passage, including its ending.");
globalThis.fetch = normalFetch;
console.log("PASS: new natal aspect explicit approval receipt, actual reader loader, and shipped resolver render");

const { transitNatalExactSourceDraft } = await import('../apps/admin/src/transitNatalSources.ts');
for (const selection of [
  { planet: 'sun', natalPoint: 'south-node', aspect: 'opposition' },
  { planet: 'sun', natalPoint: 'sun', aspect: 'conjunction' },
  { planet: 'uranus', natalPoint: 'uranus', aspect: 'conjunction' },
  { planet: 'mars', natalPoint: 'moon', aspect: 'conjunction', sign: 'cancer', transitHouse: '2', natalHouse: '2' }
]) {
  const draft = transitNatalExactSourceDraft(selection);
  const copy = `QA exact ${selection.planet} transit opening.\n\nQA exact ${selection.natalPoint} transit ending.`;
  const they = '{{Name}} receives a complete QA exact transit passage.';
  const record = { ...draft.sections.packageRecord, body: copy, ...(!draft.contentKey.startsWith('authored/transit-return/') ? { body_you: copy, body_they: they } : {}) };
  row = { ...row, id: `qa-transit-${selection.planet}-${selection.natalPoint}${selection.sign ? `-${selection.sign}` : ''}`, content_key: draft.contentKey, provider: 'tldrastro-fallback-architecture-v3', status: 'DRAFT', lane: 'reference', review_state: 'needs-review', mode: 'in_depth', surface: 'you', event_type: 'fallback-hook', block_type: 'fallback_hook', body: copy, sections: { packageRecord: record }, facts: { ...draft.facts, review_status: 'needs_review' }, source_snapshot: draft.sourceSnapshot };
  const approved = await invokeApi('PATCH', '/api/admin/generated-content', { id: row.id, expectedUpdatedAt: row.updated_at, reviewStatus: 'approved' });
  assert.equal(approved.status, 200, JSON.stringify(approved.payload));
  assert.equal(row.sections.packageRecord.approval?.approvalLevel, 'exact_owner_approved', `${draft.contentKey}: Approve & publish must stamp Friends-accepted approval`);
  globalThis.fetch = async (input, init) => String(input).includes('/rpc/content_runtime_revision') ? Response.json(row.updated_at) : normalFetch(input, init);
  const bundle = await runtime.loadFallbackArchitectureV3DashboardBundle();
  assert.ok(bundle?.transitLib.authoredCards.some(item => item.contentKey === draft.contentKey), `New exact source reaches real reader loader: ${draft.contentKey}`);
  runtime.installFallbackArchitectureV3Bundle(bundle);
  const rendered = draft.contentKey.startsWith('authored/transit-return/')
    ? runtime.transitSynastryFallbackRendererV3.renderTransitReturn({ planet: selection.planet })
    : runtime.transitSynastryFallbackRendererV3.renderTransitAspect({
      transiting: selection.planet,
      natal: selection.natalPoint,
      aspect: selection.aspect,
      voice: 'you',
      sign: selection.sign ?? 'virgo',
      transitHouse: selection.transitHouse,
      natalHouse: selection.natalHouse
    });
  assert.equal(rendered.body, copy);
  assert.equal(rendered.contentKey, draft.contentKey);
  assert.equal(runtime.fallbackV3ApprovalLevelForContentKey(draft.contentKey), 'exact_owner_approved');
  globalThis.fetch = normalFetch;
}

const sixPartDraft = transitNatalExactSourceDraft({
  planet: 'mars', natalPoint: 'moon', aspect: 'conjunction', sign: 'cancer', transitHouse: '2', natalHouse: '2'
});
const sixPartYou = 'QA six-part You opening.\n\nQA six-part You ending.';
const sixPartThey = '{{Name}} receives the QA six-part Friend passage.';
const createdApprovedSixPart = await invokeApi('POST', '/api/admin/generated-content', {
  contentKey: sixPartDraft.contentKey,
  surface: 'you',
  mode: 'in_depth',
  eventType: 'fallback-hook',
  blockType: 'fallback_hook',
  headline: sixPartDraft.headline,
  body: sixPartYou,
  reviewStatus: 'approved',
  sections: {
    packageRecord: {
      ...sixPartDraft.sections.packageRecord,
      body: sixPartYou,
      body_you: sixPartYou,
      body_they: sixPartThey,
      review_status: 'approved'
    }
  },
  facts: { ...sixPartDraft.facts, fallbackArchitectureV3: true },
  sourceSnapshot: { ...sixPartDraft.sourceSnapshot, review_status: 'approved' }
});
assert.equal(createdApprovedSixPart.status, 200, JSON.stringify(createdApprovedSixPart.payload));
assert.equal(createdApprovedSixPart.payload.rows[0].status, 'LIVE', 'Approve & publish on a new six-part situation must publish on first save.');
assert.equal(createdApprovedSixPart.payload.rows[0].lane, 'serving');
assert.equal(createdApprovedSixPart.payload.rows[0].sections.packageRecord.approval.approvalLevel, 'exact_owner_approved');
globalThis.fetch = async (input, init) => String(input).includes('/rpc/content_runtime_revision') ? Response.json(row.updated_at) : normalFetch(input, init);
const sixPartBundle = await runtime.loadFallbackArchitectureV3DashboardBundle();
assert.ok(sixPartBundle?.transitLib.authoredCards.some((item) => item.contentKey === sixPartDraft.contentKey));
runtime.installFallbackArchitectureV3Bundle(sixPartBundle);
const sixPartRendered = runtime.transitSynastryFallbackRendererV3.renderTransitAspect({
  transiting: 'mars', natal: 'moon', aspect: 'conjunction', sign: 'cancer', transitHouse: '2', natalHouse: '2', voice: '{{Name}}'
});
assert.equal(sixPartRendered.contentKey, sixPartDraft.contentKey);
assert.match(sixPartRendered.body, /QA six-part Friend passage/);
assert.equal(runtime.fallbackV3ApprovalLevelForContentKey(sixPartDraft.contentKey), 'exact_owner_approved');
assert.equal(runtime.isFriendsAcceptedApprovalLevel(runtime.fallbackV3ApprovalLevelForContentKey(sixPartDraft.contentKey)), true);
globalThis.fetch = normalFetch;

const incompleteSixPart = await invokeApi('POST', '/api/admin/generated-content', {
  contentKey: 'authored/transit-aspect/mars/moon/conjunction/leo/3/3',
  surface: 'you',
  mode: 'in_depth',
  eventType: 'fallback-hook',
  blockType: 'fallback_hook',
  headline: 'Mars conjunct Moon · leo houses 3/3',
  body: sixPartYou,
  reviewStatus: 'approved',
  sections: {
    packageRecord: {
      ...sixPartDraft.sections.packageRecord,
      contentKey: 'authored/transit-aspect/mars/moon/conjunction/leo/3/3',
      body: sixPartYou,
      body_you: sixPartYou,
      body_they: '   ',
      review_status: 'approved'
    }
  },
  facts: { ...sixPartDraft.facts, fallbackArchitectureV3: true, sign: 'leo', transitHouse: '3', natalHouse: '3' },
  sourceSnapshot: { ...sixPartDraft.sourceSnapshot, review_status: 'approved' }
});
assert.equal(incompleteSixPart.status, 400, JSON.stringify(incompleteSixPart.payload));
assert.match(String(incompleteSixPart.payload.error), /You and Friend/);

const draftOnlySixPart = transitNatalExactSourceDraft({
  planet: 'venus', natalPoint: 'moon', aspect: 'conjunction', sign: 'taurus', transitHouse: '1', natalHouse: '1'
});
const draftOnlyYou = 'QA draft-only You opening.\n\nQA draft-only You ending.';
const draftOnlyThey = '{{Name}} receives the QA draft-only Friend passage.';
const savedDraftOnlySixPart = await invokeApi('POST', '/api/admin/generated-content', {
  contentKey: draftOnlySixPart.contentKey,
  surface: 'you',
  mode: 'in_depth',
  eventType: 'fallback-hook',
  blockType: 'fallback_hook',
  headline: draftOnlySixPart.headline,
  body: draftOnlyYou,
  reviewStatus: 'needs_review',
  sections: {
    packageRecord: {
      ...draftOnlySixPart.sections.packageRecord,
      body: draftOnlyYou,
      body_you: draftOnlyYou,
      body_they: draftOnlyThey
    }
  },
  facts: { ...draftOnlySixPart.facts, fallbackArchitectureV3: true },
  sourceSnapshot: draftOnlySixPart.sourceSnapshot
});
assert.equal(savedDraftOnlySixPart.status, 200, JSON.stringify(savedDraftOnlySixPart.payload));
assert.equal(savedDraftOnlySixPart.payload.rows[0].content_key, draftOnlySixPart.contentKey, 'Six-part saves must keep the eight-part situation key.');
const stealThreePart = await invokeApi('PATCH', '/api/admin/generated-content', {
  id: savedDraftOnlySixPart.payload.rows[0].id,
  expectedUpdatedAt: savedDraftOnlySixPart.payload.rows[0].updated_at,
  contentKey: 'authored/transit-aspect/venus/moon/conjunction'
});
assert.ok([400, 409].includes(stealThreePart.status), JSON.stringify(stealThreePart.payload));
assert.match(String(stealThreePart.payload.error), /cannot change|cannot be changed/u);
assert.equal(row.content_key, draftOnlySixPart.contentKey, 'PATCH must not retarget a six-part row onto a three-part key.');
assert.equal(savedDraftOnlySixPart.payload.rows[0].status, 'DRAFT');
assert.equal(savedDraftOnlySixPart.payload.rows[0].sections.packageRecord.approval, undefined, 'Save must not stamp owner approval.');
assert.equal(savedDraftOnlySixPart.payload.rows[0].facts.review_status, 'needs_review');

const approvedSavedSixPart = await invokeApi('PATCH', '/api/admin/generated-content', {
  id: savedDraftOnlySixPart.payload.rows[0].id,
  expectedUpdatedAt: savedDraftOnlySixPart.payload.rows[0].updated_at,
  reviewStatus: 'approved'
});
assert.equal(approvedSavedSixPart.status, 200, JSON.stringify(approvedSavedSixPart.payload));
assert.equal(approvedSavedSixPart.payload.rows[0].status, 'LIVE');
assert.equal(approvedSavedSixPart.payload.rows[0].content_key.split('/').length, 8);
assert.equal(approvedSavedSixPart.payload.rows[0].sections.packageRecord.approval.approvalLevel, 'exact_owner_approved');

const slotSixPart = transitNatalExactSourceDraft({
  planet: 'mars', natalPoint: 'north-node', aspect: 'sextile', sign: 'cancer', transitHouse: '6', natalHouse: '8'
});
const slotYou = 'Sharing control is bound to feel awkward at first. With Mars {{aspectWord}} your North Node until {{untilDate}}, your goal is courage, not comfort.';
const slotThey = '{{Name}} is charting new ground. With Mars {{aspectWord}} their North Node until {{untilDate}}, remind them their goal is courage, not comfort.';
const createdSlotSixPart = await invokeApi('POST', '/api/admin/generated-content', {
  contentKey: slotSixPart.contentKey,
  surface: 'you',
  mode: 'in_depth',
  eventType: 'fallback-hook',
  blockType: 'fallback_hook',
  headline: slotSixPart.headline,
  body: '',
  reviewStatus: 'needs_review',
  sections: {
    packageRecord: {
      ...slotSixPart.sections.packageRecord,
      body: '',
      body_you: slotYou,
      body_they: slotThey
    }
  },
  facts: { ...slotSixPart.facts, fallbackArchitectureV3: true },
  sourceSnapshot: slotSixPart.sourceSnapshot
});
assert.equal(createdSlotSixPart.status, 200, JSON.stringify(createdSlotSixPart.payload));
const revisedSlotThey = '{{Name}} is charting new ground, and that always feels awkward at the start. With Mars {{aspectWord}} their North Node until {{untilDate}}, remind them their goal is courage, not comfort.';
const publishedSlotSixPart = await invokeApi('PATCH', '/api/admin/generated-content', {
  id: createdSlotSixPart.payload.rows[0].id,
  expectedUpdatedAt: createdSlotSixPart.payload.rows[0].updated_at,
  body: slotYou,
  reviewStatus: 'approved',
  sections: {
    packageRecord: createdSlotSixPart.payload.rows[0].sections.packageRecord,
    packageDraft: {
      ...createdSlotSixPart.payload.rows[0].sections.packageRecord,
      body: slotYou,
      body_you: slotYou,
      body_they: revisedSlotThey
    }
  }
});
assert.equal(publishedSlotSixPart.status, 200, JSON.stringify(publishedSlotSixPart.payload));
assert.equal(publishedSlotSixPart.payload.rows[0].status, 'LIVE');
assert.equal(publishedSlotSixPart.payload.rows[0].sections.packageDraft, undefined);
assert.equal(publishedSlotSixPart.payload.rows[0].sections.packageRecord.body_they, revisedSlotThey);
assert.equal(publishedSlotSixPart.payload.rows[0].sections.packageRecord.approval.approvalLevel, 'exact_owner_approved');
assert.doesNotMatch(String(publishedSlotSixPart.payload.error ?? ''), /unresolved placeholder/);

const saveThenPublishSixPart = transitNatalExactSourceDraft({
  planet: 'venus', natalPoint: 'sun', aspect: 'trine', sign: 'leo', transitHouse: '5', natalHouse: '1'
});
const saveThenPublishYou = 'You may want the applause to land while Venus {{aspectWord}} your Sun until {{untilDate}}.';
const saveThenPublishThey = '{{Name}} may want the applause to land while Venus {{aspectWord}} their Sun until {{untilDate}}.';
const createdSaveThenPublish = await invokeApi('POST', '/api/admin/generated-content', {
  contentKey: saveThenPublishSixPart.contentKey,
  surface: 'you',
  mode: 'in_depth',
  eventType: 'fallback-hook',
  blockType: 'fallback_hook',
  headline: saveThenPublishSixPart.headline,
  body: '',
  reviewStatus: 'needs_review',
  sections: {
    packageRecord: {
      ...saveThenPublishSixPart.sections.packageRecord,
      body: '',
      body_you: saveThenPublishYou,
      body_they: saveThenPublishThey
    }
  },
  facts: { ...saveThenPublishSixPart.facts, fallbackArchitectureV3: true },
  sourceSnapshot: saveThenPublishSixPart.sourceSnapshot
});
assert.equal(createdSaveThenPublish.status, 200, JSON.stringify(createdSaveThenPublish.payload));
assert.equal(createdSaveThenPublish.payload.rows[0].status, 'DRAFT', 'Save must not auto-publish a six-part write-up.');
const savedSaveThenPublish = await invokeApi('PATCH', '/api/admin/generated-content', {
  id: createdSaveThenPublish.payload.rows[0].id,
  expectedUpdatedAt: createdSaveThenPublish.payload.rows[0].updated_at,
  body: saveThenPublishYou,
  reviewStatus: 'needs_review',
  sections: {
    packageRecord: createdSaveThenPublish.payload.rows[0].sections.packageRecord,
    packageDraft: {
      ...createdSaveThenPublish.payload.rows[0].sections.packageRecord,
      body: saveThenPublishYou,
      body_you: saveThenPublishYou,
      body_they: saveThenPublishThey
    }
  }
});
assert.equal(savedSaveThenPublish.status, 200, JSON.stringify(savedSaveThenPublish.payload));
assert.equal(savedSaveThenPublish.payload.rows[0].status, 'DRAFT');
const publishedSaveThenPublish = await invokeApi('PATCH', '/api/admin/generated-content', {
  id: savedSaveThenPublish.payload.rows[0].id,
  expectedUpdatedAt: savedSaveThenPublish.payload.rows[0].updated_at,
  ownerAction: 'approve-package-revision'
});
assert.equal(publishedSaveThenPublish.status, 200, JSON.stringify(publishedSaveThenPublish.payload));
assert.equal(publishedSaveThenPublish.payload.rows[0].status, 'LIVE');
assert.equal(publishedSaveThenPublish.payload.rows[0].sections.packageDraft, undefined);
assert.equal(publishedSaveThenPublish.payload.rows[0].sections.packageRecord.body_you, saveThenPublishYou);
assert.equal(publishedSaveThenPublish.payload.rows[0].sections.packageRecord.body_they, saveThenPublishThey);
assert.equal(publishedSaveThenPublish.payload.rows[0].sections.packageRecord.approval.approvalLevel, 'exact_owner_approved');
assert.doesNotMatch(String(publishedSaveThenPublish.payload.error ?? ''), /unresolved placeholder/);

const proposalSixPart = transitNatalExactSourceDraft({
  planet: 'jupiter', natalPoint: 'moon', aspect: 'conjunction', sign: 'cancer', transitHouse: '4', natalHouse: '4'
});
const proposalYou = 'QA proposal You opening.\n\nQA proposal You ending.';
const proposalThey = '{{Name}} receives the QA proposal Friend passage.';
const createdProposalSixPart = await invokeApi('POST', '/api/admin/generated-content', {
  contentKey: proposalSixPart.contentKey,
  surface: 'you',
  mode: 'in_depth',
  eventType: 'fallback-hook',
  blockType: 'fallback_hook',
  headline: proposalSixPart.headline,
  body: proposalYou,
  reviewStatus: 'approved',
  sections: {
    packageRecord: {
      ...proposalSixPart.sections.packageRecord,
      body: proposalYou,
      body_you: proposalYou,
      body_they: proposalThey
    },
    packageDraft: {
      ...proposalSixPart.sections.packageRecord,
      body: proposalYou,
      body_you: proposalYou,
      body_they: proposalThey
    }
  },
  facts: { ...proposalSixPart.facts, fallbackArchitectureV3: true },
  sourceSnapshot: { ...proposalSixPart.sourceSnapshot, review_status: 'approved' }
});
assert.equal(createdProposalSixPart.status, 200, JSON.stringify(createdProposalSixPart.payload));
assert.equal(createdProposalSixPart.payload.rows[0].status, 'DRAFT', 'A packageDraft must not auto-publish.');
assert.equal(createdProposalSixPart.payload.rows[0].facts.review_status, 'needs_review');
assert.equal(createdProposalSixPart.payload.rows[0].sections.packageRecord.approval, undefined);
const publishedProposalSixPart = await invokeApi('PATCH', '/api/admin/generated-content', {
  id: createdProposalSixPart.payload.rows[0].id,
  expectedUpdatedAt: createdProposalSixPart.payload.rows[0].updated_at,
  ownerAction: 'approve-package-revision'
});
assert.equal(publishedProposalSixPart.status, 200, JSON.stringify(publishedProposalSixPart.payload));
assert.equal(publishedProposalSixPart.payload.rows[0].status, 'LIVE');
assert.equal(publishedProposalSixPart.payload.rows[0].content_key, proposalSixPart.contentKey);
assert.equal(publishedProposalSixPart.payload.rows[0].sections.packageDraft, undefined);
assert.equal(publishedProposalSixPart.payload.rows[0].sections.packageRecord.approval.approvalLevel, 'exact_owner_approved');

const liveUngatedKey = 'authored/transit-aspect/saturn/moon/conjunction/cancer/2/2';
const liveUngatedYou = 'QA restamp You opening.\n\nQA restamp You ending.';
const liveUngatedThey = '{{Name}} receives the QA restamp Friend passage.';
row = {
  ...row,
  id: 'qa-six-part-live-ungated',
  content_key: liveUngatedKey,
  provider: 'tldrastro-fallback-architecture-v3',
  status: 'LIVE',
  lane: 'serving',
  review_state: null,
  mode: 'in_depth',
  surface: 'you',
  event_type: 'fallback-hook',
  block_type: 'fallback_hook',
  body: liveUngatedYou,
  sections: {
    packageRecord: {
      contentKey: liveUngatedKey,
      content_role: 'full_copy',
      grammar_frame: 'complete_sentence',
      surface: 'transit-aspect',
      body: liveUngatedYou,
      body_you: liveUngatedYou,
      body_they: liveUngatedThey,
      reader_only: true,
      render_policy: 'personal-transit-exact-v1',
      review_status: 'approved'
    }
  },
  facts: { fallbackArchitectureV3: true, review_status: 'approved', readerServing: true },
  source_snapshot: { contentType: 'authored-content', contentSystem: 'fallback', content_role: 'full_copy', review_status: 'approved', sourcePackage: 'tldrastro-fallback-architecture-v3' }
};
const restampedSixPart = await invokeApi('PATCH', '/api/admin/generated-content', {
  id: row.id,
  expectedUpdatedAt: row.updated_at,
  reviewStatus: 'approved'
});
assert.equal(restampedSixPart.status, 200, JSON.stringify(restampedSixPart.payload));
assert.equal(restampedSixPart.payload.rows[0].content_key, liveUngatedKey);
assert.equal(restampedSixPart.payload.rows[0].status, 'LIVE');
assert.equal(restampedSixPart.payload.rows[0].sections.packageRecord.approval.approvalLevel, 'exact_owner_approved');
globalThis.fetch = async (input, init) => String(input).includes('/rpc/content_runtime_revision') ? Response.json(row.updated_at) : normalFetch(input, init);
const restampedBundle = await runtime.loadFallbackArchitectureV3DashboardBundle();
runtime.installFallbackArchitectureV3Bundle(restampedBundle);
const restampedRendered = runtime.transitSynastryFallbackRendererV3.renderTransitAspect({
  transiting: 'saturn', natal: 'moon', aspect: 'conjunction', sign: 'cancer', transitHouse: '2', natalHouse: '2', voice: 'Alisa P'
});
assert.equal(restampedRendered.contentKey, liveUngatedKey);
assert.match(restampedRendered.body, /QA restamp Friend passage/);
assert.equal(runtime.isFriendsAcceptedApprovalLevel(runtime.fallbackV3ApprovalLevelForContentKey(liveUngatedKey)), true);
globalThis.fetch = normalFetch;
console.log('PASS: new exact transit and return publication through actual API, reader loader, and shipped resolver.');

// Exact lookup must distinguish a missing record from a complete bundled original.
const { servingPackageRecords: receiptCatalog } = await import('../api/_lib/content-live-status.ts');
const { transitNatalPackagedSourceDraft } = await import('../apps/admin/src/transitNatalPackagedSource.ts');
const { renderTransitNatalPreviewState, normalizeTransitNatalPreviewInput } = await import('../api/admin/transit-natal-preview.ts');
const packageKey='authored/transit-aspect/sun/north-node/conjunction';
const lookup=await invokeApi('GET',`/api/admin/generated-content?status=all&visibility=all&contentKey=${encodeURIComponent(packageKey)}&includePackageSource=true`);
assert.equal(lookup.status,200,JSON.stringify(lookup.payload));
assert.equal(lookup.payload.rows.length,0);
assert.deepEqual(lookup.payload.packageSource,receiptCatalog.get(packageKey));
assert.equal((await invokeApi('GET','/api/admin/generated-content?includePackageSource=true')).status,400);
assert.equal((await invokeApi('GET','/api/admin/generated-content?includePackageSource=true&contentKey=a&contentKey=b')).status,400);
assert.equal((await invokeApi('GET','/api/admin/generated-content?includePackageSource=true&contentKey=a&contentKeys=b')).status,400);
assert.equal((await invokeApi('GET','/api/admin/generated-content?includePackageSource=true&contentKey=fallback-template/transit.house-event')).payload.packageSource,null);
assert.equal((await invokeApi('GET','/api/admin/generated-content?contentKey=authored/transit-aspect/lilith/north-node/trine&includePackageSource=true')).payload.packageSource,null);
for(const [key,selection] of [
 [packageKey,{planet:'sun',sign:'virgo',natalPoint:'north-node',aspect:'conjunction'}],
 ['fallback-hook/transit-effect-soft/lilith',{planet:'lilith',sign:'capricorn',natalPoint:'north-node',aspect:'trine'}],
 ['fallback-vocab/planet-topic/north-node',{planet:'lilith',sign:'capricorn',natalPoint:'north-node',aspect:'trine'}],
 ['fallback-hook/fog-note/variant-2',{planet:'neptune',sign:'aries',natalPoint:'sun',aspect:'opposition',variant:1}],
 ['authored/transit-aspect-insert/sun/midheaven/opposition',{planet:'sun',sign:'virgo',natalPoint:'midheaven',aspect:'opposition'}]
]) {
 const original=receiptCatalog.get(key);assert.ok(original,key);
 const draft=transitNatalPackagedSourceDraft(original,key);
 const created=await invokeApi('POST','/api/admin/generated-content',{...draft,id:undefined,eventType:'fallback-hook',reviewStatus:'needs_review'});
 assert.equal(created.status,200,JSON.stringify(created.payload));
 assert.equal(row.status,'DRAFT');assert.equal(row.lane,'reference');
 assert.deepEqual(row.sections.packageOriginalRecord,original,'Original package text is retained byte-for-byte');
 const reopened=await invokeApi('GET',`/api/admin/generated-content?status=all&visibility=all&contentKey=${encodeURIComponent(key)}&includePackageSource=true`);
 assert.deepEqual(reopened.payload.rows[0].sections.packageRecord,draft.sections.packageRecord);
 const field=typeof original.body_you==='string'?'body_you':'body';
 const content='Synthetic revised source passage.';
 const saved=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,expectedUpdatedAt:row.updated_at,sections:{...row.sections,packageDraft:{...row.sections.packageRecord,[field]:content}},reviewStatus:'needs_review'});
 assert.equal(saved.status,200,JSON.stringify(saved.payload));
 const preserved=structuredClone(row);
 const conflict=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,expectedUpdatedAt:'2000-01-01T00:00:00Z',body:'Stale overwrite'});
 assert.equal(conflict.status,409);assert.deepEqual(row,preserved);
 const published=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,expectedUpdatedAt:row.updated_at,ownerAction:'approve-package-revision'});
 assert.equal(published.status,200,JSON.stringify(published.payload));
 assert.equal(row.sections.packageRecord[field],content);assert.equal(row.status,'LIVE');
 const publication={content_key:key,state:'live',revision:1,row_id:row.id,row_updated_at:row.updated_at,updated_at:row.updated_at};
 const facts=normalizeTransitNatalPreviewInput(selection);
 const rendered=renderTransitNatalPreviewState(facts,[row],[publication]);
 assert.match(rendered.body,/Synthetic revised source passage/);
 assert.ok(rendered.paragraphs.some(p=>p.sources.some(ref=>ref.contentKey===key && ref.field===field)));
 for(const action of ['archive','restore']) {
  const changed=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,expectedUpdatedAt:row.updated_at,sourceLifecycleAction:action});
  assert.equal(changed.status,200,JSON.stringify(changed.payload));
  assert.equal(row.status,action==='archive'?'ARCHIVED':'DRAFT');
  let visible;try{visible=renderTransitNatalPreviewState(facts,[row],[{...publication,state:'retired'}]);}catch{}
  assert.ok(!visible || !visible.body.includes(content));
 }
}
console.log('PASS: targeted package lookup and exact/hook/vocabulary/append create-reopen-update-publish-archive-restore with actual handlers, source fields and stale-write protection.');

// New canonical families must publish through the same admission used by readers.
const admissionCases = [
 ['house-intro', 'authored/transit-house-intro/moon/1'],
 ['house-sign', 'authored/transit-house-sign/moon/1/aries'],
 ['synastry-exact', 'fallback-hook/synastry-pair/sun/venus/square']
];
const houseRecords = [];
for (const [label,key] of admissionCases) {
 const copy = `QA ${label} opening.\n\nQA ${label} ending.`;
 const reverseCopy = `QA reverse ${label} opening.\n\nQA reverse ${label} ending.`;
 row = { ...row, id: 'qa-'+label, content_key:key, provider:'tldrastro-fallback-architecture-v3', status:'DRAFT', lane:'reference', review_state:'needs-review', mode:'in_depth', surface:label==='synastry-exact'?'synastry':'you', event_type:'fallback-hook', block_type:'fallback_hook', body:copy, sections:{packageRecord:{contentKey:key,content_role:'full_copy',grammar_frame:'complete_sentence',body:copy,body_you:copy,body_they:reverseCopy,review_status:'needs_review'}},facts:{fallbackArchitectureV3:true,review_status:'needs_review'},source_snapshot:{sourcePackage:'tldrastro-fallback-architecture-v3',contentType:'authored-content',content_role:'full_copy',review_status:'needs_review'} };
 const pending = structuredClone(row);
 if (label==='synastry-exact') {
   row.sections.packageRecord.body_they='';
   const incomplete=structuredClone(row);
   const refused=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,expectedUpdatedAt:row.updated_at,reviewStatus:'approved'});
   assert.equal(refused.status,400,JSON.stringify(refused.payload));
   assert.deepEqual(row,incomplete,'An incomplete direction remains an unsigned draft.');
   row=structuredClone(pending);
 }
 const approved=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,expectedUpdatedAt:row.updated_at,reviewStatus:'approved'});
 assert.equal(approved.status,200,JSON.stringify(approved.payload));
 globalThis.fetch=async(input,init)=>String(input).includes('/rpc/content_runtime_revision')?Response.json(row.updated_at):normalFetch(input,init);
 const bundle=await runtime.loadFallbackArchitectureV3DashboardBundle();
 assert.ok([...(bundle?.transitLib?.authoredCards??[]),...(bundle?.rowsFile?.hookRows??[])].some(r=>r.contentKey===key),key);
 runtime.installFallbackArchitectureV3Bundle(bundle);
 if (label.startsWith('house')) houseRecords.push(...bundle.transitLib.authoredCards);
 else {
   for (const [a,b,expected] of [['sun','venus',copy],['venus','sun',reverseCopy]]) {
     const rendered=runtime.transitSynastryFallbackRendererV3.renderSynastryAspect({planetA:a,planetB:b,aspect:'square',otherName:'QA Friend'});
     assert.equal(bundle.rowsFile.hookRows.find(r=>r.contentKey===key)[a==='sun'?'body_you':'body_they'],expected,'Publication retains every source byte.');
     assert.equal(rendered.body,expected,'The token renderer retains the complete passage and its paragraph breaks.');
     assert.equal(rendered.contentKey,key);
     assert.equal(rendered.synastryTier,'exact-owner-approved');
   }
 }
 globalThis.fetch=normalFetch;
 // Rejected publications must not change the saved draft or any storage row.
 row={...pending,content_key:'authored/unsupported/qa-source',sections:{packageRecord:{...pending.sections.packageRecord,contentKey:'authored/unsupported/qa-source'}}};
 const before=structuredClone(row);
 const refused=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,expectedUpdatedAt:row.updated_at,reviewStatus:'approved'});
 assert.equal(refused.status,409,JSON.stringify(refused.payload));
 assert.match(refused.payload.error,/supported reader route/);
 assert.deepEqual(row,before);
 row.sections.packageDraft={...row.sections.packageRecord,body:'QA unsupported revision opening. QA unsupported revision ending.'};
 const beforeRevision=structuredClone(row);
 const refusedRevision=await invokeApi('PATCH','/api/admin/generated-content',{id:row.id,expectedUpdatedAt:row.updated_at,ownerAction:'approve-package-revision'});
 assert.equal(refusedRevision.status,409,JSON.stringify(refusedRevision.payload));
 assert.match(refusedRevision.payload.error,/supported reader route/);
 assert.deepEqual(row,beforeRevision,'A refused revision must remain available without a timestamp claim or publication write.');
}
runtime.installFallbackArchitectureV3Bundle({transitLib:{authoredCards:houseRecords},rowsFile:{hookRows:[],vocabularyRows:[]},templatesFile:{templates:[]}});
for (const voice of ['you','QA Friend']) {
 const rendered=runtime.transitSynastryFallbackRendererV3.renderTransitHouse({planet:'moon',house:1,sign:'aries',voice});
 assert.equal(rendered.body,houseRecords.map(r=>voice==='you'?r.body_you:r.body_they).join('\n\n'));
 assert.deepEqual(rendered.sourceKeys,houseRecords.map(r=>r.contentKey));
}
// Create and batch validation refuse unsupported package keys before writes.
const unsupportedWrite={contentKey:'fallback-hook/unsupported/qa-new',surface:'you',mode:'in_depth',eventType:'fallback-hook',reviewStatus:'approved',provider:'tldrastro-fallback-architecture-v3',sections:{packageRecord:{contentKey:'fallback-hook/unsupported/qa-new',content_role:'full_copy',review_status:'approved',body:'QA full passage.'}},sourceSnapshot:{sourcePackage:'tldrastro-fallback-architecture-v3',review_status:'approved'}};
let before=structuredClone(row);
assert.equal((await invokeApi('POST','/api/admin/generated-content',unsupportedWrite)).status,409);
assert.deepEqual(row,before);
const batch=await invokeApi('POST','/api/admin/generated-content',{rows:[{...unsupportedWrite,surface:'sky',status:'LIVE',lane:'serving',reviewState:null}]});
assert.equal(batch.status,409,JSON.stringify(batch.payload));
assert.deepEqual(row,before);
console.log('PASS: new House Transit and exact synastry publication, shipped full-copy/direction selection, and unsupported-key refusal.');

// A staged lunation absent from the bundled manifest must be publishable only
// through the saved, approved revision and must reach the shipped reader.
row = lunationPublicationDraft();
const originalLunationRecord = structuredClone(row.sections.packageOriginalRecord);
const lunarSaved = await invokeApi('PATCH', '/api/admin/generated-content', {
  id: row.id, expectedUpdatedAt: row.updated_at, reviewStatus: 'needs_review',
  sections: { ...row.sections, packageDraft: { ...row.sections.packageDraft, body: lunationRevision } }
});
assert.equal(lunarSaved.status, 200, JSON.stringify(lunarSaved.payload));
assert.equal(row.status, 'DRAFT');
assert.equal(row.sections.packageDraft.body, lunationRevision);
assert.equal(row.sections.packageRecord.body, lunationOriginal);
const lunarReopened = await invokeApi('GET', `/api/admin/generated-content?status=all&contentKey=${lunationKey}`);
assert.equal(lunarReopened.payload.rows[0].sections.packageDraft.body, lunationRevision);
const pendingLunation = structuredClone(row);
assert.equal(runtime.packageFallbackArchitectureV3CoreRows([row], { keys: [] }, () => true), null, 'A staged lunation must not serve before approval.');
const staleLunation = await invokeApi('PATCH', '/api/admin/generated-content', { id: row.id, expectedUpdatedAt: '2000-01-01T00:00:00.000Z', ownerAction: 'approve-package-revision' });
assert.equal(staleLunation.status, 409);
assert.deepEqual(row, pendingLunation);
const lunarPublished = await invokeApi('PATCH', '/api/admin/generated-content', { id: row.id, expectedUpdatedAt: row.updated_at, ownerAction: 'approve-package-revision' });
assert.equal(lunarPublished.status, 200, JSON.stringify(lunarPublished.payload));
assert.equal(row.status, 'LIVE');
assert.equal(row.body, lunationRevision);
assert.equal(row.sections.packageRecord.body, lunationRevision);
assert.deepEqual(row.sections.packageOriginalRecord, originalLunationRecord);
assert.equal(runtime.packageFallbackArchitectureV3CoreRows([row], { keys: [] }, () => false), null, 'A retired or mismatched publication must not serve.');
globalThis.fetch = async (input, init) => String(input).includes('/rpc/content_runtime_revision') ? Response.json(row.updated_at) : normalFetch(input, init);
const lunarBundle = await runtime.loadFallbackArchitectureV3DashboardBundle();
assert.equal(lunarBundle?.transitLib?.authoredCards.find(record => record.contentKey === lunationKey)?.body, lunationRevision);
runtime.installFallbackArchitectureV3Bundle(lunarBundle);
const lunarRendered = runtime.transitSynastryFallbackRendererV3.renderLunationMacro({ kind: 'new-moon', sign: 'aquarius' });
assert.equal(lunarRendered.contentKey, lunationKey);
assert.equal(lunarRendered.body, lunationRevision);
globalThis.fetch = normalFetch;
console.log('PASS: staged Aquarius New Moon save, reopen, stale approval refusal, exact publication and shipped reader hydration.');

// Exercise the production SQL trigger with the real handler's HTTP headers.
// A LIVE row alone is insufficient once the publication ledger is enabled.
const { PGlite } = await import('@electric-sql/pglite');
const { contentLiveStatuses } = await import('../api/_lib/content-live-status.ts');
const { publicationAllowsContent, publicationLedgerKey } = await import('../apps/web/src/content/contentPublicationState.ts');
const publicationDb = new PGlite();
await publicationDb.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create table generated_interpretations(id uuid primary key,content_key text,status text,lane text,review_state text,updated_at timestamptz,sections jsonb,target_date date);`);
await publicationDb.exec(readFileSync('apps/web/supabase/migrations/20260907180000_content_publications.sql', 'utf8'));
const storedFetch = globalThis.fetch;
let createdIndex = 0;
globalThis.fetch = async (input, init = {}) => {
  if (init.method !== 'POST' || !String(input).includes('/rest/v1/generated_interpretations')) return storedFetch(input, init);
  const saved = await storedFetch(input, init);
  row.id = `aaaaaaaa-aaaa-aaaa-aaaa-${String(++createdIndex).padStart(12, '0')}`;
  const headers = new Headers(init.headers);
  await publicationDb.query("select set_config('request.headers', $1, false), set_config('request.jwt.claims', $2, false)",
    [JSON.stringify(Object.fromEntries(headers)), JSON.stringify({ role: 'service_role' })]);
  await publicationDb.query('insert into generated_interpretations(id,content_key,status,lane,review_state,updated_at,sections,target_date) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [row.id, row.content_key, row.status, row.lane, row.review_state ?? null, row.updated_at, row.sections, row.target_date]);
  return Response.json([row], { status: saved.status });
};
try {
  const newMoonBody = 'brings that same Virgo focus to what can be cleared, refined, or handled differently now, especially where trying to get everything right has made a practical change harder to begin';
  for (const status of ['DRAFT', 'LIVE']) {
    const key = status === 'LIVE' ? 'cms/sky-daily-summary/moon/virgo/newMoon' : 'cms/sky-daily-summary/moon/virgo/moon';
    const created = await invokeApi('POST', '/api/admin/generated-content', {
      contentKey: key, surface: 'sky', mode: 'card', eventType: 'sky-daily-summary',
      status, lane: 'serving', reviewState: null, body: newMoonBody,
      sourceSnapshot: { contentSystem: 'cms-surface-override', contentType: 'mustache-template', allowedSlots: [] }
    });
    assert.equal(created.status, 200, JSON.stringify(created.payload));
    const publications = JSON.parse(JSON.stringify((await publicationDb.query('select * from content_publications')).rows));
    const records = new Map(publications.map(p => [p.content_key, p]));
    records.set(publicationLedgerKey, { content_key: publicationLedgerKey, state: 'live', revision: 1, row_id: null, row_updated_at: null, updated_at: row.updated_at });
    const allows = candidate => publicationAllowsContent(candidate.content_key, candidate.id, candidate.updated_at, candidate.target_date, records);
    assert.equal(records.has(key), status === 'LIVE', 'First Save & publish must create a publication; Save draft must not.');
    assert.equal(allows(row), status === 'LIVE', 'The saved revision must pass the reader publication identity gate.');
    assert.equal(contentLiveStatuses([row], [row], allows)[0].live, status === 'LIVE', 'Reader status must match the first-save result.');
    runtime.installContentPublications([...records.values()]);
    const served = await loadLiveGeneratedContentForKeys([key]);
    assert.equal(served.has(key), status === 'LIVE');
    if (status === 'LIVE') assert.equal(served.get(key).body, newMoonBody);
  }
  console.log('PASS: first-save CMS publication through real handler, SQL trigger, reader status, and serving loader; drafts stay unpublished.');
} finally {
  globalThis.fetch = storedFetch;
  await publicationDb.close();
}

// Natal introduction keys have their own saved drafts and publications. The
// actual loader must pass edits into the shipped resolver for both audiences.
for (const [planet, sign] of [['saturn', 'aries'], ['neptune', 'capricorn']]) {
  const key = `fallback-hook/natal/planet-intro/${planet}`;
  const original = receiptCatalog.get(key);
  assert.ok(original, key);
  const draft = transitNatalPackagedSourceDraft(original, key);
  assert.equal(draft.surface, 'natal');
  const created = await invokeApi('POST', '/api/admin/generated-content', {
    ...draft, id: undefined, eventType: 'fallback-hook', reviewStatus: 'needs_review'
  });
  assert.equal(created.status, 200, JSON.stringify(created.payload));
  assert.equal(row.status, 'DRAFT');
  assert.deepEqual(row.sections.packageOriginalRecord, original);
  const copyYou = `Synthetic ${planet} natal opening. Complete You ending.`;
  const copyThey = `Synthetic ${planet} natal Friend opening. Complete Friend ending.`;
  const saved = await invokeApi('PATCH', '/api/admin/generated-content', {
    id: row.id, expectedUpdatedAt: row.updated_at, reviewStatus: 'needs_review',
    sections: { ...row.sections, packageDraft: { ...row.sections.packageRecord, body_you: copyYou, body_they: copyThey } }
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.payload));
  const reopened = await invokeApi('GET', `/api/admin/generated-content?status=all&visibility=all&contentKey=${encodeURIComponent(key)}`);
  assert.equal(reopened.payload.rows[0].sections.packageDraft.body_you, copyYou);
  const before = structuredClone(row);
  const stale = await invokeApi('PATCH', '/api/admin/generated-content', {
    id: row.id, expectedUpdatedAt: '2000-01-01T00:00:00Z', body: 'Stale natal edit.'
  });
  assert.equal(stale.status, 409);
  assert.deepEqual(row, before);
  const published = await invokeApi('PATCH', '/api/admin/generated-content', {
    id: row.id, expectedUpdatedAt: row.updated_at, ownerAction: 'approve-package-revision'
  });
  assert.equal(published.status, 200, JSON.stringify(published.payload));
  assert.deepEqual(row.sections.packageOriginalRecord, original);
  globalThis.fetch = async (input, init) => String(input).includes('/rpc/content_runtime_revision')
    ? Response.json(row.updated_at) : normalFetch(input, init);
  try {
    const bundle = await runtime.loadFallbackArchitectureV3DashboardBundle();
    assert.equal(bundle.rowsFile.hookRows.find(record => record.contentKey === key)?.body_you, copyYou);
    runtime.installFallbackArchitectureV3Bundle(bundle);
    for (const [voice, expected] of [['you', copyYou], ['QA Friend', copyThey]]) {
      const rendered = runtime.fallbackRendererV3.renderNatalPlacement({ planet, sign, voice });
      assert.ok(rendered.body.startsWith(expected), `${key}/${voice}: complete published natal intro reaches the actual reader`);
    }
  } finally { globalThis.fetch = normalFetch; }
}
console.log('PASS: natal-only Saturn and Neptune introductions create, reopen, edit, reject stale writes, publish and hydrate both reader audiences.');
