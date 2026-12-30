import { calendarTransitionPhraseRecordForKey } from "./calendar-transition-phrase-sources.js";
import { isLunationHoroscopeKey, isLunationAspectKey } from "../../src/shared/lunationHoroscopeIdentity.js";
import { calendarMoonIngressPackageRecordForKey } from "./calendar-moon-ingress-sources.js";
import { calendarPassageIdentity, calendarPassageErrors } from '../../src/calendar-writing/passageContract.js';
import { isRegisteredLunarJournalKey } from "./content-studio-package-admission.js";
import { isZodiacSeasonSourceKey } from "../../apps/web/src/content/fallbackArchitectureV3/resolver/zodiacSeasonVariables.mjs";
import { isRetiredCompositionKey } from "../../apps/web/src/content/fallbackArchitectureV3/resolver/retiredCompositions.mjs";
import { skyPlacementSourceRecords } from "./sky-placement-sources.js";
import { isSkyPartitionKey, servingPackageRecords } from "./serving-package-records.js";
import { createDomainRegistry } from "../../apps/web/src/content/domainRegistry.js";
import { resolveCalendarAspectPublication } from "../../apps/web/src/features/calendar/calendarAspectPublication.js";
import { contentStudioExactRow } from "../../apps/web/src/services/skyAspectContent.js";
// @ts-ignore Generated reader artifact has no declarations.
import { createPackageManifest } from "../../apps/web/src/content/fallbackArchitectureV3/dist/tldr-content.js";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { hasExactStudioOwnerApproval } from "./studio-owner-publication.js";
import { articlePublicationIsDue, articlePublishAt } from "../../src/shared/articleLibrary.js";
import { isFallbackDashboardRecordAllowed } from "../../apps/web/src/content/fallbackArchitectureV3/dashboardExtensions.js";
import { selectLatestLiveServingDashboardRows } from "../../apps/web/src/services/fallbackArchitectureV3DashboardOverlay.js";
import { contentWiringStatus } from "../../apps/admin/src/contentWiringStatus.js";
import { isGovernedReaderEligible } from "../../apps/web/src/content/fallbackArchitectureV3/resolver/readerEligibility.browser.js";
import { fallbackArchitectureV3DashboardPackageDestination } from "../../apps/web/src/services/fallbackArchitectureV3DashboardPackaging.js";
import { isReaderServableGeneratedContentRow, isGeneratedContentReaderBoundaryAllowed, generatedRowPackageRole } from "../../apps/web/src/content/generatedContentEligibility.js";
import { astro101IsLiveOnLearn, isAstro101ContentKey } from "../../apps/web/src/content/astro101.js";
import { hasExactSkyArticleOwnerApproval, skyArticleEditionRecord } from "../../apps/web/src/content/skyArticleTemplateCompiler.js";
import { currentSkySummaryWording, skyDailySummaryFields, skySummarySigns, skySummaryTemplateErrors } from "../../apps/web/src/content/skyDailySummaryCatalog.js";
import { calendarSeasonTransitionEndsBridge, calendarSeasonTransitionSummaryKey } from '../../src/shared/features/calendar/calendarSeasonTransitionBridge.js';

export { isSkyPartitionKey, servingPackageRecords };

// These are the same defaults consumed by the Daily Sky reader, not CMS drafts.
export const builtinContentRecords = new Map([...skyDailySummaryFields, ...skySummarySigns.map((from, index) => {
  const to = skySummarySigns[(index + 1) % skySummarySigns.length];
  return { key: calendarSeasonTransitionSummaryKey(from, to), label: `${from} to ${to} · Sun summary`,
    body: calendarSeasonTransitionEndsBridge(from, to), readerEnabled: true };
})].map(field => [field.key, {
  id: `builtin:${field.key}`, content_key: field.key, body: field.body, headline: field.label, readerEnabled: field.readerEnabled
}]));

