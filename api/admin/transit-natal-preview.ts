import { friendTransitCardHeadline, isPersonalTransitHeadlineKey } from "../../src/shared/personalTransitHeadlines.js";
import { moonTransitNatalAliases, moonTransitVariantKeys } from "../../apps/web/src/content/fallbackArchitectureV3/resolver/moonTransitVariants.mjs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { requireContentAdmin } from "../_lib/admin-auth.js";
import { AdminHttpError, adminFetchJson, readAdminJsonBody, sendAdminJson, sendAdminMethodNotAllowed } from "../_lib/admin-http.js";
import { loadLocalWebEnv } from "../_lib/local-env.js";
import { postgrestContentKeyPrefixAnd, postgrestQuotedValue } from "../_lib/postgrest-content-key-prefix.js";
import { renderTransitNatalPreview, transitNatalExactContentKey, transitNatalPlanets, transitNatalSigns, transitNatalAspects, transitNatalPoints, transitNatalHouses } from "../../apps/admin/src/transitNatalSources.js";
import { packageFallbackArchitectureV3CoreRows } from "../../apps/web/src/services/fallbackArchitectureV3CorePackaging.js";
import { publicationAllowsContent, publicationLedgerKey, validContentPublication, type ContentPublication } from "../../apps/web/src/content/contentPublicationState.js";
import type { GeneratedContentRow } from "../../apps/web/src/services/generatedContent.js";
// @ts-ignore Generated production reader artifact.
import { createTransitSynastryRenderer, PACKAGE_VERSION } from "../../apps/web/src/content/fallbackArchitectureV3/dist/tldr-content.js";

loadLocalWebEnv();
const require = createRequire(import.meta.url);
const initial = require("../../apps/web/src/content/fallbackArchitectureV3/bundled-initial-reader-rows-v3.json");
const sky = require("../../apps/web/src/content/fallbackArchitectureV3/bundled-sky-core-rows-v3.json");
const deferred = require("../../apps/web/src/content/fallbackArchitectureV3/bundled-deferred-core-rows-v3.json");
const shared = require("../../apps/web/src/content/fallbackArchitectureV3/bundled-shared-placement-rows-v3.json");
const authored = require("../../apps/web/src/content/fallbackArchitectureV3/bundled-transit-core-authored-cards-v3.json");
const manifest = require("../../apps/web/src/content/fallbackArchitectureV3/bundled-core-manifest-v3.json");

export function normalizeTransitNatalPreviewInput(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new AdminHttpError(400, "Choose a transit and natal point.");
  const input = value as Record<string, any>;
  if (input.draftStarter !== undefined && typeof input.draftStarter !== "boolean") throw new AdminHttpError(400, "Invalid draft request.");
  const hasSign = input.sign === undefined || input.sign === "" || transitNatalSigns.includes(input.sign);
  if (!transitNatalPlanets.includes(input.planet) || !hasSign
    || !transitNatalAspects.includes(input.aspect) || !transitNatalPoints.includes(input.natalPoint)
    || input.voice !== undefined && (typeof input.voice !== "string" || input.voice.length > 60)) {
    throw new AdminHttpError(400, "Choose a valid transit and natal point.");
  }
  if (input.copyVersion !== undefined && !["primary", "alternate"].includes(input.copyVersion)) throw new AdminHttpError(400, "Invalid writing version.");
  for (const field of ["pass", "variant"]) {
    if (input[field] !== undefined && (!Number.isInteger(input[field]) || input[field] < 1 || input[field] > 100)) throw new AdminHttpError(400, `Invalid ${field}.`);
  }
  if (input.isRetrograde !== undefined && typeof input.isRetrograde !== "boolean") throw new AdminHttpError(400, "Invalid motion.");
  if (input.window !== undefined && (typeof input.window !== "string" || !input.window.trim() || input.window.length > 160 || /[<>{}]/u.test(input.window))) throw new AdminHttpError(400, "Invalid timing label.");
  return { planet: input.planet, sign: transitNatalSigns.includes(input.sign) ? input.sign : "", aspect: input.aspect, natalPoint: input.natalPoint, voice: input.voice || "you",
    ...(input.draftStarter === true ? { draftStarter: true } : {}),
    ...(input.pass !== undefined ? { pass: input.pass as number } : {}),
    ...(input.variant !== undefined ? { variant: input.variant as number } : {}),
    ...(input.copyVersion !== undefined ? { copyVersion: input.copyVersion as "primary" | "alternate" } : {}),
    ...(input.isRetrograde !== undefined ? { isRetrograde: input.isRetrograde as boolean } : {}),
    ...(input.window !== undefined ? { window: input.window as string } : {}),
    ...(transitNatalHouses.some(house => house === String(input.transitHouse)) ? { transitHouse: String(input.transitHouse) as typeof transitNatalHouses[number] } : {}),
    ...(transitNatalHouses.some(house => house === String(input.natalHouse)) ? { natalHouse: String(input.natalHouse) as typeof transitNatalHouses[number] } : {}) };

}