const require = createRequire(import.meta.url);
// Calendar and Sky share this approved exact-aspect registry, outside the V3 partitions.
const { approvedExactSkyAspectCopy } = createDomainRegistry(require("../../packages/astro-knowledge/dist/sky-runtime-web.json"));
function exactAspectStatus(row: LiveStatusRow, candidates: LiveStatusRow[]): ContentLiveStatus | null {
  const match = /^sky\.aspect\.([^.]+)\.([^.]+)\.([^.]+)$/.exec(row.content_key);
  if (!match) return null;
  const [, a, aspect, b] = match;
  const current = [...candidates].sort((x, y) => (y.updated_at ?? "").localeCompare(x.updated_at ?? ""))
    .find((candidate) => candidate.content_key === row.content_key && candidate.status === "LIVE"
      && candidate.lane === "serving" && !candidate.review_state && candidate.body?.trim()
      && isReaderServableGeneratedContentRow(candidate) && isGeneratedContentReaderBoundaryAllowed(candidate));
  const resolved = current ? contentStudioExactRow(new Map([[current.content_key, {
    body: current.body!, sourceSnapshot: current.source_snapshot ?? {}
  } as any]]), { a, b, aspect }) : null;
  const baseline = approvedExactSkyAspectCopy(a, aspect, b);
  const servingBody = resolved?.body ?? baseline?.body;
  const servingSummary = resolved ? current?.summary : baseline?.summary;
  const copy = row.sections?.packageDraft ?? row.sections?.packageRecord;
  const body = copy?.Body ?? copy?.body ?? row.body;
  const summary = copy?.Summary ?? copy?.summary ?? row.summary;
  // The installed registry uses the full body for previews when the approved
  // passage has no separate summary. Studio retains the empty source field.
  const sameSummary = (summary ?? "").trim() === (servingSummary ?? "").trim()
    || (!resolved && !summary && baseline?.summary === baseline?.body);
  const live = Boolean(servingBody && body?.trim() === servingBody.trim() && sameSummary);
  return { id: row.id, live, label: live ? "Live" : "Not live",
    source: live ? resolved ? "studio" : "package" : null,
    detail: live ? resolved ? "Readers can receive this saved exact-aspect copy." : "Readers can receive this exact copy from the installed Calendar and Sky registry."
      : servingBody ? "Readers receive a different version of this exact aspect. This revision is not live." : "No approved reader copy exists for this exact aspect.",
    updatedAt: row.updated_at ?? null, servingRowId: live && resolved ? current?.id ?? null : null };
}
const skyManifest = require("../../apps/web/src/content/fallbackArchitectureV3/bundled-sky-placement-manifest-v3.json");
const currentKeys = new Set(servingPackageRecords.keys());
const approved = new Set(["approved", "approved_reuse", "reviewed"]);
export type LiveStatusRow = { id: string; content_key: string; target_date?: string | null; status?: string | null; lane?: string | null; review_state?: string | null; updated_at?: string | null; provider?: string | null; headline?: string | null; summary?: string | null; body?: string | null; sections?: any; source_snapshot?: any; facts?: any; mode?: string | null; flags?: string[] | null; surface?: string | null; event_type?: string | null };
export type ContentLiveStatus = { id: string; live: boolean; label: "Live" | "Not live"; detail: string; source: "studio" | "package" | null; updatedAt: string | null; servingRowId?: string | null };
function record(row: LiveStatusRow) { return row.sections?.packageRecord ?? {}; }
function nonemptyCopy(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function withReaderCopyFallbacks(value: Record<string, any>, row?: LiveStatusRow, theyFallback?: Record<string, any>) {
  const next = { ...value };
  if (!nonemptyCopy(next.body_you)) next.body_you = nonemptyCopy(next.body) ?? nonemptyCopy(row?.body);
  if (!nonemptyCopy(next.body)) next.body = nonemptyCopy(next.body_you);
  if (!nonemptyCopy(next.Body)) next.Body = nonemptyCopy(next.body);
  if (!nonemptyCopy(next.body_they)) next.body_they = nonemptyCopy(theyFallback?.body_they);
  if (!nonemptyCopy(next.headline) && row) next.headline = nonemptyCopy(row.headline);
  if (!nonemptyCopy(next.summary) && row) next.summary = nonemptyCopy(row.summary);
  return next;
}
function copyHash(value: Record<string, any>) {
  const fields = ["headline", "headline_they", "summary", "body", "body_you", "body_they", "text", "Headline", "Summary", "Body", "fact_line", "opening", "tension", "development", "close", "era_layer", "tagline", "title", "focus", "strategy", "preview_note", "core_theme", "sign_jurisdiction", "lived_experience", "rulership_twist", "history_echo", "closing_charge", "article_sections", "rising_horoscopes"];
  return createHash("sha256").update(JSON.stringify(fields.map((field) => [field, value[field] ?? null]))).digest("hex");
}
// A record keeps its headline and summary on the row rather than in the package record, so both sides
// of the comparison read them from the row they belong to. Reading them on one side only reported a
// row as a different version than itself.
function copiesMatch(requested: Record<string, any>, serving: Record<string, any>, row: LiveStatusRow, servingRow?: LiveStatusRow) {
  return copyHash(withReaderCopyFallbacks(requested, row, serving)) === copyHash(withReaderCopyFallbacks(serving, servingRow));
}
function skyOverlays(candidates: LiveStatusRow[]) {
  const rows = candidates.filter((row) => row.provider === "tldrastro-fallback-architecture-v3-sky-placement" && isSkyPartitionKey(row.content_key) && approved.has(record(row).review_status)
    && (!(row.content_key.startsWith("fallback-hook/sky-sign-copy/") || record(row).render_policy === "sky-placement-continuous-v2") || (row.source_snapshot?.distributionState ?? row.source_snapshot?.distribution_state ?? row.facts?.distributionState ?? row.facts?.distribution_state) === "serving"));
  if (!rows.length || new Set(rows.map((row) => row.content_key)).size !== rows.length) return [];
  const metadata = rows.map((row) => {
    const scopes = [row.source_snapshot ?? {}, row.facts ?? {}, record(row)];
    const get = (keys: string[]) => scopes.flatMap((scope) => keys.map((key) => scope[key])).find((value) => value !== undefined && value !== null && value !== "");
    return { packageVersion: get(["packageVersion", "package_version"]),
      contentHash: get(["packagePartitionContentHash", "package_partition_content_hash", "packageContentHash", "package_content_hash"]),
      keyManifestHash: get(["packagePartitionKeyManifestHash", "package_partition_key_manifest_hash", "packageKeyManifestHash", "package_key_manifest_hash"]),
      keyCount: Number(get(["packagePartitionKeyCount", "package_partition_key_count", "packageKeyCount", "package_key_count"])) };
  });
  if (metadata.some((item) => item.packageVersion !== skyManifest.packageVersion || !item.contentHash || JSON.stringify(item) !== JSON.stringify(metadata[0]))) return [];
  const manifest = createPackageManifest({ transitLib: { authoredCards: [] }, templatesFile: { templates: [] }, rowsFile: { hookRows: rows.filter((row) => ["fallback_hook", "house_horoscope_core"].includes(record(row).content_role)).map(record), vocabularyRows: [] } }, skyManifest.packageVersion);
  if (manifest.keyManifestHash !== skyManifest.keyManifestHash || manifest.keyCount !== skyManifest.keyCount || manifest.keyManifestHash !== metadata[0].keyManifestHash || manifest.keyCount !== metadata[0].keyCount) return [];
  return rows.filter((row) => isGovernedReaderEligible({ ...record(row), contentKey: row.content_key, review_status: generatedRowPackageRole(row).reviewStatus }));
}
function packageEligible(row: LiveStatusRow) {
  const source = record(row);
  if (skyPlacementSourceRecords.has(row.content_key) && source.studio_version_status !== "approved-serving-revision") return false;
  const { role, reviewStatus } = generatedRowPackageRole(row);
  const destination = fallbackArchitectureV3DashboardPackageDestination({ contentKey: row.content_key, role, contentType: row.source_snapshot?.contentType ?? row.source_snapshot?.content_type ?? row.facts?.contentType ?? row.facts?.content_type ?? "" });
  return row.provider === "tldrastro-fallback-architecture-v3" && !isSkyPartitionKey(row.content_key)
    && isFallbackDashboardRecordAllowed({ ...source, contentKey: row.content_key }, currentKeys)
    && destination !== "skip" && source.serving_enabled !== false
    && (role === "template" && !reviewStatus || isGovernedReaderEligible({ ...source, contentKey: row.content_key, content_role: role, review_status: reviewStatus }))
    && Boolean(source.body || source.body_you || source.body_they);
}
function rawCopy(row: LiveStatusRow) { return { headline: row.headline, summary: row.summary, body: row.body }; }
export function contentLiveStatuses(rows: LiveStatusRow[], candidates: LiveStatusRow[] = rows, allowsPublication: (row: LiveStatusRow) => boolean = () => true, isPublishedSkyRow: (row: LiveStatusRow) => boolean = () => false): ContentLiveStatus[] {
  const partitionCandidates = candidates;
  candidates = candidates.filter((row) => !isRetiredCompositionKey(row.content_key) && allowsPublication(row)
    && (!row.source_snapshot?.studioOwnerApproval || hasExactStudioOwnerApproval(row)));
  const overlays = new Map(selectLatestLiveServingDashboardRows(candidates, new Set([...currentKeys, ...candidates.filter(packageEligible).map((row) => row.content_key)]), packageEligible, () => false).map((row) => [row.content_key, row]));
  for (const row of skyOverlays(partitionCandidates).filter(allowsPublication)) overlays.set(row.content_key, row);
  // An explicit publication is an independent reviewed source, not an old bulk mirror.
  for (const row of candidates) {
    if (isSkyPartitionKey(row.content_key) && isPublishedSkyRow(row) && currentKeys.has(row.content_key)
      && row.status === "LIVE" && row.lane === "serving" && !row.review_state
      && isReaderServableGeneratedContentRow(row) && isGeneratedContentReaderBoundaryAllowed(row)
      && isGovernedReaderEligible({ ...record(row), contentKey: row.content_key, review_status: generatedRowPackageRole(row).reviewStatus })) overlays.set(row.content_key, row);
  }
  const compatibilitySeen = new Set<string>();
  for (const row of [...candidates].sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))) {
    if (!row.content_key.startsWith("authored/compat-pair/") || compatibilitySeen.has(row.content_key)) continue;
    compatibilitySeen.add(row.content_key);
    const source = record(row);
    const { reviewStatus } = generatedRowPackageRole(row);
    if (row.provider && approved.has(reviewStatus) && isReaderServableGeneratedContentRow(row) && isGovernedReaderEligible({ ...source, contentKey: row.content_key, review_status: reviewStatus })) overlays.set(row.content_key, row);
  }
  return rows.map((row) => {
    if ((row.source_snapshot?.studioOwnerApproval || (row.sections?.packageRecord as any)?.content_boundary?.ownerPublishedWording === true) && !hasExactStudioOwnerApproval(row)) return { id: row.id, live: false, label: "Not live", source: null, detail: "The saved wording differs from its owner approval.", updatedAt: row.updated_at ?? null } as ContentLiveStatus;
    if (row.status === "LIVE" && allowsPublication(row) && !articlePublicationIsDue(row)) return { id: row.id, live: false, label: "Not live", source: null,
      detail: articlePublishAt(row) ? `Scheduled for ${articlePublishAt(row)}. Readers cannot open this version before its publish date.` : "This article has an invalid publish date.",
      updatedAt: row.updated_at ?? null } as ContentLiveStatus;
    if (isRetiredCompositionKey(row.content_key)) return { id: row.id, live: false, label: "Not live", source: null, detail: "Superseded composition. Use the canonical Personal Transit source.", updatedAt: row.updated_at ?? null } as ContentLiveStatus;
    if (isLunationAspectKey(row.content_key)) {
      const current = [...candidates].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
        .find(candidate => candidate.content_key === row.content_key && candidate.status === 'LIVE'
          && candidate.lane === 'serving' && !candidate.review_state && candidate.body?.trim()
          && hasExactStudioOwnerApproval(candidate) && isReaderServableGeneratedContentRow(candidate)
          && isGeneratedContentReaderBoundaryAllowed(candidate));
      const live = Boolean(current && row.status !== 'ARCHIVED' && row.body === current.body);
      return { id: row.id, live, label: live ? 'Live' : 'Not live', source: live ? 'studio' : null,
        detail: live ? 'Readers can receive this exact passage in matching New Moon or Full Moon articles.'
          : 'This lunation aspect revision is not published.', updatedAt: row.updated_at ?? null,
        servingRowId: live ? current?.id ?? null : null } as ContentLiveStatus;
    }
    // Dated daily overviews are selected directly by Calendar, outside the bundled package keys.
    if (row.content_key.startsWith('calendar-passage/daily/')) {
      const identity = calendarPassageIdentity(row.content_key);
      const current = identity ? [...candidates].sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
        .find(candidate => candidate.content_key === row.content_key && allowsPublication(candidate)
          && candidate.status === 'LIVE' && candidate.lane === 'serving' && !candidate.review_state
          && candidate.body?.trim() && !calendarPassageErrors(candidate.body).length
          && isReaderServableGeneratedContentRow(candidate) && isGeneratedContentReaderBoundaryAllowed(candidate)) : undefined;
      const requested = row.sections?.packageDraft?.body ?? row.body;
      const live = Boolean(current && row.status !== 'ARCHIVED' && requested === current.body);
      return { id: row.id, live, label: live ? 'Live' : 'Not live', source: live ? 'studio' : null,
        detail: live ? `Readers can receive this ${identity?.date ? 'date-only daily overview' : 'shared daily overview template'}.`
          : 'This Calendar daily overview revision is not published.', updatedAt: row.updated_at ?? null,
        servingRowId: live ? current?.id ?? null : null } as ContentLiveStatus;
    }
    if (isRegisteredLunarJournalKey(row.content_key)) {
      const current = [...candidates].sort((a,b)=>(b.updated_at??"").localeCompare(a.updated_at??""))
        .find(candidate=>candidate.content_key===row.content_key && allowsPublication(candidate)
          && candidate.status==="LIVE" && candidate.lane==="serving" && !candidate.review_state
          && candidate.body?.trim() && isReaderServableGeneratedContentRow(candidate) && isGeneratedContentReaderBoundaryAllowed(candidate));
      const requested = row.sections?.packageDraft?.body ?? row.body;
      const live = Boolean(current && row.status!=="ARCHIVED" && requested===current.body);
      return {id:row.id,live,label:live?"Live":"Not live",source:live?"studio":null,
        detail:live?"Readers can receive this complete Calendar journal passage.":"This Calendar journal revision is not published.",
        updatedAt:row.updated_at??null,servingRowId:live?current?.id??null:null} as ContentLiveStatus;
    }
    const phrase = calendarTransitionPhraseRecordForKey(row.content_key);
    const ingress = phrase || calendarMoonIngressPackageRecordForKey(row.content_key);
    if (ingress) {
      const current = [...candidates].sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
        .find(candidate => candidate.content_key === row.content_key && candidate.status === "LIVE"
          && candidate.lane === "serving" && !candidate.review_state && candidate.body?.trim()
          && isReaderServableGeneratedContentRow(candidate) && isGeneratedContentReaderBoundaryAllowed(candidate));
      const servingBody = current?.body ?? (allowsPublication(row) ? ingress.body : null);
      const requestedBody = row.sections?.packageDraft?.body ?? row.body;
      const live = Boolean(servingBody && requestedBody === servingBody);
      return { id: row.id, live, label: live ? "Live" : "Not live", source: live ? current ? "studio" : "package" : null,
        detail: live ? `Readers can receive this ${phrase ? "Calendar transition phrase" : "complete Moon ingress passage"}.` : `This revision is not the published ${phrase ? "Calendar transition phrase" : "Moon ingress passage"}.`,
        updatedAt: row.updated_at ?? null, servingRowId: live ? current?.id ?? null : null } as ContentLiveStatus;
    }
    if (isLunationHoroscopeKey(row.content_key)) {
      const current = [...candidates].sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
        .find(candidate => candidate.content_key === row.content_key && candidate.status === "LIVE"
          && candidate.lane === "serving" && !candidate.review_state && candidate.body?.trim()
          && isReaderServableGeneratedContentRow(candidate) && isGeneratedContentReaderBoundaryAllowed(candidate));
      const baseline = servingPackageRecords.get(row.content_key);
      const servingBody = current?.body ?? (allowsPublication(row) ? baseline?.body : null);
      const requested = row.sections?.packageDraft?.body ?? row.body ?? row.sections?.packageRecord?.body;
      const live = Boolean(servingBody && requested === servingBody);
      return { id: row.id, live, label: live ? "Live" : "Not live", source: live ? current ? "studio" : "package" : null,
        detail: live ? "Readers can receive this complete lunation horoscope." : "This horoscope revision is not published.",
        updatedAt: row.updated_at ?? null, servingRowId: live ? current?.id ?? null : null } as ContentLiveStatus;
    }
    const builtin = builtinContentRecords.get(row.content_key);
    if (builtin) {
      if (builtin.readerEnabled === false) return { id: row.id, live: false, label: "Not live", source: null,
        detail: "The current Daily Sky template does not use this field.", updatedAt: row.updated_at ?? null } as ContentLiveStatus;
      const current = [...candidates].sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
        .find(candidate => candidate.content_key === row.content_key && candidate.status === "LIVE"
          && candidate.lane === "serving" && !candidate.review_state && candidate.body?.trim()
          && isGeneratedContentReaderBoundaryAllowed(candidate) && isReaderServableGeneratedContentRow(candidate)
          && !skySummaryTemplateErrors(candidate.content_key, candidate.body).length);
      const servingBody = currentSkySummaryWording(row.content_key, current?.body ?? builtin.body).trim();
      const live = Boolean(servingBody && currentSkySummaryWording(row.content_key, row.body ?? "").trim() === servingBody);
      return { id: row.id, live, label: live ? "Live" : "Not live",
        source: live ? current ? "studio" : "package" : null,
        detail: live ? "Readers can currently receive this exact summary wording." : "Readers cannot currently receive this summary wording.",
        updatedAt: row.updated_at ?? null, servingRowId: live ? current?.id ?? null : null } as ContentLiveStatus;
    }
    if (row.content_key.startsWith("sky-card/")) {
      const [, first, firstSign, aspect, second, secondSign] = row.content_key.split("/");
      const current = [...candidates].sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
        .find(candidate => candidate.content_key === row.content_key && allowsPublication(candidate)
          && candidate.status === "LIVE" && candidate.lane === "serving" && !candidate.review_state
          && isReaderServableGeneratedContentRow(candidate) && isGeneratedContentReaderBoundaryAllowed(candidate));
      const resolved = current ? resolveCalendarAspectPublication({ first, firstSign, aspect, second, secondSign,
        generatedContent: new Map([[current.content_key, { contentKey: current.content_key, eventType: current.event_type,
          body: current.body ?? "", sourceSnapshot: current.source_snapshot ?? {} } as any]]) }) : null;
      const body = row.sections?.packageDraft?.Body ?? row.sections?.packageRecord?.Body ?? row.body;
      const live = Boolean(resolved && body === resolved.body);
      return { id: row.id, live, label: live ? "Live" : "Not live", source: live ? "studio" : null,
        detail: live ? "Readers can receive this exact Calendar passage." : "This Calendar revision has not been published.",
        updatedAt: row.updated_at ?? null, servingRowId: live ? current?.id ?? null : null } as ContentLiveStatus;
    }
    const exact = exactAspectStatus(row, candidates);
    if (exact) return exact;
    if (isAstro101ContentKey(row.content_key) || row.surface === "education") {
      const live = allowsPublication(row) && astro101IsLiveOnLearn(row);
      return {
        id: row.id,
        live,
        label: live ? "Live" : "Not live",
        source: live ? "studio" : null,
        detail: live
          ? "Readers can open this page on Learn."
          : row.status === "LIVE"
            ? "This Astro 101 page is marked live but Learn cannot serve it. It needs a title, reader path, and article copy, with no review hold."
            : "This Astro 101 page is not published. Save the draft, then use Publish to app.",
        updatedAt: row.updated_at ?? null,
        servingRowId: live ? row.id : null
      };
    }
    let source: ContentLiveStatus["source"] = null;
    let detail = "Readers cannot currently receive this copy.";
    const packageRecord = record(row);
    const proposal = row.sections?.packageDraft;
    const bundled = servingPackageRecords.get(row.content_key);
    const overlay = overlays.get(row.content_key);
    if (bundled || Object.keys(packageRecord).length) {
      // Shared season starters reserve editable keys but contain no published prose.
      const serving = overlay ? { ...record(overlay) } : isZodiacSeasonSourceKey(row.content_key) ? undefined : bundled;
      if (serving && overlay) {
        const { role } = generatedRowPackageRole(overlay);
        const destination = fallbackArchitectureV3DashboardPackageDestination({ contentKey: overlay.content_key, role, contentType: overlay.source_snapshot?.contentType ?? overlay.source_snapshot?.content_type ?? overlay.facts?.contentType ?? "" });
        if ((destination === "authored" || overlay.content_key.startsWith("authored/compat-pair/")) && overlay.body?.trim()) serving.body = overlay.body.trim();
      }
      let requested = proposal ?? packageRecord;
      if (!proposal && overlay) {
        const { role } = generatedRowPackageRole(row);
        const destination = fallbackArchitectureV3DashboardPackageDestination({ contentKey: row.content_key, role, contentType: row.source_snapshot?.contentType ?? row.source_snapshot?.content_type ?? row.facts?.contentType ?? "" });
        if ((destination === "authored" || row.content_key.startsWith("authored/compat-pair/")) && row.body?.trim()) requested = { ...packageRecord, body: row.body.trim() };
      }
      if (serving && copiesMatch(requested, serving, row, overlay)) {
        source = overlay ? "studio" : "package";
        detail = overlay ? "Readers can receive this saved copy." : "Readers can receive this exact copy from the installed content package.";
      } else if (proposal) detail = "This saved revision is not live. Readers may still receive the previous version.";
      else if (serving) detail = "The app has a different version of this content. This copy is not live.";
      else detail = isZodiacSeasonSourceKey(row.content_key)
        ? "This shared sign source needs reviewed, published prose before readers can receive it."
        : "This source is not included in the reader's active content package.";
    } else {
      const wiring = contentWiringStatus(row);
      const edition = skyArticleEditionRecord(row.sections?.skyArticleEdition);
      const eligible = allowsPublication(row) && row.status === "LIVE" && row.lane === "serving" && !row.review_state
        && wiring.state === "connected" && isGeneratedContentReaderBoundaryAllowed(row)
        && Boolean(row.body?.trim()) && isReaderServableGeneratedContentRow(row)
        && (!edition || row.content_key === edition.contentKey && hasExactSkyArticleOwnerApproval(edition, row.source_snapshot));
      const newer = candidates.some((candidate) => candidate.id !== row.id && candidate.content_key === row.content_key && candidate.status === "LIVE" && candidate.lane === "serving" && !candidate.review_state && isReaderServableGeneratedContentRow(candidate) && isGeneratedContentReaderBoundaryAllowed(candidate) && (candidate.updated_at ?? "") > (row.updated_at ?? "") && copyHash(rawCopy(candidate)) !== copyHash(rawCopy(row)));
      if (eligible && !newer) { source = "studio"; detail = "Readers can receive this saved copy."; }
      else if (wiring.reason === "unfinished") detail = wiring.detail;
      else if (row.status === "ARCHIVED") detail = "This copy is archived.";
      else if (row.review_state) detail = "This copy is awaiting review or release.";
    }
    return { id: row.id, live: Boolean(source), label: source ? "Live" : "Not live", detail, source, updatedAt: row.updated_at ?? null, servingRowId: source === "studio" ? overlay?.id ?? row.id : null };
  });
}