/** Request-scoped state: simultaneous Studio previews never mutate the reader's publication cache. */
export function renderTransitNatalPreviewState(input: ReturnType<typeof normalizeTransitNatalPreviewInput>, rows: GeneratedContentRow[] = [], publications: ContentPublication[] = []) {
  const records = new Map(publications.map(row => [row.content_key, row]));
  const allows: typeof publicationAllowsContent = (key, id, updatedAt, targetDate) => publicationAllowsContent(key, id, updatedAt, targetDate, records);
  const overlay = packageFallbackArchitectureV3CoreRows(rows, manifest, allows);
  const merge = (base: any[], updates: any[] = []) => [...new Map([...base, ...updates].filter(row => allows(row.contentKey, row.publicationRowId, row.publicationRowUpdatedAt)).map(row => [row.contentKey, row])).values()];
  const cards = merge(authored.authoredCards, overlay?.transitLib.authoredCards);
  const hooks = merge([...sky.hookRows, ...initial.hookRows, ...deferred.hookRows, ...shared.hookRows], overlay?.rowsFile.hookRows);
  const vocabulary = merge([...sky.vocabularyRows, ...initial.vocabularyRows, ...(deferred.vocabularyRows ?? []), ...shared.vocabularyRows], overlay?.rowsFile.vocabularyRows);
  const templates = merge(initial.templates, overlay?.templatesFile.templates);
  const available = new Set([...cards, ...hooks, ...vocabulary, ...templates].map(row => row.contentKey));
  const blockedContentKeys = publications.filter(row => !available.has(row.content_key)).map(row => row.content_key);
  const renderer = createTransitSynastryRenderer({ authoredCards: cards }, { templates }, { hookRows: hooks, vocabularyRows: vocabulary }, { blockedContentKeys });
  const preview = renderTransitNatalPreview(input, renderer, input.voice);
  const sources = new Map([...cards, ...hooks, ...vocabulary, ...templates].map(row => [row.contentKey, row]));
  if (input.voice !== "you" && input.copyVersion !== "alternate") {
    const key = preview.paragraphs[0]?.sources.find(source => isPersonalTransitHeadlineKey(source.contentKey))?.contentKey;
    const headline = key && friendTransitCardHeadline(sources.get(key)?.headline_they, input.voice);
    if (key && headline) {
      preview.headline = headline;
      preview.headlineSources = [{ contentKey: key, field: "headline_they", audience: "they" }];
    }
  }
  for (const source of [...preview.headlineSources, ...preview.paragraphs.flatMap(paragraph => paragraph.sources)]) {
    const row = sources.get(source.contentKey);
    if (typeof row?.[source.field] !== "string") throw new AdminHttpError(503, "The reading's editable source could not be verified.");
    const publication = records.get(source.contentKey);
    source.publication = row.publicationRowId
      ? { origin: "published", packageVersion: PACKAGE_VERSION, revision: publication?.revision, rowId: row.publicationRowId, rowUpdatedAt: row.publicationRowUpdatedAt }
      : { origin: "package", packageVersion: PACKAGE_VERSION };
  }
  return { ...preview, variantCount: moonTransitVariantKeys([...cards.map(row => row.contentKey), ...blockedContentKeys], input.planet, input.natalPoint, input.aspect).length };
}

/** All potential sources for this contact, including overrides absent from the bundle.
 * Keep selection in the shipped renderer; only restrict the storage lookup here.
 */
export function transitNatalPreviewScope({ planet, natalPoint, aspect }: ReturnType<typeof normalizeTransitNatalPreviewInput>) {
  return {
    keys: [publicationLedgerKey, `authored/transit-return/${planet}`, "fallback-template/transit.aspect",
      `fallback-hook/natal-core/${natalPoint}`, `fallback-hook/transit-house-event-natal/${natalPoint}`,
      ...["planet-topic", "planet-core", "angle-area"].flatMap(family => [planet, natalPoint].map(point => `fallback-vocab/${family}/${point}`)),
      `fallback-vocab/aspect-adj/${aspect}`, `fallback-vocab/aspect-verb/${aspect}`],
    prefixes: [
      ...moonTransitNatalAliases(planet, natalPoint).map(alias => `authored/transit-aspect/${planet}/${alias}/`),
      `authored/transit-aspect/${planet}/${natalPoint}/`, `authored/transit-aspect/${natalPoint}/${planet}/`,
      `authored/transit-aspect/any/${natalPoint}/`, `authored/transit-aspect-insert/${planet}/${natalPoint}/`,
      "fallback-hook/fog-note/", "fallback-hook/transit-pass/",
      `fallback-hook/transit-aspect-type/${aspect}`, `fallback-hook/transit-effect-soft/${planet}`,
      `fallback-hook/transit-effect-hard/${planet}`, `fallback-hook/transit-house-event-wants/${planet}`,
      `fallback-hook/transit-house-event-scenes/${planet}/${natalPoint}/`]
  };
}

function previewScopeFilter(input: ReturnType<typeof normalizeTransitNatalPreviewInput>) {
  const { keys, prefixes } = transitNatalPreviewScope(input);
  return `(${[`content_key.in.(${keys.map(postgrestQuotedValue).join(",")})`,
    ...prefixes.map(prefix => `and${postgrestContentKeyPrefixAnd(prefix)}`)].join(",")})`;
}

/** Reuse the reader's complete assembly without freezing a preview date or person into a reusable draft. */
export function renderTransitNatalDraftStarter(input: ReturnType<typeof normalizeTransitNatalPreviewInput>, rows: GeneratedContentRow[] = [], publications: ContentPublication[] = []) {
  const contentKey = transitNatalExactContentKey(input);
  if (!contentKey) throw new AdminHttpError(400, "This transit has no separate write-up.");
  const situation = contentKey.split("/").length === 8;
  const context = {
    planet: input.planet, natalPoint: input.natalPoint, aspect: input.aspect,
    sign: situation ? input.sign : "",
    ...(situation ? { transitHouse: input.transitHouse, natalHouse: input.natalHouse } : {}),
    window: "Until {{untilDate}}"
  };
  const render = (voice: string) => {
    try { return renderTransitNatalPreviewState({ ...context, voice }, rows, publications); }
    catch (error) {
      if (error instanceof Error && /SOURCE_GAP|No reader-eligible/.test(error.message)) return null;
      throw error;
    }
  };
  const you = render("you"), friend = render("{{Name}}");
  return {
    contentKey, body_you: you?.body ?? "", body_they: friend?.body ?? "",
    sources: { you: you?.paragraphs ?? [], friend: friend?.paragraphs ?? [] }
  };
}

async function readRows(base: string, headers: Record<string, string>, table: string, filters: Record<string, string>) {
  const rows: any[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const response = await adminFetchJson(`${base}/rest/v1/${table}?${new URLSearchParams({ ...filters, limit: "1000", offset: String(offset) })}`, { headers });
    const page = response.payload;
    if (!response.ok || !Array.isArray(page)) throw new AdminHttpError(503, "Published reader sources could not be verified.");
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
  throw new AdminHttpError(503, "Published reader sources exceeded the preview limit.");
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!await requireContentAdmin(req, res)) return;
  if (req.method !== "POST") return sendAdminMethodNotAllowed(res, ["POST"]);
  try {
    const input = normalizeTransitNatalPreviewInput(await readAdminJsonBody(req, 4096));
    const base = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!base || !key) throw new AdminHttpError(503, "Published reader sources are unavailable.");
    const headers = { apikey: key, authorization: `Bearer ${key}` };
    const scope = previewScopeFilter(input);
    const [rows, publications] = await Promise.all([
      readRows(base, headers, "generated_interpretations", { select: "id,content_key,target_date,status,lane,review_state,updated_at,provider,headline,summary,body,sections,source_snapshot,facts,mode,flags,surface,event_type", provider: "eq.tldrastro-fallback-architecture-v3", status: "eq.LIVE", lane: "eq.serving", review_state: "is.null", or: scope, order: "id.asc" }),
      readRows(base, headers, "content_publications", { select: "content_key,state,revision,row_id,row_updated_at,updated_at", or: scope, order: "content_key.asc" })
    ]);
    if (!publications.every(validContentPublication)) throw new AdminHttpError(503, "Publication status could not be verified.");
    sendAdminJson(res, 200, input.draftStarter
      ? { ok: true, starter: renderTransitNatalDraftStarter(input, rows, publications) }
      : { ok: true, rendered: renderTransitNatalPreviewState(input, rows, publications) });
  } catch (error) {
    // A genuine source gap is an ordinary empty preview, not a browser network error.
    if (error instanceof Error && /SOURCE_GAP|No reader-eligible/.test(error.message)) return sendAdminJson(res, 200, { ok: false, error: error.message });
    sendAdminJson(res, error instanceof AdminHttpError ? error.statusCode : 500, { ok: false, error: error instanceof Error ? error.message : "Reader preview failed." });
  }
}
