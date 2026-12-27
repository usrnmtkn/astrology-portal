import { selectMoonTransitVariant } from "./moonTransitVariants.mjs";
import { MERCURY_RETURN_CONTACT_KEY, mercuryReturnCopy } from "./mercuryReturnReader.mjs";
import { requiresRomanticContext, resolveBondEffect } from "./relationshipTemplate.mjs";
import { prioritizeExactTransitSources, transitAspectSituationKey } from "./transitAspectSourcePriority.mjs";
import { bindStudioVariableRenderer } from "../../studioCustomVariables.mjs";
import { resolveZodiacSeasonVariables, zodiacSeasonVariableNames } from "./zodiacSeasonVariables.mjs";
import { passageSources, passageSource } from "./passageSources.mjs";
import { isEligibleTransitReturn } from "./transitReturns.mjs";
import { assertPublicationKey, guardPublicationMap } from "./publicationGuard.mjs";
// TLDR Astro transit + synastry resolver — browser/TypeScript build (v1)
// Same logic as renderTransitSynastry.mjs, with NO Node APIs. The app passes the data in
// (static JSON imports are inlined by every bundler):
//
//   import transitLib from "./source-rows/transit-synastry-rows-v1.json";
//   import rows from "./source-rows/fallback-source-rows-v3.json";
//   import templates from "./templates/fallback-templates-v3.json";
//   const renderer = createTransitSynastryRenderer(transitLib, templates, rows);
//   renderer.renderTransitAspect({ transiting: "saturn", natal: "moon", aspect: "square" });
//
// Selection is authored-or-v3-or-SOURCE_GAP. Never resurrect a legacy helper below this.

import {
  SourceGapError,
  vocabularyBodyForVoice,
  type DailyGlanceVariantSet,
  type HookRow,
  type TemplatesFile,
  type RowsFile
} from "./renderFallback.browser";
import {
  fillDailyGlancePersonSlots,
  type DailyGlancePersonSlots
} from "./dailyGlanceVoice.browser";
import { isGovernedReaderEligible, synastryReaderTier, transitReaderTier, type SynastryReaderTier, type TransitReaderTier } from "./readerEligibility.browser.ts";
import { normalizeLunationSign } from "./lunationNormalization.mjs";
import { sharedLunationEclipseSectionKey } from "./lunationEclipseSectionKeys.mjs";
import { sha256Text } from "./contentIntegrity.mjs";
import { isStudioLunationRevision, isPinnedLunationBookRevision } from './lunationStudioRevision.mjs';
import { personalTransitCopyVersion } from "./personalTransitCopyVersions.mjs";

export interface AuthoredCard {
  contentKey: string;
  content_role: string;
  planet?: string;
  sign?: string;
  entry_year?: number;
  valid_from?: string;
  valid_to?: string;
  archive_only?: boolean;
  article_variant?: "retrograde";
  key_dates_mode?: "engine";
  headline?: string;
  body?: string;
  body_you?: string;
  body_they?: string;
  body_you_alternate?: string;
  body_they_alternate?: string;
  alternate_headline?: string;
  alternate_copy_sha256?: string;
  preview_note?: string;
  core_theme?: string;
  sign_jurisdiction?: string;
  lived_experience?: string;
  rulership_twist?: string;
  history_echo?: string;
  history_policy?: string;
  preview_policy?: string;
  closing_charge?: string;
  key_dates?: SkyArticleKeyDate[];
  rising_horoscopes?: { rising_sign: string; body: string }[];
  article_structure?: "final-v1";
  article_sections?: SkyArticleSection[];
  review_status?: string;
  approval?: {
    approvalLevel?: string | null;
    recordPath?: string | null;
    payloadSha256?: string | null;
    approvedAt?: string | null;
  } | null;
  eclipse_section?: string;
  suppress_cycle_anchor?: boolean;
  source_keys?: string[];
  promotion_authorized?: boolean;
  protected_content?: {
    policy?: string;
    body_sha256?: string;
    source_body_sha256?: string;
    source_opening_sha256?: string;
    source_remainder_sha256?: string;
    preservedBookRemainderSha256?: string;
    approved_omissions?: {
      start: number;
      end: number;
      sha256: string;
      text: string;
      ownerApproved: boolean;
      approvedAt?: string;
    }[];
  };
}
export interface TransitLibFile { authoredCards: AuthoredCard[] }
export interface TransitRendererOpts { allowUnreviewed?: boolean; blockedContentKeys?: readonly string[] }

export interface TransitHouseFacts { planet: string; house: number; sign?: string | null; window?: string | null; voice?: string; variant?: number | null; events?: { natal: string; natalHouse?: number | null; aspect: string; window?: string | null }[]; isRetrograde?: boolean }
export interface TransitAspectFacts { variantSeed?: string; copyVersion?: "primary" | "alternate"; transiting: string; natal: string; aspect: string; variant?: string | number | null; pass?: 1 | 2 | 3 | number | null; sign?: string | null; transitHouse?: string | number | null; natalHouse?: string | number | null; isRetrograde?: boolean; window?: string | null; voice?: string }
export interface TransitRetroFacts { planet: string; sign?: string | null; window?: string | null; format?: "card" | "article" }
export interface TransitLabelFacts { transiting: string; natal: string; aspect: string; window?: string | null }
export interface DailyGlanceFacts {
  natal?: string;
  aspect?: string;
  house?: number | null;
  dateKey?: string | null;
  userId?: string | null;
  previousVariantId?: string | null;
  voice?: "you" | "they";
  personSlots?: Partial<DailyGlancePersonSlots>;
}
export interface BondTransitFacts {
  transiting: string;
  aspect: string;
  endpointPlanet: string;
  endpointOwner: "reader" | "friend";
  activatedPlanets: string[];
  otherName: string;
  friendPossessivePronoun?: string | null;
  sign?: string | null;
  variant?: number | null;
  // Accepted for older callers; display position never changes the authored source.
  duplicateIndex?: number | null;
  window?: string | null;
}
export interface LunationHoroscopeFacts {
  kind: string;
  sign: string;
  risingSign: string;
  eventDate?: string;
  matchingNewMoon?: {
    exactAt: string;
    sign: string;
  } | null;
  timeZone?: string;
  house?: number;
  moonHouse?: number;
  sunHouse?: number | null;
  ruler?: string | null;
  rulerHouse?: number | null;
  rulerRetrograde?: boolean;
  uranusHouse?: number | null;
  uranusLayerActive?: boolean;
  weekly?: boolean;
}
export interface LunationEventCardFacts extends LunationHoroscopeFacts {
  eventDate: string;
  blendFallbackEnabled?: boolean;
}
export interface CompatFacts { planet: string; signA: string; signB: string; otherName: string }
export interface SynastryAspectFacts {
  planetA: string;
  planetB: string;
  aspect: string;
  otherName: string;
  otherPronouns?: { subject?: string | null; object?: string | null; possessive?: string | null } | null;
  romanticAllowed?: boolean;
  relationshipType?: string | null;
}
export interface SkyEvent { type: string; a?: string; b?: string; aspect?: string; sign?: string; aSign?: string; bSign?: string; houseA?: number; houseB?: number; dateLine?: string; exactDate?: string; exactDateKey?: string; exactDegree?: number; applying?: boolean }
export interface SkySeasonFacts { sign: string; events?: SkyEvent[] }
export interface SkyHoroscopeFacts { risingSign: string; events?: SkyEvent[] }
export interface SkyPlacementFacts {
  planet: string;
  sign: string;
  surface?: "sky" | "calendar";
  events?: SkyEvent[];
  asOfDate?: string | null;
  articleMode?: "current" | "archive";
  articleKey?: string | null;
  entryDate?: string | null;
  exitDate?: string | null;
  priorSign?: string | null;
  priorSignEntryDate?: string | null;
  priorSignExitDate?: string | null;
  previousResidencyEntryDate?: string | null;
  previousResidencyExitDate?: string | null;
  residencyPasses?: Array<{ entryDate: string; exitDate: string }> | null;
  residencyStations?: Array<{ occursAt: string; direction: "retrograde" | "direct" }> | null;
  hasPriorIngress?: boolean;
  historyEligible?: boolean;
  historyEntryDate?: string | null;
  historyExitDate?: string | null;
  historyDegreeRange?: string | null;
  risingHouseMap?: Record<string, number>;
  egressDate?: string | null;
  isRetrograde?: boolean;
  isShadowPhase?: boolean;
  includePlanetLore?: boolean;
  includeSignLore?: boolean;
}
export interface SkyPlacementHouseCoreFacts { planet: string; sign: string; house: number }
export interface SkyArticleKeyDate {
  date: string;
  endDate?: string;
  label: string;
  sign?: string;
  degree?: number;
  event?: string;
}

export const TRUE_LILITH_KEY_DATES_INTRO = "True Black Moon Lilith stations about once a month, so it crosses the same degrees several times before it finally moves on.";

export function skyPlacementKeyDates({
  planet,
  sign,
  residencyPasses,
  residencyStations
}: Pick<SkyPlacementFacts, "planet" | "sign" | "residencyPasses" | "residencyStations">): SkyArticleKeyDate[] {
  const passes = (residencyPasses ?? [])
    .filter((pass) => {
      const entry = new Date(pass.entryDate);
      const exit = new Date(pass.exitDate);
      return !Number.isNaN(entry.getTime())
        && !Number.isNaN(exit.getTime())
        && entry.getTime() <= exit.getTime();
    })
    .sort((left, right) => left.entryDate.localeCompare(right.entryDate));
  if (passes.length === 0) return [];

  const keyDates: SkyArticleKeyDate[] = passes.map((pass, index) => ({
    date: pass.entryDate,
    endDate: pass.exitDate,
    label: passes.length > 1 ? `Pass ${index + 1} of ${passes.length}` : "",
    event: "residency-pass"
  }));
  const stationSign = String(sign ?? "").trim();
  for (const station of residencyStations ?? []) {
    const occursAt = new Date(station.occursAt);
    if (Number.isNaN(occursAt.getTime())) continue;
    const isVerifiedInsidePass = passes.some((pass) => (
      occursAt.getTime() >= new Date(pass.entryDate).getTime()
      && occursAt.getTime() <= new Date(pass.exitDate).getTime()
    ));
    if (!isVerifiedInsidePass || !stationSign) continue;
    keyDates.push({
      date: station.occursAt,
      label: `${title(planet)} stations ${station.direction} in ${title(stationSign)}`,
      event: `station-${station.direction}`
    });
  }
  return keyDates.sort((left, right) => left.date.localeCompare(right.date));
}

export function skyPlacementKeyDatesIntro(
  facts: Pick<SkyPlacementFacts, "planet" | "sign" | "residencyPasses" | "residencyStations">
): string | null {
  return String(facts.planet ?? "").trim().toLowerCase() === "lilith"
    && skyPlacementKeyDates(facts).length > 0
    ? TRUE_LILITH_KEY_DATES_INTRO
    : null;
}
export type SkyArticleSectionKind =
  | "seasonal-context"
  | "ingress"
  | "planet-education"
  | "collective-read"
  | "collective-era"
  | "dated-aspect"
  | "event-interaction"
  | "exit-tone-shift"
  | "historic-movement"
  | "retrograde-variant";
export interface SkyArticleSection {
  kind: SkyArticleSectionKind;
  body: string;
  heading?: string;
  event_type?: string;
  a?: string;
  b?: string;
  aspect?: string;
  exact_date?: string;
  degree?: number;
}
export interface SkyArticleRenderedSection {
  kind: SkyArticleSectionKind;
  heading: string;
  body: string;
}
export interface CircleMember { name?: string | null; body?: string; isReader?: boolean }
export interface CircleStoryFacts {
  trigger: "profection" | "lunation" | "retro" | "return" | "synastry";
  names?: (string | null | undefined)[]; // friend display names, reader excluded
  includesReader?: boolean;
  members?: CircleMember[]; // per-person sections, pre-rendered by the engine via the voice param
  house?: number;                        // profection
  kind?: "full" | "new"; sign?: string; dateLine?: string; // lunation
  planet?: string; window?: string;      // retro / return
  nameA?: string; nameB?: string; planetA?: string; planetB?: string; aspect?: string; // synastry
}
export interface CircleRenderResult { headline: string; subtitle: string; names: string; body: string; sections: { name: string; body: string }[]; question: string | null; parts: string[]; templateKey: string; contentKey?: string }
type CircleRow = { contentKey: string; body_you: string; headline?: string; question?: string };
export interface PairDailyFacts {
  reader: { handle?: string | null; clauseKey: string };
  friend: { handle?: string | null; displayName?: string | null; clauseKey: string };
  shared?: {
    kind: "bond" | "moon" | null;
    family?: "soft" | "hard";
    element?: "fire" | "earth" | "air" | "water";
    transiting?: string | null;
  };
  variant?: number | null;
}
export interface TransitRenderResult {
  headline: string;
  body: string;
  parts: string[];
  partSourceKeys?: string[][];
  templateKey: string;
  contentKey?: string;
  sourceKeys?: string[];
  paragraphSources?: { text: string; sources: { contentKey: string; field: string; audience: string }[] }[];
  headlineSources?: { contentKey: string; field: string; audience: string }[];
  phaseSignSpecificity?: "exact-reviewed" | "sign-derived";
  window?: string | null;
  tagline?: string | null;
  closingCharge?: string | null;
  keyDates?: SkyArticleKeyDate[];
  keyDatesIntro?: string | null;
  articleWindow?: string | null;
  articleMode?: "current" | "archive" | null;
  risingHoroscopes?: { risingSign: string; body: string }[];
  articleSections?: SkyArticleRenderedSection[];
  variantId?: string;
  provenanceTier?: TransitReaderTier;
  reviewFlags?: {
    id: "conditional-section-omitted";
    status: "needs_review";
    sectionId: string;
    omittedContentKey: string;
    fallbackContentKey: string | null;
    reason: "missing-or-ineligible";
  }[];
}
export interface SynastryRenderResult extends TransitRenderResult {
  tag: string | null;
  synastryTier: SynastryReaderTier;
}
export interface TransitLabelResult { label: string; noun: string; window: string }

function dailyGlanceHash(value: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function dailyGlanceDayNumber(dateKey?: string | null) {
  if (!dateKey) return null;
  const parsed = Date.parse(`${dateKey.slice(0, 10)}T00:00:00.000Z`);
  return Number.isFinite(parsed) ? Math.floor(parsed / 86_400_000) : null;
}

export function selectDailyGlanceVariantSet({
  variantSet,
  primary,
  dateKey,
  contentKey,
  userId,
  previousVariantId,
  allowUnreviewed = false
}: {
  variantSet?: DailyGlanceVariantSet;
  primary: { headline: string; body: string };
  dateKey?: string | null;
  contentKey: string;
  userId?: string | null;
  previousVariantId?: string | null;
  allowUnreviewed?: boolean;
}) {
  const fallback = { id: "primary", ...primary };
  if (!variantSet || variantSet.pairing_policy !== "explicit_pairs_only") return fallback;
  const eligible = (kind: "headline" | "body" | "pairing", item: { id: string; review_status: string; approval?: AuthoredCard["approval"] }) => (
    isGovernedReaderEligible({
      ...item,
      contentKey: `daily-glance-variant/${contentKey}/${kind}/${item.id}`
    }, { allowUnreviewed })
  );
  const headlines = new Map(variantSet.headlines.filter((item) => eligible("headline", item)).map((item) => [item.id, item.text]));
  const bodies = new Map(variantSet.bodies.filter((item) => eligible("body", item)).map((item) => [item.id, item.text]));
  const pairs = variantSet.pairings
    .filter((pairing) => eligible("pairing", pairing))
    .map((pairing) => ({ id: pairing.id, headline: headlines.get(pairing.headline_id), body: bodies.get(pairing.body_id) }))
    .filter((pair): pair is { id: string; headline: string; body: string } => Boolean(pair.headline && pair.body));
  if (!pairs.some((pair) => pair.id === "primary")) pairs.unshift(fallback);
  const dayNumber = dailyGlanceDayNumber(dateKey);
  if (pairs.length === 1 || dayNumber === null) return pairs[0] ?? fallback;
  const offset = dailyGlanceHash(`${contentKey}|${userId ?? "shared"}`) % pairs.length;
  let index = ((dayNumber + offset) % pairs.length + pairs.length) % pairs.length;
  if (previousVariantId && pairs[index]?.id === previousVariantId && pairs.length > 1) {
    index = (index + 1) % pairs.length;
  }
  return pairs[index] ?? fallback;
}

type Ctx = Record<string, string | null | undefined>;

const FAST = new Set(["moon", "mercury", "venus", "mars"]);
const HEAVY = new Set(["saturn", "uranus", "neptune", "pluto", "chiron"]);
const ANGLES = new Set(["ascendant", "midheaven", "descendant", "imum-coeli"]);
const ELEMENT: Record<string, string> = { aries: "fire", leo: "fire", sagittarius: "fire", taurus: "earth", virgo: "earth", capricorn: "earth", gemini: "air", libra: "air", aquarius: "air", cancer: "water", scorpio: "water", pisces: "water" };
const GROUP: Record<string, string> = { conjunction: "conjunction", square: "hard", opposition: "hard", trine: "soft", sextile: "soft" };
// default time windows by transiting-planet speed; the engine may override via facts.window
const WINDOW_ASPECT: Record<string, string> = { moon: "Today", sun: "This week", mercury: "This week", venus: "This week", mars: "For the next couple of weeks", jupiter: "This month", saturn: "For the next few months", uranus: "For the next few months", neptune: "For the next few months", pluto: "For the next few months", chiron: "For the next few months", "north-node": "For the next few months", "south-node": "For the next few months", lilith: "This month" };
const WINDOW_HOUSE: Record<string, string> = { moon: "For the next couple of days", sun: "This month", mercury: "For the next few weeks", venus: "For the next few weeks", mars: "For the next month or two" };
// typical retrograde lengths; engine overrides with real dates via facts.window
const WINDOW_RETRO: Record<string, string> = { mercury: "For about three weeks", venus: "For about six weeks", mars: "For the next couple of months", jupiter: "For about four months", saturn: "For about four and a half months", uranus: "For about five months", neptune: "For about five months", pluto: "For about five months", chiron: "For about five months" };
const ORD: Record<number, string> = { 1: "1st", 2: "2nd", 3: "3rd" };

const ordinal = (n: number) => ORD[n] ?? `${n}th`;
const title = (s: string) => s.split("-").map((p) => p[0].toUpperCase() + p.slice(1)).join(" ");

function localizedLunationDateParts(exactAt: string, timeZone: string, label: string) {
  const date = new Date(exactAt);
  if (!Number.isFinite(date.getTime())) {
    throw new SourceGapError(`SOURCE_GAP: invalid ${label} timestamp ${exactAt}`);
  }
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "long",
      day: "numeric"
    }).formatToParts(date);
    const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
    const year = Number(value("year"));
    const month = value("month");
    const day = Number(value("day"));
    if (!year || !month || !day) throw new Error("missing calendar date part");
    return { year, month, day };
  } catch {
    throw new SourceGapError(`SOURCE_GAP: invalid reader timezone ${timeZone}`);
  }
}
const NEEDS_ARTICLE = new Set(["sun", "moon", "north-node", "south-node"]);
// mid-sentence reference: "the Sun", optionally with its current sign: "the Sun in Leo"
const transitRef = (planet: string, sign?: string | null) => `${NEEDS_ARTICLE.has(planet) ? "the " : ""}${title(planet)}${sign ? ` in ${title(sign)}` : ""}`;
const fillTokens = (body: string, ctx: Ctx) => body.replace(/\{\{([\w.]+)\}\}/g, (_, k) => ctx[k] ?? `{{${k}}}`);
const fill = (body: string, ctx: Ctx) => fillTokens(body, ctx).replace(/\s{2,}/g, " ").trim();
const READER_HOLDER_VERBS = new Map<string, string>(Object.entries({
  is: "are", was: "were", has: "have", does: "do", feels: "feel", gives: "give",
  keeps: "keep", makes: "make", helps: "help", responds: "respond", reaches: "reach",
  brings: "bring", tends: "tend", wants: "want", pushes: "push", needs: "need",
  starts: "start", sees: "see", shows: "show", thinks: "think", notices: "notice",
  knows: "know", believes: "believe", hears: "hear", takes: "take", begins: "begin",
  experiences: "experience", changes: "change", gets: "get", ends: "end", acts: "act",
  becomes: "become", presses: "press", pays: "pay", offers: "offer", presents: "present",
  names: "name", reacts: "react", adds: "add", recognizes: "recognize", resents: "resent",
  reads: "read", resists: "resist", supports: "support", turns: "turn", mistakes: "mistake",
  says: "say", guards: "guard", looks: "look", stays: "stay", expands: "expand",
  reminds: "remind", corrects: "correct", tries: "try", jumps: "jump", catches: "catch",
  probes: "probe", pulls: "pull", means: "mean", enjoys: "enjoy", grounds: "ground",
  commits: "commit", drifts: "drift", edits: "edit", comes: "come", explains: "explain",
  adjusts: "adjust", insists: "insist", states: "state", seems: "seem", moves: "move",
  decides: "decide", softens: "soften", likes: "like", enters: "enter",
  introduces: "introduce", handles: "handle", encourages: "encourage", speaks: "speak",
  appreciates: "appreciate"
}));
const READER_HOLDER_ADVERBS = "(?:usually|often|also|still|readily|completely|quickly|emotionally|actually|almost|naturally|only|then)";
const READER_HOLDER_VERB_PATTERN = [...READER_HOLDER_VERBS.keys()].join("|");
function renderSynastryPairVoice(body: string, holders: Ctx) {
  const readerHolder = holders.holder1 === "you" ? "holder1" : "holder2";
  const marker = "__reader_holder__";
  let rendered = fillTokens(body, { ...holders, [readerHolder]: marker }).trim();
  rendered = rendered
    .replace(new RegExp(`${marker}'s`, "g"), "your")
    .replace(
      new RegExp(`(?<!from\\s)${marker}(\\s+(?:(?:${READER_HOLDER_ADVERBS})\\s+)*)(?:${READER_HOLDER_VERB_PATTERN})\\b`, "g"),
      (match: string, spacing: string) => {
        const verb = match.slice(marker.length + spacing.length);
        return `you${spacing}${READER_HOLDER_VERBS.get(verb) ?? verb}`;
      }
    )
    .replaceAll(marker, "you")
    .replace(/(^|[.!?]\s+)you\b/g, "$1You");
  return rendered;
}


// sentence-start window phrase -> mid-sentence ("Until Nov 13" -> "through Nov 13")
const inlineWindow = (w: string | null | undefined): string | null => {
  if (!w) return null;
  if (w.startsWith("Until ")) return "through " + w.slice(6);
  if (w.startsWith("For the next")) return "over the next" + w.slice(12);
  if (w.startsWith("For about")) return "for about" + w.slice(9);
  return w.charAt(0).toLowerCase() + w.slice(1);
};
const serialList = (items: string[]) => {
  if (items.length < 2) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
};

const FRIEND_IMPERATIVE = /(^|[.!?]\s+|\n+)(Don't|Do not|Either|Stop|Keep|Let|Give|Take|Check|Say|Ask|Enjoy|Make|Go|Trust|Put|Use|Change|Tell|Be|Try|Add|Finish|Clear|Get|Notice|Remember|Decide|Test|Write|Walk|Sit|Come|Pick|Hit|Revisit|Eat|Start|See|Shake|Rest|Reschedule|Lead|Treat|Reduce|Stay|Run|Choose|Review|Pay|Complete|Separate|Begin|Send|Follow|Hold|Stick|Conserve|Reform|Enlist|Aim|Fight|Bring|Drain|Count|Read|Skip|Look|Call|Move|Leave|Postpone|Verify|Request|Delay|Spend|Accept|Speak|Expect|Renegotiate|Know|Direct)\b/g;
const FRIEND_REPORTED_SUBJECT_YOU = /\b(tell|tells|told|show|shows|showed|remind|reminds|reminded|teach|teaches|taught)\s+you\s+(are|were|have|had|can|could|will|would|should|may|might|must|do|did)\b/gi;
const FRIEND_PREPOSITION_OBJECT_YOU = /\b(around|for|to|with|without|at|from|of|about|through|toward|towards|against|between|among|by|beside|behind|under|over|in|inside|outside|into|onto|off|near|within)\s+you\b/gi;
const FRIEND_VERB_OBJECT_YOU = /\b(find|finds|found|finding|help|helps|helped|helping|give|gives|gave|giving|pull|pulls|pulled|pulling|support|supports|supported|supporting|affect|affects|affected|affecting|remind|reminds|reminded|reminding|satisfy|satisfies|satisfied|satisfying|cheer|cheers|cheered|cheering|ask|asks|asked|asking|tell|tells|told|telling|leave|leaves|left|leaving|show|shows|showed|showing|make|makes|made|making|let|lets|letting|keep|keeps|kept|keeping|cost|costs|costing|teach|teaches|taught|teaching|push|pushes|pushed|pushing|hold|holds|held|holding|stop|stops|stopped|stopping)\s+you\b/gi;

export function friendVoiceFromReaderCopy(body: string, _name: string) {

  let rendered = body
    .replace(/\byourself\b/gi, "themselves")
    .replace(/\byourselves\b/gi, "themselves")
    .replace(/\byours\b/gi, "theirs")
    .replace(/\byou('re|’re|'ve|’ve|'ll|’ll|'d|’d)\b/gi, (_, verb: string) => (
      `they${verb.toLowerCase().replace("’", "'")}`
    ))
    .replace(/\byour\b/gi, (source: string) => /^[A-Z]/.test(source) ? "Their" : "their")
    .replace(
      FRIEND_REPORTED_SUBJECT_YOU,
      (_, governor: string, auxiliary: string) => `${governor} they ${auxiliary}`
    )
    .replace(FRIEND_PREPOSITION_OBJECT_YOU, (_, governor: string) => `${governor} them`)
    .replace(FRIEND_VERB_OBJECT_YOU, (_, governor: string) => `${governor} them`)
    .replace(/\byou\b/gi, (source: string) => (/^[A-Z]/.test(source) ? "They" : "they"));

  rendered = rendered.replace(FRIEND_IMPERATIVE, (_, prefix: string, verb: string) => {
    const subject = "They";
    const normalizedVerb = verb.toLowerCase();

    if (normalizedVerb === "don't" || normalizedVerb === "do not") {
      return `${prefix}${subject} should not`;
    }

    return `${prefix}${subject} should ${normalizedVerb}`;
  });

  return rendered.replace(/(^|[.!?]\s+|\n+)they\b/g, "$1They");
}

function eligibleRowsByKey<T extends { contentKey: string; review_status?: string }>(
  rows: T[],
  allowUnreviewed: boolean
): Map<string, T> {
  const candidates = new Map<string, T[]>();
  for (const row of rows) {
    const keyed = candidates.get(row.contentKey) ?? [];
    keyed.push(row);
    candidates.set(row.contentKey, keyed);
  }

  return new Map(
    [...candidates]
      .map(([key, keyed]) => [
        key,
        [...keyed]
          .reverse()
          .find((candidate) => isGovernedReaderEligible(candidate, { allowUnreviewed }))
      ] as const)
      .filter((entry): entry is readonly [string, T] => Boolean(entry[1]))
  );
}

export function createTransitSynastryRenderer(
  transitLib: TransitLibFile,
  templatesFile: TemplatesFile,
  rowsFile: RowsFile,
  opts: TransitRendererOpts = {}
) {
  const allowUnreviewed = Boolean(opts.allowUnreviewed);
  const blockedKeys = new Set(opts.blockedContentKeys ?? []);
  const assertKey = (key: string) => assertPublicationKey(key, blockedKeys, SourceGapError);
  const cards = eligibleRowsByKey(transitLib.authoredCards, allowUnreviewed);
  const vocab = eligibleRowsByKey(rowsFile.vocabularyRows, allowUnreviewed);
  const hooks = eligibleRowsByKey(rowsFile.hookRows ?? [], allowUnreviewed);
  for (const map of [cards, vocab, hooks]) guardPublicationMap(map, assertKey);
  const fill = (body: string, ctx: Ctx): string => resolveZodiacSeasonVariables(body, ctx, hooks)
    .replace(/\{\{([\w.]+)\}\}/g, (_: string, k: string) => ctx[k] ?? `{{${k}}}`)
    .replace(zodiacSeasonVariableNames(body).length ? /$^/g : /\s{2,}/g, " ").trim();

  function renderSkyPlacementHouseCore({ planet, sign, house }: SkyPlacementHouseCoreFacts) {
    const normalizedPlanet = String(planet ?? "").trim().toLowerCase();
    const normalizedSign = String(sign ?? "").trim().toLowerCase();
    const normalizedHouse = Number(house);
    const key = `house-horoscope-core/${normalizedPlanet}/${normalizedSign}/house-${normalizedHouse}`;
    const row = hooks.get(key);

    if (
      !Number.isInteger(normalizedHouse)
      || normalizedHouse < 1
      || normalizedHouse > 12
      || !row
      || row.content_role !== "house_horoscope_core"
      || row.grammar_frame !== "second_person_block"
      || !row.body_you
    ) {
      throw new SourceGapError(`SOURCE_GAP: house horoscope core ${normalizedPlanet}/${normalizedSign}/house-${normalizedHouse}`);
    }

    return {
      body: row.body_you,
      contentKey: row.contentKey,
      house: normalizedHouse,
      templateKey: `house-horoscope-core/${normalizedPlanet}-${normalizedSign}-v1`
    };
  }

  const tpl = (key: string) => {
    assertKey(key);
    const t = templatesFile.templates.find((x) => x.contentKey === key);
    if (!t) throw new SourceGapError(`SOURCE_GAP: missing template ${key}`);
    return t;
  };
  const card = (k: string): AuthoredCard | null => cards.get(k) ?? null;
  const skyArticles = [...cards.values()].filter((candidate) => (
    candidate.contentKey.startsWith("sky-article/")
  ));
  const articleDay = (value?: string | null) => {
    const day = value?.slice(0, 10);
    return day && /^\d{4}-\d{2}-\d{2}$/u.test(day) ? day : null;
  };
  const articleDateLabel = (value: string) => new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
  const articleWindow = (candidate: AuthoredCard) => (
    candidate.valid_from && candidate.valid_to
      ? `${articleDateLabel(candidate.valid_from)} – ${articleDateLabel(candidate.valid_to)}`
      : null
  );
  const selectSkyArticle = ({
    planet,
    sign,
    asOfDate,
    articleMode = "current",
    articleKey,
    isRetrograde = false,
    isShadowPhase = false
  }: SkyPlacementFacts) => {
    const pair = skyArticles.filter((candidate) => (
      candidate.planet === planet && candidate.sign === sign
    ));

    if (articleMode === "archive") {
      return articleKey
        ? pair.find((candidate) => candidate.contentKey === articleKey) ?? null
        : null;
    }

    const day = articleDay(asOfDate);
    if (!day) {
      return null;
    }

    const inWindow = pair.filter((candidate) => (
      !candidate.archive_only
      && candidate.article_structure === "final-v1"
      && Boolean(candidate.valid_from && candidate.valid_to)
      && candidate.valid_from! <= day
      && candidate.valid_to! >= day
    ));
    const retrogradeWindow = isRetrograde || isShadowPhase;
    return (
      retrogradeWindow
        ? inWindow.find((candidate) => candidate.article_variant === "retrograde")
          ?? inWindow.find((candidate) => candidate.article_variant !== "retrograde")
        : inWindow.find((candidate) => candidate.article_variant !== "retrograde")
    ) ?? null;
  };
  const skyPlacementHistoryAllowed = (
    planet: string,
    isRetrograde: boolean,
    historyEligible?: boolean
  ) => {
    if (typeof historyEligible === "boolean") {
      return historyEligible;
    }

    return new Set([
      "jupiter",
      "saturn",
      "uranus",
      "neptune",
      "pluto",
      "chiron",
      "north-node",
      "south-node"
    ]).has(planet) || (isRetrograde && ["mercury", "venus", "mars"].includes(planet));
  };
  const ARTICLE_SECTION_ORDER: Record<SkyArticleSectionKind, number> = {
    "seasonal-context": 1,
    ingress: 2,
    "planet-education": 3,
    "collective-read": 3,
    "collective-era": 4,
    "dated-aspect": 4,
    "event-interaction": 5,
    "exit-tone-shift": 6,
    "historic-movement": 7,
    "retrograde-variant": 8
  };
  const ARTICLE_COPY_PUNCTUATION_FAILURE = /—|--/u;
  const ARTICLE_LITERAL_ENGINE_FACT = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?|(?:19|20)\d{2}|\d+(?:\.\d+)?\s*(?:°|degrees?))\b/u;
  const articleCopyFields = (candidate: AuthoredCard) => [
    candidate.headline,
    candidate.body,
    candidate.preview_note,
    candidate.core_theme,
    candidate.sign_jurisdiction,
    candidate.lived_experience,
    candidate.rulership_twist,
    candidate.history_echo,
    candidate.closing_charge,
    ...(candidate.article_sections ?? []).flatMap((section) => [section.heading, section.body]),
    ...(candidate.rising_horoscopes ?? []).map((entry) => entry.body)
  ].filter((value): value is string => typeof value === "string");
  const assertSkyArticleCopy = (candidate: AuthoredCard) => {
    for (const copy of articleCopyFields(candidate)) {
      if (ARTICLE_COPY_PUNCTUATION_FAILURE.test(copy)) {
        throw new SourceGapError(
          `SOURCE_GAP: sky article ${candidate.contentKey} contains a prohibited em dash or double hyphen`
        );
      }
    }
    if (candidate.article_structure === "final-v1") {
      for (const copy of (candidate.article_sections ?? []).flatMap((section) => [
        section.heading,
        section.body
      ]).filter((value): value is string => typeof value === "string")) {
        if (ARTICLE_LITERAL_ENGINE_FACT.test(copy)) {
          throw new SourceGapError(
            `SOURCE_GAP: sky article ${candidate.contentKey} hardcodes a date or degree outside an engine slot`
          );
        }
      }
    }
  };
  const articleSectionEvent = (
    section: SkyArticleSection,
    events: SkyEvent[]
  ): SkyEvent | null => {
    if (section.kind === "dated-aspect") {
      return events.find((event) => (
        event.type === "aspect"
        && event.aspect === section.aspect
        && new Set([event.a, event.b]).size === 2
        && new Set([event.a, event.b]).has(section.a)
        && new Set([event.a, event.b]).has(section.b)
      )) ?? null;
    }

    if (
      section.kind === "event-interaction"
      || (section.kind === "retrograde-variant" && section.event_type)
    ) {
      return events.find((event) => event.type === section.event_type) ?? null;
    }

    return null;
  };
  const articleSlotFill = (
    value: string,
    slots: Record<string, string | number | null | undefined>,
    contentKey: string
  ) => {
    const rendered = value.replace(/\{\{([\w.]+)\}\}/g, (_, key: string) => (
      slots[key] == null ? `{{${key}}}` : String(slots[key])
    )).trim();
    const leftover = rendered.match(/\{\{([\w.]+)\}\}/u);
    if (leftover) {
      throw new SourceGapError(
        `SOURCE_GAP: sky article ${contentKey} is missing engine slot ${leftover[1]}`
      );
    }
    return rendered;
  };
  const renderFinalSkyArticle = (
    candidate: AuthoredCard,
    facts: SkyPlacementFacts
  ): Pick<TransitRenderResult, "body" | "parts" | "articleSections" | "risingHoroscopes"> | null => {
    if (candidate.article_structure !== "final-v1") {
      return null;
    }

    assertSkyArticleCopy(candidate);
    const sections = candidate.article_sections ?? [];
    const kinds = new Set(sections.map((section) => section.kind));
    const hasOpening = facts.planet === "sun"
      ? kinds.has("seasonal-context") || kinds.has("ingress")
      : FAST.has(facts.planet)
        ? kinds.has("seasonal-context") && kinds.has("ingress")
        : kinds.has("ingress");
    if (!hasOpening || !kinds.has("collective-read") || !kinds.has("exit-tone-shift")) {
      throw new SourceGapError(
        `SOURCE_GAP: sky article ${candidate.contentKey} is missing a required FINAL section`
      );
    }

    const baseSlots = {
      entryDate: facts.entryDate,
      exitDate: facts.exitDate,
      historyEntryDate: facts.historyEntryDate,
      historyExitDate: facts.historyExitDate,
      historyDegreeRange: facts.historyDegreeRange
    };
    const renderedSections = sections
      .map((section, sourceIndex) => ({ section, sourceIndex }))
      .sort((first, second) => (
        ARTICLE_SECTION_ORDER[first.section.kind] - ARTICLE_SECTION_ORDER[second.section.kind]
        || first.sourceIndex - second.sourceIndex
      ))
      .flatMap(({ section }) => {
        if (
          section.kind === "historic-movement"
          && !skyPlacementHistoryAllowed(facts.planet, Boolean(facts.isRetrograde), facts.historyEligible)
        ) {
          return [];
        }
        if (
          section.kind === "retrograde-variant"
          && !facts.isRetrograde
          && !facts.isShadowPhase
        ) {
          return [];
        }

        const event = articleSectionEvent(section, facts.events ?? []);
        if (
          (
            section.kind === "dated-aspect"
            || section.kind === "event-interaction"
            || (section.kind === "retrograde-variant" && section.event_type)
          )
          && !event
        ) {
          return [];
        }
        if (section.exact_date && section.exact_date !== event?.exactDateKey) {
          throw new SourceGapError(
            `SOURCE_GAP: sky article ${candidate.contentKey} event date contradicts the ephemeris`
          );
        }
        if (
          section.exact_date
          && candidate.valid_from
          && candidate.valid_to
          && (section.exact_date < candidate.valid_from || section.exact_date > candidate.valid_to)
        ) {
          throw new SourceGapError(
            `SOURCE_GAP: sky article ${candidate.contentKey} event falls outside the article window`
          );
        }
        if (
          typeof section.degree === "number"
          && section.degree !== event?.exactDegree
        ) {
          throw new SourceGapError(
            `SOURCE_GAP: sky article ${candidate.contentKey} event degree contradicts the ephemeris`
          );
        }

        const slots = {
          ...baseSlots,
          aspectDate: event?.exactDate,
          eventDate: event?.exactDate,
          aspectDegree: event?.exactDegree,
          eventDegree: event?.exactDegree
        };
        return [{
          kind: section.kind,
          heading: section.heading
            ? articleSlotFill(section.heading, slots, candidate.contentKey)
            : "",
          body: articleSlotFill(section.body, slots, candidate.contentKey)
        }];
      });
    const risingRows = candidate.rising_horoscopes ?? [];
    const risingSigns = new Set(risingRows.map((entry) => entry.rising_sign));
    if (
      risingRows.length !== 12
      || risingSigns.size !== 12
      || !facts.risingHouseMap
    ) {
      throw new SourceGapError(
        `SOURCE_GAP: sky article ${candidate.contentKey} must provide twelve public rising horoscopes`
      );
    }
    const risingHoroscopes = risingRows.map((entry) => {
      const house = facts.risingHouseMap?.[entry.rising_sign];
      if (!house) {
        throw new SourceGapError(
          `SOURCE_GAP: sky article ${candidate.contentKey} is missing the ${entry.rising_sign} rising house`
        );
      }
      return {
        risingSign: title(entry.rising_sign),
        body: articleSlotFill(entry.body, {
          house,
          houseOrdinal: ordinal(house)
        }, candidate.contentKey)
      };
    });
    const parts = renderedSections.map((section) => section.body);
    return {
      body: parts.join("\n\n"),
      parts,
      articleSections: renderedSections,
      risingHoroscopes
    };
  };
  const hookVoice = (key: string, voice: "you" | "they"): string | null => {
    const r = hooks.get(key);
    return r ? ((voice === "you" ? r.body_you : r.body_they) ?? null) : null;
  };
  const result = (c: AuthoredCard, templateKey: string): TransitRenderResult =>
    ({
      headline: c.headline || "",
      body: c.body as string,
      parts: [c.body as string],
      partSourceKeys: [[c.contentKey]],
      sourceKeys: [c.contentKey],
      templateKey,
      contentKey: c.contentKey,
      provenanceTier: transitReaderTier(c) ?? undefined
    });

  const fillKeep = (body: string, ctx: Ctx): string => resolveZodiacSeasonVariables(body, ctx, hooks).replace(/\{\{([\w.]+)\}\}/g, (_: string, k: string) => (ctx[k] != null ? String(ctx[k]) : `{{${k}}}`)).trim();

  function renderTransitHouse({ planet, house, sign, window: win, voice = "you", variant, events, isRetrograde }: TransitHouseFacts): TransitRenderResult {
    const v = voice === "you" ? "you" : "they";
    // Two-layer authored lane (Mars pilot): house intro + house-sign synthesis, dual voice.
    // Requires sign; variant 2+ rotates to the Satori-register rows, falling back to base.
    if (sign) {
      const vk = variant && variant !== 1 ? `/variant-${variant}` : "";
      const intro = card(`authored/transit-house-intro/${planet}/${house}${vk}`) ?? card(`authored/transit-house-intro/${planet}/${house}`);
      const synth = card(`authored/transit-house-sign/${planet}/${house}/${sign}${vk}`) ?? card(`authored/transit-house-sign/${planet}/${house}/${sign}`);
      if (intro && synth) {
        const pick = (c: AuthoredCard) => (v === "you" ? (c.body_you ?? c.body) : (c.body_they ?? c.body)) as string;
        const nameCtx: Ctx = { Name: v === "they" ? voice : "" };
        const parts = [fillKeep(pick(intro), nameCtx), fillKeep(pick(synth), nameCtx)];
        const partSourceKeys = [[intro.contentKey], [synth.contentKey]];
        const headline = v === "you"
          ? `${title(planet)} moving through your ${ordinal(house)} house`
          : `${title(planet)} moving through their ${ordinal(house)} house`;
        if (isRetrograde) {
          const retroKey = `fallback-hook/transit-house-retro-overlay/${planet}`;
          const ro = hookVoice(retroKey, v);
          if (ro) {
            parts.push(fillKeep(ro, { Name: v === "they" ? voice : "" } as Ctx));
            partSourceKeys.push([retroKey]);
          }
        }
        for (const e of events ?? []) {
          try {
            const renderedEvent = isEligibleTransitReturn(planet, e.natal, e.aspect)
              ? renderTransitReturn({ planet })
              : renderTransitAspect({
                aspect: e.aspect, natal: e.natal, transiting: planet, sign,
                variant, voice, isRetrograde, window: e.window ?? null,
                transitHouse: house, natalHouse: e.natalHouse
              });
            parts.push(renderedEvent.body);
            partSourceKeys.push(renderedEvent.sourceKeys ?? [renderedEvent.contentKey ?? renderedEvent.templateKey]);
          } catch { /* SOURCE_GAP on an event never blocks the house card */ }
        }
        return {
          headline,
          body: parts.join("\n\n"),
          parts,
          partSourceKeys,
          sourceKeys: [...new Set(partSourceKeys.flat())],
          templateKey: "authored/transit-house-layered",
          contentKey: synth.contentKey,
          window: win ?? WINDOW_HOUSE[planet] ?? null
        };
      }
    }
    if (v === "you") { const c = card(`authored/transit-house/${planet}/${house}`); if (c) return result(c, "authored/transit-house"); }
    const T = tpl("fallback-template/transit.house");
    const houseTopic = vocab.get(`fallback-vocab/house-topic/${house}`)?.body;
    const effectRaw = hookVoice(`fallback-hook/transit-effect-house/${planet}`, v);
    const ctx: Ctx = {
      timeOpen: win ?? WINDOW_HOUSE[planet] ?? "Currently",
      signTitle: sign ? title(sign) : null, transitTitle: title(planet), transitRef: transitRef(planet, sign), houseOrdinal: ordinal(house),
      houseTopic, otherPoss: v === "they" ? `${voice}'s` : null,
      // what this planet DOES to that area of life, not just that it is visiting
      houseEffect: effectRaw && houseTopic ? fill(effectRaw, { houseTopic }) : null,
    };
    for (const slot of T.requiredSlots ?? []) if (ctx[slot] == null) throw new SourceGapError(`SOURCE_GAP: transit-house ${planet}/${house} (no card, fallback slot ${slot} missing)`);
    const body = fill(v === "you" ? (T.body_you ?? T.body) : (T.body_they ?? T.body), ctx);
    return { headline: fill((v === "you" ? T.headline : (T.headline_they ?? T.headline)) ?? "", ctx), body, parts: [body], templateKey: T.contentKey };
  }

  function renderTransitAspect({ transiting, natal, aspect, copyVersion = "primary", variant, variantSeed, pass, sign, transitHouse, natalHouse, isRetrograde, window: win, voice = "you" }: TransitAspectFacts): TransitRenderResult {
    // voice: "you" (reader) or a friend's display name. Friend views use the same approved
    // authored unit, adapted deterministically to third person when no authored friend body exists.
    const v = voice === "you" ? "you" : "they";
    const otherPoss = v === "they" ? "their" : null;
    const g = GROUP[aspect] ?? aspect; // accepts group names directly
  // Lilith conjunction/opposition remains the baseline. The owner's v21 approval
  // also permits soft contacts when their saved source has explicit owner approval.
  if (natal === "lilith" && aspect !== "conjunction" && aspect !== "opposition") {
    const approvedSoft = ["trine", "sextile", "soft"].includes(aspect)
      && [aspect, "soft"].some(kind => { const source = card(`authored/transit-aspect/${transiting}/lilith/${kind}`); return source && transitReaderTier(source) === "exact-owner-approved"; });
    if (!approvedSoft) throw new SourceGapError(`SOURCE_GAP: lilith needs an exact owner-approved soft passage (got ${aspect})`);
  }
  // Node cards are conjunction-focused (owner 2026-07-28): authored rows exist only for
  // conjunctions; other node aspects fall through to the legacy fallback (sky pipeline uses them).

    // Batch 3 sharing rule, direction-aware: a conjunction reads as the hard unit when a
    // heavy planet is involved and as the soft unit otherwise. Soft/hard only borrow the
    // conjunction unit when its tone matches (soft for light pairs, hard for heavy pairs).
    const isHeavy = HEAVY.has(transiting) || HEAVY.has(natal);
    const SHARE: Record<string, string[]> = {
      conjunction: isHeavy ? ["hard", "soft"] : ["soft", "hard"],
      soft: isHeavy ? [] : ["conjunction"],
      hard: isHeavy ? ["conjunction"] : [],
    };
    const groupsToTry = [g, ...(SHARE[g] ?? [])];
    const tryKeys: string[] = [];
    const moonVariant = transiting === "moon"
      ? selectMoonTransitVariant([...cards.keys(), ...blockedKeys], transiting, natal, aspect, variant, variantSeed) : null;
    const push = (a: string, b: string) => {
      const situation = transitAspectSituationKey(a, b, aspect, sign, transitHouse, natalHouse);
      if (situation) tryKeys.push(situation);
      if (pass && pass >= 1 && pass <= 3) {
        tryKeys.push(`authored/transit-aspect/${a}/${b}/${aspect}/pass-${pass}`);
        if (g !== aspect) tryKeys.push(`authored/transit-aspect/${a}/${b}/${g}/pass-${pass}`);
      }
      if (a === transiting && b === natal && moonVariant) tryKeys.push(moonVariant);
      if (variant) {
        tryKeys.push(`authored/transit-aspect/${a}/${b}/${aspect}/variant-${variant}`);
        if (g !== aspect) tryKeys.push(`authored/transit-aspect/${a}/${b}/${g}/variant-${variant}`);
      }
      tryKeys.push(`authored/transit-aspect/${a}/${b}/${aspect}`);
      for (const gg of groupsToTry) {
        if (gg !== aspect) tryKeys.push(`authored/transit-aspect/${a}/${b}/${gg}`);
      }
      tryKeys.push(`authored/transit-aspect/${a}/${b}/any`);
    };
    push(transiting, natal);
    if (FAST.has(transiting) && FAST.has(natal)) push(natal, transiting); // mirror rule (Batch 4)
    tryKeys.push(`authored/transit-aspect/any/${natal}/${g}`, `authored/transit-aspect/any/${natal}/conjunction`);
    for (const k of prioritizeExactTransitSources(tryKeys, transiting, natal, aspect, moonVariant)) {
    const sourceCard = card(k);
    const c = sourceCard ? personalTransitCopyVersion(sourceCard, copyVersion, v) as AuthoredCard : null;
    if (c) {
      // v2 aspect library (owner-approved 2026-07-27/28): authored bodies carry
      // {{aspectWord}} and {{untilDate}} slots so the closer names the exact aspect and window.
      const AW = { conjunction: "conjunct", square: "square", opposition: "opposite", trine: "trine", sextile: "sextile" };
      const untilDate = win ? String(win).replace(/^until\s+/i, "") : null;
      const readerBody = c.body_you ?? c.body;
      // An empty exact overlay must not hide the serving family card.
      if (v === "you" ? !readerBody : !c.body_they && !readerBody) continue;
      let aBody = v === "you"
        ? readerBody
        : fillKeep(c.body_they ?? friendVoiceFromReaderCopy(readerBody ?? "", voice), { Name: voice });
      aBody = aBody.replace(/\{\{aspectWord\}\}/g, AW[aspect] ?? aspect);
      aBody = untilDate ? aBody.replace(/\{\{untilDate\}\}/g, untilDate) : aBody.replace(/ until \{\{untilDate\}\}/g, "");
      const contributions = [{ text: aBody, keys: [c.contentKey], start: 0 }];
      // Aspect-gated inserts (owner 2026-07-28): exact-aspect-only paragraphs appended to
      // the matching card (e.g. the solar-return note on the Sun-Sun conjunction).
      const gatedInsert = card(`authored/transit-aspect-insert/${transiting}/${natal}/${aspect}`);
      if (gatedInsert) {
        const readerInsert = gatedInsert.body_you ?? gatedInsert.body;
        const insBody = v === "you"
          ? readerInsert
          : gatedInsert.body_they ?? (readerInsert ? friendVoiceFromReaderCopy(readerInsert, voice) : null);
        if (insBody) { contributions.push({ text: insBody, keys: [gatedInsert.contentKey], start: aBody.length }); aBody = `${aBody}\n\n${insBody}`; }
      }
      // Fog-decision note (owner 2026-07-28): rotates one of four variants under Neptune pressure cards.
      if (transiting === "neptune" && (g === "hard" || g === "conjunction")) {
        const NAT = ["sun","moon","mercury","venus","mars","jupiter","saturn","uranus","neptune","pluto","midheaven","ascendant"];
        const fnIdx = (((NAT.indexOf(natal) + (variant ?? 0)) % 4) + 4) % 4 + 1;
        const fogRow = hooks.get(`fallback-hook/fog-note/variant-${fnIdx}`);
        const fogNote = v === "you"
          ? fogRow?.body_you
          : fogRow?.body_they ?? (fogRow?.body_you ? friendVoiceFromReaderCopy(fogRow.body_you, voice) : null);
        if (fogNote) { contributions.push({ text: fogNote, keys: [fogRow.contentKey], start: aBody.length }); aBody = `${aBody}\n\n${fogNote}`; }
      }
      const authoredHeadline = v === "you"
        ? (c.headline || "")
        : `${title(transiting)} ${{ conjunction: "conjunct", opposition: "opposite" }[aspect] ?? aspect} their ${title(natal)}`;
      const passHook = pass ? hookVoice(`fallback-hook/transit-pass/${pass}`, v) : null;
      if (passHook) { contributions.push({ text: passHook, keys: [`fallback-hook/transit-pass/${pass}`], start: aBody.length }); aBody = `${aBody}\n\n${passHook}`; }
      return { ...passageSources(aBody, contributions, (key: string) => passageSource(card(key) ?? hooks.get(key), v, copyVersion === "alternate" && key === c.contentKey ? (v === "you" ? "body_you_alternate" : "body_they_alternate") : undefined), v === "you" && c.headline ? [passageSource(c, v, copyVersion === "alternate" ? "alternate_headline" : "headline")] : []), headline: authoredHeadline, body: aBody, parts: aBody.split("\n\n"), templateKey: "authored/transit-aspect", contentKey: c.contentKey, provenanceTier: transitReaderTier(c) ?? undefined };
    }
  }
    // fallback template
    const T = tpl("fallback-template/transit.aspect");
    // the natal planet's life areas, so type lines can say WHAT gets easier/harder
    const natalArea = vocab.get(`fallback-vocab/planet-topic/${natal}`)?.body ?? vocab.get(`fallback-vocab/angle-area/${natal}`)?.body;
    // angle targets get their own type line when one exists (richer phrasing per owner)
    const typeLineRaw = (ANGLES.has(natal) ? hookVoice(`fallback-hook/transit-aspect-type/${aspect}/angle`, v) : null)
      ?? hookVoice(`fallback-hook/transit-aspect-type/${aspect}`, v);
    // soft contacts (trine, sextile, light conjunction) use the flowing effect;
    // hard contacts (square, opposition, heavy conjunction) use the pressure effect.
    const effectFamily = g === "soft" || (g === "conjunction" && !isHeavy) ? "soft" : "hard";
    // variant rotation for repeat viewers: engine passes variant 2 or 3, base otherwise
    const effectRaw = hookVoice(`fallback-hook/transit-effect-${effectFamily}/${transiting}/${natal}`, v)
      ?? (variant ? hookVoice(`fallback-hook/transit-effect-${effectFamily}/${transiting}/variant-${variant}`, v) : null)
      ?? hookVoice(`fallback-hook/transit-effect-${effectFamily}/${transiting}`, v);
    const natalCoreVal = hookVoice(`fallback-hook/natal-core/${natal}`, v) ?? vocab.get(`fallback-vocab/planet-core/${natal}`)?.body;
    const transitEffectArea = ANGLES.has(natal) ? natalCoreVal : natalArea;
    const transitEffect = effectRaw && transitEffectArea ? fill(effectRaw, { natalArea: transitEffectArea, Name: v === "they" ? voice : "" }) : null;
    const ctx: Ctx = {
      timeOpen: win ?? WINDOW_ASPECT[transiting] ?? "Currently",
      signTitle: sign ? title(sign) : null, transitTitle: title(transiting), transitRef: transitRef(transiting, sign), natalTitle: title(natal), aspectName: aspect,
      aspectAdj: vocab.get(`fallback-vocab/aspect-adj/${aspect}`)?.body,
      transitTopic: vocab.get(`fallback-vocab/planet-topic/${transiting}`)?.body,
    aspectVerb: (() => { const f = vocab.get(`fallback-vocab/aspect-verb/${aspect}`)?.body; const tt = vocab.get(`fallback-vocab/planet-topic/${transiting}`)?.body; return f && tt && natalCoreVal ? fill(f, { transitTopic: tt, natalCore: natalCoreVal }) : null; })(),
      // voice-aware natal target ("your mind", "how you meet the world"); friend view uses body_they
      natalCore: natalCoreVal,
      otherPoss,
      timeInline: inlineWindow(win ?? WINDOW_ASPECT[transiting] ?? "currently"),
      transitEffectLine: transitEffect ? `${transitEffect.charAt(0).toUpperCase()}${transitEffect.slice(1).replace(/\.$/, "")}.` : null,
      transitTypeLine: typeLineRaw ? fill(typeLineRaw, { natalArea, transitEffect }) : typeLineRaw,
    };
        for (const slot of T.requiredSlots ?? []) if (ctx[slot] == null) throw new SourceGapError(`SOURCE_GAP: transit-aspect ${transiting}/${natal}/${g} (no card, fallback slot ${slot} missing)`);
      // Composer register (owner directive 2026-07-28): real aspect verb + wants-pair + pair scenes.
    // Replaces the "In plain terms" scaffold whenever the composer rows exist; legacy template otherwise.
    const AVERB = { conjunction: "sitting right on", square: "squaring", opposition: "opposing", trine: "trining", sextile: "sextiling" };
    const cWants = (sign ? hookVoice(`fallback-hook/transit-house-event-wants/${transiting}/${sign}`, v) : null)
      ?? hookVoice(`fallback-hook/transit-house-event-wants/${transiting}`, v);
    const cHolds = hookVoice(`fallback-hook/transit-house-event-natal/${natal}`, v);
    const cScenes = hookVoice(`fallback-hook/transit-house-event-scenes/${transiting}/${natal}/${effectFamily}`, v)
      ?? hookVoice(`fallback-hook/transit-effect-${effectFamily}/${transiting}/${natal}`, v);
    const cScenesFinal = cScenes
      ? fillKeep(cScenes, { natalArea: transitEffectArea, Name: v === "they" ? voice : "" })
      : ctx.transitTypeLine ?? null;
    // Report the sources used by this branch, not the unused generic template.
    const firstHookKey = (keys: string[]) => keys.find(key => hookVoice(key, v) != null);
    const effectKey = firstHookKey([
      `fallback-hook/transit-effect-${effectFamily}/${transiting}/${natal}`,
      ...(variant ? [`fallback-hook/transit-effect-${effectFamily}/${transiting}/variant-${variant}`] : []),
      `fallback-hook/transit-effect-${effectFamily}/${transiting}`
    ]);
    const natalAreaKey = vocab.get(`fallback-vocab/planet-topic/${natal}`)?.body != null
      ? `fallback-vocab/planet-topic/${natal}` : `fallback-vocab/angle-area/${natal}`;
    const areaKey = ANGLES.has(natal)
      ? firstHookKey([`fallback-hook/natal-core/${natal}`]) ?? `fallback-vocab/planet-core/${natal}`
      : natalAreaKey;
    const effectSources = [effectKey, ...(effectRaw?.includes("{{natalArea}}") ? [areaKey] : [])];
    let sourceKeys: (string | undefined)[] = [];
    let body;
    if (AVERB[aspect] && cWants && cHolds && cScenesFinal) {
      const opener = v === "you"
        ? `${ctx.timeOpen}, ${ctx.transitRef} is ${AVERB[aspect]} your natal ${ctx.natalTitle}.`
        : `${ctx.timeOpen}, ${ctx.transitRef} is ${AVERB[aspect]} ${otherPoss} natal ${ctx.natalTitle}.`;
      body = `${opener} ${cWants}; ${cHolds}. ${cScenesFinal}`;
      sourceKeys = [
        firstHookKey([...(sign ? [`fallback-hook/transit-house-event-wants/${transiting}/${sign}`] : []), `fallback-hook/transit-house-event-wants/${transiting}`]),
        firstHookKey([`fallback-hook/transit-house-event-natal/${natal}`]),
        ...(cScenes ? [firstHookKey([`fallback-hook/transit-house-event-scenes/${transiting}/${natal}/${effectFamily}`, `fallback-hook/transit-effect-${effectFamily}/${transiting}/${natal}`]), ...(cScenes.includes("{{natalArea}}") ? [areaKey] : [])]
          : [firstHookKey([...(ANGLES.has(natal) ? [`fallback-hook/transit-aspect-type/${aspect}/angle`] : []), `fallback-hook/transit-aspect-type/${aspect}`]), ...(typeLineRaw?.includes("{{transitEffect}}") ? effectSources : []), ...(typeLineRaw?.includes("{{natalArea}}") ? [natalAreaKey] : [])])
      ];
    } else if (AVERB[aspect] && ctx.transitEffectLine) {
      const target = v === "you" ? `your natal ${ctx.natalTitle}` : `${otherPoss} natal ${ctx.natalTitle}`;
      const timing = ctx.timeInline ? ` ${ctx.timeInline}` : "";
      const mechanics = `${String(ctx.transitRef).replace(/^./, (char) => char.toUpperCase())} is ${AVERB[aspect]} ${target}${timing}.`;
      body = `${ctx.transitEffectLine} ${mechanics}`;
      sourceKeys = effectSources;
    } else {
      body = fill(v === "you" ? (T.body_you ?? T.body) : (T.body_they ?? T.body), ctx);
      const templateBody = v === "you" ? (T.body_you ?? T.body) : (T.body_they ?? T.body);
      const natalCoreKey = firstHookKey([`fallback-hook/natal-core/${natal}`]) ?? `fallback-vocab/planet-core/${natal}`;
      const typeSources = [firstHookKey([...(ANGLES.has(natal) ? [`fallback-hook/transit-aspect-type/${aspect}/angle`] : []), `fallback-hook/transit-aspect-type/${aspect}`]),
        ...(typeLineRaw?.includes("{{transitEffect}}") ? effectSources : []), ...(typeLineRaw?.includes("{{natalArea}}") ? [natalAreaKey] : [])];
      const slotSources = {
        aspectAdj: [`fallback-vocab/aspect-adj/${aspect}`],
        transitTopic: [`fallback-vocab/planet-topic/${transiting}`],
        natalCore: [natalCoreKey],
        aspectVerb: [`fallback-vocab/aspect-verb/${aspect}`, `fallback-vocab/planet-topic/${transiting}`, natalCoreKey],
        transitTypeLine: typeSources,
        transitEffectLine: effectSources
      };
      sourceKeys = [T.contentKey, ...Object.entries(slotSources).filter(([slot]) => templateBody?.includes(`{{${slot}}}`)).flatMap(([, keys]) => keys)];
    }
    body = body.charAt(0).toUpperCase() + body.slice(1);
    const sourceFor = (key: string) => {
      const row = hooks.get(key) ?? vocab.get(key) ?? (key === T.contentKey ? T : null);
      return passageSource(row, v, vocab.has(key) ? "body" : key === T.contentKey ? (v === "you" && T.body_you != null ? "body_you" : v === "they" && T.body_they != null ? "body_they" : "body") : undefined);
    };
    const contributions = [{ text: body, keys: sourceKeys.filter((key) => Boolean(key)), start: 0 }];
    // Retrograde motion alone does not prove a repeated contact.
    const passHook = pass ? hookVoice(`fallback-hook/transit-pass/${pass}`, v) : null;
    if (passHook) { contributions.push({ text: passHook, keys: [`fallback-hook/transit-pass/${pass}`], start: body.length }); body = `${body}\n\n${passHook}`; }
    return { headline: fill(((v === "you" ? T.headline : ((T as { headline_they?: string }).headline_they ?? T.headline))) ?? "", ctx), body, parts: [body], templateKey: T.contentKey, ...passageSources(body, contributions, sourceFor, [passageSource(T, v, v === "they" && T.headline_they != null ? "headline_they" : "headline")]) };
  }

  // Retrograde season card: what this planet's retrograde means and what to do with it.
  // Sun and Moon never go retrograde; the nodes nearly always are, so neither gets a card.
  function renderTransitRetro({ planet, sign, window: win, format }: TransitRetroFacts): TransitRenderResult {
    if (format === "article") {
      const ca = card(`authored/transit-retro-article/${planet}`);
      if (ca) return result(ca, "authored/transit-retro-article");
      const T = tpl("fallback-template/transit.retrograde-article");
      const row = hooks.get(`fallback-hook/transit-retro-article/${planet}`) as ({ headline?: string; body_you?: string } | undefined);
      const articleBody = row?.body_you ? fill(row.body_you, { timeOpen: win ?? WINDOW_RETRO[planet], transitRef: transitRef(planet, sign) }) : null;
      if (articleBody == null) throw new SourceGapError(`SOURCE_GAP: retrograde article ${planet}`);
      return { headline: row?.headline ?? "", body: articleBody, parts: [articleBody], templateKey: T.contentKey };
    }
    const c = card(`authored/transit-retro/${planet}`);
    if (c) return result(c, "authored/transit-retro");
    const T = tpl("fallback-template/transit.retrograde");
    const ctx: Ctx = {
      timeOpen: win ?? WINDOW_RETRO[planet],
      signTitle: sign ? title(sign) : null, transitTitle: title(planet), transitRef: transitRef(planet, sign),
      retroMeaning: hooks.get(`fallback-hook/transit-retro/${planet}`)?.body_you,
    };
    for (const slot of T.requiredSlots ?? []) if (ctx[slot] == null) throw new SourceGapError(`SOURCE_GAP: retrograde ${planet} (slot ${slot} missing; Sun/Moon/nodes have no retrograde copy by design)`);
    const body = fill(T.body, ctx);
    return { headline: fill(T.headline ?? "", ctx), body, parts: [body], templateKey: T.contentKey };
  }

  // One-line stack label for the daily "behind this forecast" list.
  // Formula: {Planet} {verb} {natal life area}. conjunction = transforming,
  // hard = challenging, soft = boosting. Engine supplies the real duration via `window`.
  function renderTransitLabel({ transiting, natal, aspect, window: win }: TransitLabelFacts): TransitLabelResult {
    const g = GROUP[aspect] ?? aspect;
    const verb = g === "conjunction" ? "transforming" : g === "hard" ? "challenging" : "boosting";
    const noun = vocab.get(`fallback-vocab/transit-label-noun/${natal}`)?.body;
    if (!noun) throw new SourceGapError(`SOURCE_GAP: no label noun for ${natal}`);
    return {
      label: `${title(transiting)} ${verb} ${noun}`,
      noun,
      window: win ?? WINDOW_ASPECT[transiting] ?? "Currently"
    };
  }

  function renderTransitReturn({ planet, voice, window }: { planet: string; voice?: string; window?: string }): TransitRenderResult {
    let c: AuthoredCard | null | undefined;
    let audience = "you", field = "body";
    // Exact personal Mercury copy; planet-only callers retain the existing return contract.
    if (planet === "mercury" && (voice !== undefined || window !== undefined)) {
      c = card(MERCURY_RETURN_CONTACT_KEY);
      if (c) {
        audience = voice === undefined || voice === "you" ? "you" : "they";
        field = `body_${audience}`;
        c = { ...c, body: mercuryReturnCopy(c, field, window, SourceGapError) };
      } else if (transitLib.authoredCards.some(row => row.contentKey === MERCURY_RETURN_CONTACT_KEY)) {
        throw new SourceGapError(`SOURCE_GAP: ineligible ${MERCURY_RETURN_CONTACT_KEY}`);
      }
    }
    c ||= card(`authored/transit-return/${planet}`);
    if (!c) throw new SourceGapError(`SOURCE_GAP: no return card for ${planet}`);
    return { ...result(c, "authored/transit-return"), ...passageSources(c.body, [{ text: c.body, keys: [c.contentKey] }], () => passageSource(c, audience, field)) };
  }

  function renderCompat({ planet, signA, signB, otherName }: CompatFacts): TransitRenderResult {
    // signA = the reader's sign, signB = the friend's sign
    const sub = (s: string) => s.replace(/\{\{other_name\}\}/g, otherName);
    const deep = card(`authored/compat-deep/${planet}/${signA}/${signB}`);
    if (deep) return { ...result(deep, "authored/compat-deep"), body: sub(deep.body), parts: [sub(deep.body)] };
    const pair = card(`authored/compat-pair/${planet}/${signA}/${signB}`);
    if (pair) return { ...result(pair, "authored/compat-pair"), body: sub(pair.body), parts: [sub(pair.body)] };
    // fallback composition (Writing Rules structure): domain sentence + reader block (you-voice)
    // + friend block (they-voice) + element pattern. Fully reversible by construction.
    // NEVER pluralize by string substitution; same-sign pairs use the same-sign template.
    const domain = hooks.get(`fallback-hook/compat-domain/${planet}`)?.body_you;
    const readerBlock = hookVoice(`fallback-hook/placement-sentence/${planet}/${signA}`, "you");
    const friendBlock = hookVoice(`fallback-hook/placement-sentence/${planet}/${signB}`, "they");
    const elementPattern = hooks.get(`fallback-hook/element-pattern/${ELEMENT[signA]}/${ELEMENT[signB]}`)?.body_you;
    const T = tpl(signA === signB ? "fallback-template/compat.same-sign" : "fallback-template/compat.cross-sign");
    const ctx: Ctx = {
      compatDomain: domain, planetTitle: title(planet),
      signATitle: title(signA), signBTitle: title(signB), otherName,
      readerBlock, friendBlock, elementPattern,
    };
    for (const slot of T.requiredSlots ?? []) if (ctx[slot] == null) throw new SourceGapError(`SOURCE_GAP: compat ${planet}/${signA}/${signB} (fallback slot ${slot} missing)`);
    const body = sub(fill(T.body, ctx));
    return { headline: sub(fill(T.headline ?? "", ctx)), body, parts: [body], templateKey: T.contentKey };
  }

  function renderSynastryAspect({
    planetA,
    planetB,
    aspect,
    otherName,
    otherPronouns,
    romanticAllowed,
    relationshipType
  }: SynastryAspectFacts): SynastryRenderResult {
    const T = tpl("fallback-template/synastry.aspect-v3");
    // Exact aspect rows win. For contacts without their own approved row, the
    // existing hard/soft family is retained as an explicitly labeled fallback.
    const aspectFamily = aspect === "square" || aspect === "opposition"
      ? "hard"
      : aspect === "trine" || aspect === "sextile"
        ? "soft"
        : null;
    const exactFwd = hooks.get(`fallback-hook/synastry-pair/${planetA}/${planetB}/${aspect}`);
    const exactRev = exactFwd ? null : hooks.get(`fallback-hook/synastry-pair/${planetB}/${planetA}/${aspect}`);
    const groupedFwd = exactFwd || exactRev || !aspectFamily
      ? null
      : hooks.get(`fallback-hook/synastry-pair/${planetA}/${planetB}/${aspectFamily}`);
    const groupedRev = exactFwd || exactRev || groupedFwd || !aspectFamily
      ? null
      : hooks.get(`fallback-hook/synastry-pair/${planetB}/${planetA}/${aspectFamily}`);
    const fwd = exactFwd ?? groupedFwd;
    const rev = exactRev ?? groupedRev;
    const pairRow = fwd ?? rev;
    const selectionTier = pairRow ? synastryReaderTier(pairRow) : null;
  const otherSubject = otherPronouns?.subject?.trim() || "they";
  const otherObject = otherPronouns?.object?.trim() || "them";
  const otherPossessive = otherPronouns?.possessive?.trim() || "their";
  // holder1 = person holding the row key's first planet; reader is always planetA
  const holders = fwd
    ? { holder1: "you", holder2: otherName, holder1Poss: "your", holder2Poss: `${otherName}'s`, holder1PossCap: "Your", holder2PossCap: `${otherName}'s`, holder2Subject: otherSubject, holder2Object: otherObject, holder2PronounPoss: otherPossessive }
    : { holder1: otherName, holder2: "you", holder1Poss: `${otherName}'s`, holder2Poss: "your", holder1PossCap: `${otherName}'s`, holder2PossCap: "Your", holder1Subject: otherSubject, holder1Object: otherObject, holder1PronounPoss: otherPossessive };
    const pairVoice = fwd ? pairRow?.body_you : pairRow?.body_they;
    const typeRow = hooks.get(`fallback-hook/synastry-aspect-type/${aspect}`);
    const pairSentences = pairVoice ? renderSynastryPairVoice(pairVoice, holders) : null;
    if (pairSentences) {
      const headlinePair = (T.headline ?? "").replace(/\{\{([\w.]+)\}\}/g, (_, k) => ({
        possessive: "Your",
        planetATitle: title(planetA),
        planetBTitle: title(planetB),
        aspectAdj: ({ conjunction: "conjunct", opposition: "opposite" } as Record<string, string>)[aspect] ?? aspect,
        otherName
      } as Ctx)[k] ?? "");
      const body = pairSentences;
      if ((romanticAllowed === false || (relationshipType != null && !romanticAllowed)) && requiresRomanticContext(pairVoice ?? "")) {
        throw new SourceGapError(`SOURCE_GAP: synastry relationship context ${relationshipType ?? "unspecified"} does not permit romantic copy`);
      }
      if (!selectionTier) {
        throw new SourceGapError(`SOURCE_GAP: ineligible synastry row ${pairRow?.contentKey ?? "missing"}`);
      }
      return { headline: headlinePair, tag: (typeRow as { tag?: string } | undefined)?.tag ?? null, body, parts: body.split(/\r?\n[ \t]*\r?\n/u), templateKey: T.contentKey, contentKey: pairRow?.contentKey, synastryTier: selectionTier };
    }
    throw new SourceGapError(`SOURCE_GAP: synastry aspect ${planetA}-${aspect}-${planetB}`);
  }


  // ---- Sky page: season articles + per-sign horoscopes ----
  
  // speed order for sky aspects: the slower body acts, the faster body's territory receives
  const SPEED: string[] = ["moon", "mercury", "venus", "sun", "mars", "jupiter", "saturn", "chiron", "uranus", "neptune", "pluto", "north-node", "south-node"];
  function pairEffectOf(ev: SkyEvent, areaOverride?: string | null): string | null {
    if (!ev.a || !ev.b || !ev.aspect) return null;
    const slower = SPEED.indexOf(ev.a) >= SPEED.indexOf(ev.b) ? ev.a : ev.b;
    const faster = slower === ev.a ? ev.b : ev.a;
    const g = GROUP[ev.aspect] ?? ev.aspect;
    const heavy = ["saturn", "uranus", "neptune", "pluto", "chiron"].includes(slower) || ["saturn", "uranus", "neptune", "pluto", "chiron"].includes(faster);
    const family = g === "soft" || (g === "conjunction" && !heavy) ? "soft" : "hard";
    const raw = hooks.get(`fallback-hook/transit-effect-${family}/${slower}`)?.body_you;
    const area = areaOverride ?? vocab.get(`fallback-vocab/planet-topic/${faster}`)?.body;
    if (!raw || !area) return null;
    const eff = fill(raw, { natalArea: area });
    return eff.charAt(0).toLowerCase() + eff.slice(1) + ".";
  }

  function reviewedSkyAspectRow({ a, b, aspect, aSign, bSign }: { a: string; b: string; aspect: string; aSign?: string | null; bSign?: string | null }) {
    const group = GROUP[aspect] ?? aspect;
    const candidates: string[] = [];

    if (aSign && bSign) {
      candidates.push(
        `fallback-hook/sky-aspect-sign/${a}/${aSign}/${aspect}/${b}/${bSign}`,
        `fallback-hook/sky-aspect-sign/${b}/${bSign}/${aspect}/${a}/${aSign}`
      );
    }

    candidates.push(
      `fallback-hook/sky-aspect-exact/${a}/${aspect}/${b}`,
      `fallback-hook/sky-aspect-exact/${b}/${aspect}/${a}`,
      `fallback-hook/sky-aspect-pair/${a}/${b}/${group}`,
      `fallback-hook/sky-aspect-pair/${b}/${a}/${group}`
    );

    for (const key of candidates) {
      const row = hooks.get(key);
      if (row?.body_you) return row;
    }

    return null;
  }
  
  function eventCtx(ev: SkyEvent): Ctx {
    return {
      dateLine: ev.dateLine,
      aRef: ev.a ? transitRef(ev.a, ev.aSign) : null,
      bRef: ev.b ? transitRef(ev.b, ev.bSign) : null,
      aTopic: ev.a ? vocab.get(`fallback-vocab/planet-topic/${ev.a}`)?.body : null,
      bTopic: ev.b ? vocab.get(`fallback-vocab/planet-topic/${ev.b}`)?.body : null,
      aspectAdj: ev.aspect ? vocab.get(`fallback-vocab/aspect-adj/${ev.aspect}`)?.body : null,
      signTitle: ev.sign ? title(ev.sign) : null,
      signNeed: ev.sign ? vocab.get(`fallback-vocab/sign-need/${ev.sign}`)?.body : null,
    signTrap: ev.sign ? hooks.get(`fallback-hook/sky-sign-trap/${ev.sign}`)?.body_you : null,
      houseAOrdinal: ev.houseA ? ordinal(ev.houseA) : null,
      houseBOrdinal: ev.houseB ? ordinal(ev.houseB) : null,
      houseATopic: ev.houseA ? vocab.get(`fallback-vocab/house-topic/${ev.houseA}`)?.body : null,
      houseJurisdiction: ev.houseA ? vocab.get(`fallback-vocab/house-jurisdiction/${ev.houseA}`)?.body : null,
      houseBTopic: ev.houseB ? vocab.get(`fallback-vocab/house-topic/${ev.houseB}`)?.body : null,
      pe: null,
    ...( () => { const pe = pairEffectOf(ev, ev.houseA ? vocab.get(`fallback-vocab/house-topic/${ev.houseA}`)?.body : null);
      return { pairEffect: pe, pairEffectCap: pe ? pe.charAt(0).toUpperCase() + pe.slice(1) : null }; } )(),
    };
  }

  function renderSkySeason({ sign, events = [] }: SkySeasonFacts): TransitRenderResult {
    const opener = hooks.get(`fallback-hook/sky-season-opener/${sign}`)?.body_you;
    const shadow = hooks.get(`fallback-hook/sky-season-shadow/${sign}`)?.body_you;
    const close = hooks.get(`fallback-hook/sky-season-close/${sign}`)?.body_you;
    if (!opener || !shadow || !close) throw new SourceGapError(`SOURCE_GAP: season sections for ${sign}`);
    const lore = hooks.get(`fallback-hook/sky-season-lore/${sign}`)?.body_you;
    const ritual = hooks.get(`fallback-hook/sky-season-ritual/${sign}`)?.body_you;
    const paras = [opener, lore, ritual].filter(Boolean);
    for (const ev of events) {
      const type = ev.type === "aspect" ? `aspect-${GROUP[ev.aspect ?? ""] ?? ev.aspect}` : ev.type;
      const frame = hooks.get(`fallback-hook/sky-event/${type}`)?.body_you;
      if (!frame) throw new SourceGapError(`SOURCE_GAP: sky-event frame ${type}`);
      const body = fill(frame, eventCtx(ev));
      if (/\{\{/.test(body)) throw new SourceGapError(`SOURCE_GAP: sky-event ${type} missing facts (${body})`);
      paras.push(body);
    }
    paras.push(shadow, close);
    return { headline: `${title(sign)} Season`, body: paras.join("\n\n"), parts: paras, templateKey: "fallback-template/sky.season-article" };
  }

  
  // Standalone lunation article: opener -> (eclipse frame) -> axis -> sign lore -> trap under the
  // moon -> per-sign section (owner-authored card first, incl. intention/ritual on regular
  // lunations; eclipses skip rituals by canon) -> (nodal axis on eclipses) -> engine events -> close.
  // kind: "new-moon" | "full-moon" | "eclipse-solar" | "eclipse-lunar". variant picks an authored
  // alternate (e.g. "year-end" -> authored/sky-newmoon/capricorn-year-end).
  function renderSkyLunation({ kind, sign, dateLine, mechanics, events = [], northSign, southSign, variant }: { kind: string; sign: string; dateLine: string; mechanics?: string | null; events?: SkyEvent[]; northSign?: string; southSign?: string; variant?: string }): TransitRenderResult {
    const OPP: Record<string, string> = { aries: "libra", taurus: "scorpio", gemini: "sagittarius", cancer: "capricorn", leo: "aquarius", virgo: "pisces", libra: "aries", scorpio: "taurus", sagittarius: "gemini", capricorn: "cancer", aquarius: "leo", pisces: "virgo" };
    const isEclipse = kind === "eclipse-solar" || kind === "eclipse-lunar";
    const which = kind === "new-moon" || kind === "eclipse-solar" ? "new" : "full";
    const opener = hooks.get(`fallback-hook/sky-lunation-opener/${which}`)?.body_you;
    const close = isEclipse
      ? hooks.get("fallback-hook/sky-eclipse-close")?.body_you
      : hooks.get(`fallback-hook/sky-lunation-close/${which}`)?.body_you;
    const lore = hooks.get(`fallback-hook/sky-season-lore/${sign}`)?.body_you;
    const trap = hooks.get(`fallback-hook/sky-sign-trap/${sign}`)?.body_you;
    const opp = OPP[sign];
    const axisRow = (hooks.get(`fallback-hook/sky-axis/${sign}-${opp}`) ?? hooks.get(`fallback-hook/sky-axis/${opp}-${sign}`)) as ({ body_you?: string; axis_name?: string } | undefined);
    if (!opener || !close || !lore || !trap) throw new SourceGapError(`SOURCE_GAP: lunation sections for ${sign}`);
    const macroKind = which === "new" ? "new-moon" : "full-moon";
    const macro = card(`authored/sky-lunation-macro/${macroKind}/${sign}`);
    const paras: string[] = [];
    if (macro?.body) paras.push(macro.body);
    paras.push(fill(opener, { dateLine, signTitle: title(sign) }) + (mechanics ? ` ${mechanics}` : ""));
    if (isEclipse) {
      const ecOpen = hooks.get(`fallback-hook/sky-eclipse-opener/${which === "new" ? "solar" : "lunar"}`)?.body_you;
      if (ecOpen) paras.push(ecOpen);
    }
    if (which === "full" && axisRow) paras.push(`A Full Moon happens when the Moon sits directly opposite the Sun. Right now that means the Moon in ${title(sign)} facing the Sun in ${title(opp)}. This is ${axisRow.axis_name}: ${axisRow.body_you} An opposition asks you to balance its two ends, and when the balance cannot be found, it marks an ending.`);
    paras.push(lore);
    paras.push(`The ${title(sign)} trap runs strong under this Moon: ${trap}`);
    // per-sign section: owner-authored card first (variant key, then eclipse key, then base)
    type LunationCard = AuthoredCard & { axis?: string; intention?: string; ritual?: string; completion?: string };
    const moonKind = which === "full" ? "fullmoon" : "newmoon";
    const authored = ((variant ? card(`authored/sky-${moonKind}/${sign}-${variant}`) : null)
      ?? (isEclipse ? card(`authored/sky-eclipse/${which === "new" ? "solar" : "lunar"}-${sign}`) : null)
      ?? card(`authored/sky-${moonKind}/${sign}`)) as LunationCard | null;
    const signMoon = hooks.get(`fallback-hook/sky-${moonKind}-sign/${sign}`) as (
      { body_you?: string; supersedes_authored_body?: boolean } | undefined
    );
    // All lunations: the authored axis/intention/ritual/completion block moves BELOW the aspect
    // events and replaces the generic close (owner edit, chat 2026-07-21). Eclipses never get
    // ritual sections and keep the observe-and-integrate canon close as the ending.
    const tail: string[] = [];
    const signBody = signMoon?.supersedes_authored_body
      ? signMoon.body_you
      : (authored?.body ?? signMoon?.body_you);
    if (signBody) paras.push(signBody);
    if (authored) {
      if (!isEclipse) {
        if (authored.axis) tail.push(authored.axis);
        if (authored.intention) tail.push(`Set your intention: ${authored.intention}`);
        if (authored.ritual) tail.push(`Ritual: ${authored.ritual}`);
        if (authored.completion) tail.push(`To close the cycle, ask: ${authored.completion}`);
      }
    }
    if (isEclipse && northSign && southSign) {
      const nodeRow = hooks.get("fallback-hook/sky-eclipse-node")?.body_you;
      if (nodeRow) paras.push(fill(nodeRow, { northTitle: title(northSign), southTitle: title(southSign) }));
    }
    for (const ev of events) {
      // aspects inside a lunation article are aspects TO the Moon itself
      const isAspect = ev.type === "aspect" || ev.type === "moon-aspect" || ev.type === "sun-aspect";
      const type = isAspect ? `${ev.a === "sun" || ev.type === "sun-aspect" ? "sun-aspect" : "moon-aspect"}-${GROUP[ev.aspect ?? ""] ?? ev.aspect}` : ev.type;
      const frame = hooks.get(`fallback-hook/sky-event/${type}`)?.body_you;
      if (!frame) throw new SourceGapError(`SOURCE_GAP: sky-event frame ${type}`);
      paras.push(fill(frame, eventCtx(isAspect ? { ...ev, a: ev.a ?? "moon" } : ev)));
    }
    paras.push(...tail);
    // generic closes are retired on regular lunations (owner edit); the authored block is the
    // ending. Eclipses keep the observe-and-integrate canon close.
    if (isEclipse) paras.push(close);
    const label = isEclipse ? (which === "new" ? "Solar Eclipse" : "Lunar Eclipse") : (which === "new" ? "New Moon" : "Full Moon");
    return { headline: `${label} in ${title(sign)}`, body: paras.join("\n\n"), parts: paras, templateKey: "fallback-template/sky.lunation-article" };
  }
  
  function renderSkyHoroscope({ risingSign, events = [] }: SkyHoroscopeFacts): TransitRenderResult {
    const MAP: Record<string, string> = { "full-moon": "lunation-full", "new-moon": "lunation-new", "eclipse-lunar": "eclipse", "eclipse-solar": "eclipse" };
    const paras: string[] = [];
    for (const ev of events) {
      const type = ev.type === "aspect" ? `aspect-${GROUP[ev.aspect ?? ""] ?? ev.aspect}` : (MAP[ev.type] ?? ev.type);
      const frame = hooks.get(`fallback-hook/sky-horoscope/${type}`)?.body_you;
      if (!frame) throw new SourceGapError(`SOURCE_GAP: sky-horoscope frame ${type}`);
      const body = fill(frame, eventCtx(ev));
      if (/\{\{/.test(body)) throw new SourceGapError(`SOURCE_GAP: sky-horoscope ${type} missing facts (${body})`);
      paras.push(body);
    }
    return { headline: `${title(risingSign)} & ${title(risingSign)} Rising`, body: paras.join(" "), parts: paras, templateKey: "fallback-template/sky.season-horoscope" };
  }

  type SkyPlacementAspectTiming = { exact: boolean; label: string };
  const SKY_PLACEMENT_ASPECT_FRAME: Record<string, (aRef: string, bRef: string, timing: SkyPlacementAspectTiming) => string> = {
    conjunction: (aRef, bRef, timing) => `${aRef} meets ${bRef}${timing.exact ? `, exact on ${timing.label}` : ` ${timing.label}`}.`,
    square: (aRef, bRef, timing) => `${aRef} and ${bRef} push against each other${timing.exact ? `, sharpest on ${timing.label}` : ` ${timing.label}`}.`,
    opposition: (aRef, bRef, timing) => `${aRef} and ${bRef} pull from opposite ends${timing.exact ? `, strongest on ${timing.label}` : ` ${timing.label}`}.`,
    trine: (aRef, bRef, timing) => `${aRef} and ${bRef} work together with less friction${timing.exact ? `, closest on ${timing.label}` : ` ${timing.label}`}.`,
    sextile: (aRef, bRef, timing) => `${aRef} and ${bRef} open a workable route between them${timing.exact ? `, closest on ${timing.label}` : ` ${timing.label}`}.`
  };

  function capitalizeSentence(value: string | null | undefined): string {
    return value ? value.charAt(0).toUpperCase() + value.slice(1) : "";
  }

  function skyPlacementAspectParagraph(placementPlanet: string, ev: SkyEvent): string | null {
    if (!ev.a || !ev.b || !ev.aspect) throw new SourceGapError("SOURCE_GAP: sky placement aspect facts");
    if (![ev.a, ev.b].includes(placementPlanet)) return null;
    const otherPlanet = ev.a === placementPlanet ? ev.b : ev.a;
    const isFullMoon = ev.aspect === "opposition" && new Set([ev.a, ev.b]).size === 2
      && [ev.a, ev.b].includes("sun") && [ev.a, ev.b].includes("moon");
    const moonSign = ev.a === "moon" ? ev.aSign : ev.b === "moon" ? ev.bSign : null;
    const sunSign = ev.a === "sun" ? ev.aSign : ev.b === "sun" ? ev.bSign : null;
    const fullMoonSpecific = isFullMoon && moonSign
      ? hooks.get(`fallback-hook/sky-placement-aspect/sun/moon/opposition/${moonSign}`)?.body_you
      : null;
    if (fullMoonSpecific) {
      if (!sunSign || !ev.exactDate) throw new SourceGapError("SOURCE_GAP: sky placement Full Moon facts");
      const fullMoonBody = fillKeep(fullMoonSpecific, {
        moonSignTitle: title(moonSign),
        sunSignTitle: title(sunSign),
        exactDate: ev.exactDate
      });
      if (/\{\{/.test(fullMoonBody)) throw new SourceGapError("SOURCE_GAP: sky placement Full Moon slots");
      return fullMoonBody;
    }
    const specific = hooks.get(`fallback-hook/sky-placement-aspect/${placementPlanet}/${otherPlanet}/${ev.aspect}`)?.body_you
      ?? hooks.get(`fallback-hook/sky-placement-aspect/${otherPlanet}/${placementPlanet}/${ev.aspect}`)?.body_you;
    const reviewed = reviewedSkyAspectRow({
      a: ev.a,
      b: ev.b,
      aspect: ev.aspect,
      aSign: ev.aSign,
      bSign: ev.bSign
    })?.body_you;
    const effect = reviewed ?? specific ?? null;
    if (!effect) return null;
    const aRef = capitalizeSentence(transitRef(ev.a, ev.aSign));
    const bRef = transitRef(ev.b, ev.bSign);
    const frame = SKY_PLACEMENT_ASPECT_FRAME[ev.aspect];
    const timing = ev.exactDate
      ? { exact: true, label: ev.exactDate }
      : ev.dateLine
        ? { exact: false, label: ev.dateLine.charAt(0).toLowerCase() + ev.dateLine.slice(1) }
        : null;
    if (!frame || !timing) throw new SourceGapError(`SOURCE_GAP: sky placement aspect frame ${ev.aspect}`);
    const fact = frame(aRef, bRef, timing);
    return `${fact} ${capitalizeSentence(effect)}`.trim();
  }

  const SKY_PLACEMENT_MAJOR_ASPECTS = new Set(["conjunction", "square", "opposition", "trine", "sextile"]);
  const SKY_PLACEMENT_CONTINUOUS_PLANETS = new Set([
    "sun",
    "mercury",
    "venus",
    "mars",
    "jupiter",
    "saturn",
    "uranus",
    "neptune",
    "pluto",
    "chiron",
    "north-node",
    "south-node"
  ]);

  // A four-slot candidate renders only after the build-time stamping script has
  // recorded deterministic validation and exact owner approval for every body slot.
  // Editorial rules stay in the policy compiler and linter; the resolver only reads
  // the resulting eligibility stamp.
  function skyPlacementRenderEligible(planet: string, sign: string): boolean {
    const slots = ["tagline", "hook", "lived", "turn"].map(
      (slot) => hooks.get(`fallback-hook/sky-placement-${slot}/${planet}/${sign}`)
    );
    if (slots.some((row) => !row || typeof row.body_you !== "string" || !row.body_you.trim())) return false;
    return slots.every((row) => (
      (row as Record<string, unknown>).render_eligible === true
      && (row as Record<string, unknown>).owner_prose_approved === true
      && (row as Record<string, unknown>).deterministic_validation === "pass"
      && typeof (row as Record<string, unknown>).source_hash === "string"
      && String((row as Record<string, unknown>).source_hash).length > 0
    ));
  }
  const SKY_PLACEMENT_ERA_PLANETS = new Set([
    "saturn",
    "uranus",
    "neptune",
    "pluto",
    "chiron",
    "lilith",
    "north-node",
    "south-node",
    "nodes"
  ]);
  const RETIRED_SUN_IDENTITY_HOOKS = [
    "Somewhere along the way, you switched to autopilot.",
    "You keep rescheduling a decision.",
    "A version of yourself needs updating."
  ];

  const SKY_PLACEMENT_MONTHS: Record<string, string> = {
    jan: "January",
    january: "January",
    feb: "February",
    february: "February",
    mar: "March",
    march: "March",
    apr: "April",
    april: "April",
    may: "May",
    jun: "June",
    june: "June",
    jul: "July",
    july: "July",
    aug: "August",
    august: "August",
    sep: "September",
    sept: "September",
    september: "September",
    oct: "October",
    october: "October",
    nov: "November",
    november: "November",
    dec: "December",
    december: "December"
  };

  function continuousSkyPlacementDate(value: string, label: string) {
    const match = value.trim().match(/^([A-Za-z]+)\s+(\d{1,2})(?:,\s*(\d{4}))?$/u);
    const month = match ? SKY_PLACEMENT_MONTHS[match[1].toLowerCase()] : null;
    if (!match || !month) {
      throw new SourceGapError(`SOURCE_GAP: continuous sky placement ${label} date ${value}`);
    }
    return {
      body: `${month} ${Number(match[2])}`,
      year: match[3] ?? null,
      full: match[3] ? `${month} ${Number(match[2])}, ${match[3]}` : `${month} ${Number(match[2])}`
    };
  }

  function continuousSkyPlacementDateContext(entryDate: string, exitDate: string) {
    const entry = continuousSkyPlacementDate(entryDate, "entry");
    const exit = continuousSkyPlacementDate(exitDate, "exit");
    const factLine = entry.year && exit.year
      ? entry.year === exit.year
        ? `${entry.body} to ${exit.body}, ${exit.year}`
        : `${entry.body}, ${entry.year} to ${exit.body}, ${exit.year}`
      : `${entry.body} to ${exit.body}`;
    return { entry, exit, factLine };
  }

  function renderContinuousSkyPlacement(
    signCopy: HookRow,
    {
      planet,
      sign,
      events,
      entryDate,
      exitDate,
      priorSign,
      priorSignEntryDate,
      priorSignExitDate,
      previousResidencyEntryDate,
      previousResidencyExitDate
    }: SkyPlacementFacts
  ): TransitRenderResult {
    if (!entryDate || !exitDate) {
      throw new SourceGapError(`SOURCE_GAP: continuous sky placement dates ${planet}/${sign}`);
    }
    const requiredFields = ["fact_line", "opening", "tension", "development", "close"] as const;
    if (requiredFields.some((field) => typeof signCopy[field] !== "string" || !signCopy[field]?.trim())) {
      throw new SourceGapError(`SOURCE_GAP: continuous sky placement structure ${planet}/${sign}`);
    }

    const dates = continuousSkyPlacementDateContext(entryDate, exitDate);
    const ctx = {
      entryDate: dates.entry.body,
      exitDate: dates.exit.body,
      signTitle: title(sign),
      priorSign: priorSign ? title(priorSign) : null,
      priorSignEntryDate: priorSignEntryDate ? continuousSkyPlacementDate(priorSignEntryDate, "prior-sign entry").body : null,
      priorSignExitDate: priorSignExitDate ? continuousSkyPlacementDate(priorSignExitDate, "prior-sign exit").body : null,
      previousResidencyEntryDate: previousResidencyEntryDate ? continuousSkyPlacementDate(previousResidencyEntryDate, "previous-residency entry").body : null,
      previousResidencyExitDate: previousResidencyExitDate ? continuousSkyPlacementDate(previousResidencyExitDate, "previous-residency exit").body : null,
      priorSignEntryDateWithYear: priorSignEntryDate ? continuousSkyPlacementDate(priorSignEntryDate, "prior-sign entry").full : null,
      priorSignExitDateWithYear: priorSignExitDate ? continuousSkyPlacementDate(priorSignExitDate, "prior-sign exit").full : null,
      previousResidencyEntryDateWithYear: previousResidencyEntryDate ? continuousSkyPlacementDate(previousResidencyEntryDate, "previous-residency entry").full : null,
      previousResidencyExitDateWithYear: previousResidencyExitDate ? continuousSkyPlacementDate(previousResidencyExitDate, "previous-residency exit").full : null
    };
    const factLine = dates.factLine;
    const educationRow = hooks.get(`fallback-hook/sky-planet-education/${planet}`);
    const educationBody = educationRow?.render_policy === "sky-placement-planet-education-v1"
      ? educationRow.body
      : null;
    const planetEducation = typeof educationBody === "string" && educationBody.trim()
      ? educationBody
      : null;
    const hasPreviousResidencyFacts = Boolean(previousResidencyEntryDate && previousResidencyExitDate);
    const previousResidencyToken = /\{\{previousResidency(?:Entry|Exit)Date(?:WithYear)?\}\}/u;
    const renderCollectivePart = (part: string) => (
      !hasPreviousResidencyFacts && previousResidencyToken.test(part)
        ? null
        : fillKeep(part, ctx)
    );
    const eraSource = signCopy.era_layer;
    let eraLayer: string[] = [];
    if (eraSource) {
      if (!SKY_PLACEMENT_ERA_PLANETS.has(planet)) {
        throw new SourceGapError(`SOURCE_GAP: slow-mover era layer ${planet}/${sign}`);
      }
      const eraFields = ["frame", "handoff", "recurrence", "collective_lesson"] as const;
      const hasCompleteEraCopy = eraFields.every((field) => (
        typeof eraSource[field] === "string" && Boolean(eraSource[field].trim())
      ));
      const hasCompleteEraFacts = Boolean(
        priorSign
        && priorSignEntryDate
        && priorSignExitDate
        && previousResidencyEntryDate
        && previousResidencyExitDate
      );
      if (!hasCompleteEraCopy || !hasCompleteEraFacts) {
        throw new SourceGapError(`SOURCE_GAP: slow-mover era layer ${planet}/${sign}`);
      }
      eraLayer = eraFields.map((field) => fillKeep(eraSource[field], ctx));
    }
    const close = fillKeep(signCopy.close as string, ctx);
    const masterHeadings = [
      signCopy.opening_heading,
      signCopy.tension_heading,
      signCopy.development_heading,
      signCopy.close_heading
    ];
    const rendersArticleMaster = typeof signCopy.primary_hook === "string"
      && Boolean(signCopy.primary_hook.trim())
      && masterHeadings.every((heading) => typeof heading === "string" && Boolean(heading.trim()));
    const primaryHook = rendersArticleMaster ? fillKeep(signCopy.primary_hook as string, ctx) : null;
    const activeAspectMatch = (events ?? [])
      .filter((event) => (
        event.type === "aspect"
        && Boolean(event.exactDate)
        && Boolean(event.a)
        && Boolean(event.b)
        && [event.a, event.b].includes(planet)
        && typeof event.aspect === "string"
        && SKY_PLACEMENT_MAJOR_ASPECTS.has(event.aspect)
      ))
      .map((event) => {
        const planets = new Set([event.a, event.b]);
        const unit = (signCopy.aspect_units ?? []).find((candidate) => (
          candidate.aspect === event.aspect
          && candidate.planets.length === 2
          && candidate.planets.every((planetName) => planets.has(planetName))
        ));
        return unit ? { event, unit } : null;
      })
      .find((match): match is NonNullable<typeof match> => Boolean(match));
    let aspectSection: SkyArticleRenderedSection | null = null;
    let aspectParts: string[] = [];

    if (activeAspectMatch?.event.exactDate) {
      const exactDate = continuousSkyPlacementDate(activeAspectMatch.event.exactDate, "aspect").body;
      const aspectCtx = { ...ctx, exactDate };
      aspectParts = [activeAspectMatch.unit.opportunity, activeAspectMatch.unit.check]
        .map((part) => fillKeep(part, aspectCtx));
      aspectSection = {
        kind: "dated-aspect",
        heading: fillKeep(activeAspectMatch.unit.heading, aspectCtx),
        body: aspectParts.join("\n\n")
      };
    }

    const opening = renderCollectivePart(signCopy.opening as string);
    const tension = renderCollectivePart(signCopy.tension as string);
    const development = renderCollectivePart(signCopy.development as string);
    const parts = [
      factLine,
      ...(planetEducation ? [planetEducation] : []),
      ...[opening, tension, development].filter((part): part is string => Boolean(part)),
      ...eraLayer,
      ...aspectParts,
      close
    ];
    const articleSections: SkyArticleRenderedSection[] = rendersArticleMaster
      ? [
          ...(planetEducation ? [{ kind: "planet-education", heading: "", body: planetEducation }] : []),
          ...(opening ? [{ kind: "collective-read", heading: fillKeep(signCopy.opening_heading as string, ctx), body: [factLine, opening].join("\n\n") }] : []),
          ...(tension ? [{ kind: "collective-read", heading: fillKeep(signCopy.tension_heading as string, ctx), body: tension }] : []),
          ...(development ? [{ kind: "collective-read", heading: fillKeep(signCopy.development_heading as string, ctx), body: development }] : []),
          ...(eraLayer.length ? [{ kind: "collective-era", heading: "", body: eraLayer.join("\n\n") }] : []),
          ...(aspectSection ? [aspectSection] : []),
          { kind: "exit-tone-shift", heading: fillKeep(signCopy.close_heading as string, ctx), body: close }
        ]
      : [
          { kind: "collective-read", heading: "", body: [factLine, ...(planetEducation ? [planetEducation] : []), ...[opening, tension, development].filter((part): part is string => Boolean(part))].join("\n\n") },
          ...(eraLayer.length ? [{ kind: "collective-era", heading: "", body: eraLayer.join("\n\n") }] : []),
          ...(aspectSection ? [aspectSection] : []),
          { kind: "exit-tone-shift", heading: "", body: close }
        ];
    const renderedText = [
      `${title(planet)} in ${title(sign)}`,
      ...parts,
      ...articleSections.map((section) => section.heading)
    ].join("\n");

    if (/\{\{/u.test(renderedText)) {
      throw new SourceGapError(`SOURCE_GAP: continuous sky placement slots ${planet}/${sign}`);
    }
    if (/[\u2013\u2014]/u.test(renderedText)) {
      throw new SourceGapError(`SOURCE_GAP: continuous sky placement dash ${planet}/${sign}`);
    }
    if (RETIRED_SUN_IDENTITY_HOOKS.some((hook) => renderedText.includes(hook))) {
      throw new SourceGapError(`SOURCE_GAP: retired Sun identity hook ${planet}/${sign}`);
    }
    for (const transitDate of [dates.entry.body, dates.exit.body]) {
      const priorSignExit = priorSignExitDate
        ? continuousSkyPlacementDate(priorSignExitDate, "prior-sign exit").body
        : null;
      const priorResidencyDates = [previousResidencyEntryDate, previousResidencyExitDate]
        .filter((value): value is string => Boolean(value))
        .map((value) => continuousSkyPlacementDate(value, "previous-residency").body);
      const allowedUses = 2
        + (transitDate === dates.entry.body && priorSignExit === transitDate ? 1 : 0)
        + priorResidencyDates.filter((value) => value === transitDate).length;
      if (renderedText.split(transitDate).length - 1 > allowedUses) {
        throw new SourceGapError(`SOURCE_GAP: repeated sky placement date ${planet}/${sign}`);
      }
    }

    return {
      headline: `${transitRef(planet)} in ${title(sign)}`.replace(/^the /, "The "),
      tagline: primaryHook,
      closingCharge: null,
      keyDates: [],
      body: parts.join("\n\n"),
      parts,
      articleSections,
      templateKey: "sky-placement-continuous-v2",
      contentKey: signCopy.contentKey
    };
  }

  function skyEventSignForPlanet(event: SkyEvent, planet: string): string | null {
    if (event.a === planet) return event.aSign ?? null;
    if (event.b === planet) return event.bSign ?? null;
    return null;
  }

  function renderMoonSignEntry(
    entryRow: HookRow,
    { planet, sign, events = [], entryDate, exitDate }: SkyPlacementFacts
  ): TransitRenderResult {
    if (!entryDate || !exitDate) {
      throw new SourceGapError(`SOURCE_GAP: Moon sign-entry dates ${planet}/${sign}`);
    }
    const livedRow = hooks.get(`fallback-hook/sky-placement-lived/${planet}/${sign}`);
    const closeRow = hooks.get(`fallback-hook/sky-placement-turn/${planet}/${sign}`);
    if (!entryRow.body_you || !livedRow?.body_you || !closeRow?.body_you) {
      throw new SourceGapError(`SOURCE_GAP: Moon sign-entry structure ${planet}/${sign}`);
    }

    const entryLabel = continuousSkyPlacementDate(entryDate, "Moon entry").body;
    const exitLabel = continuousSkyPlacementDate(exitDate, "Moon exit").body;
    const opening = fillKeep(entryRow.body_you, { entryDate: entryLabel });
    const livedParts = livedRow.body_you
      .split(/\n{2,}/u)
      .map((part) => part.trim())
      .filter(Boolean);
    const close = fillKeep(closeRow.body_you, { exitDate: exitLabel });
    let aspectBody: string | null = null;
    for (const event of events) {
      if (
        event.type !== "aspect"
        || !event.exactDate
        || !event.a
        || !event.b
        || !event.aspect
      ) continue;
      const planets = new Set([event.a, event.b]);
      const unit = (entryRow.moon_entry_aspect_units ?? []).find((candidate) => (
        candidate.aspect === event.aspect
        && candidate.planets.length === 2
        && candidate.planets.every((planetName) => planets.has(planetName))
        && Object.entries(candidate.signs).every(([planetName, expectedSign]) => (
          skyEventSignForPlanet(event, planetName) === expectedSign
        ))
      ));
      if (unit) {
        aspectBody = fillKeep(unit.body, {
          aspectDate: continuousSkyPlacementDate(event.exactDate, "Moon aspect").body
        });
        break;
      }
    }
    const parts = [opening, ...livedParts, aspectBody, close]
      .filter((part): part is string => Boolean(part));
    const articleSections = [
      { kind: "collective-read", heading: "", body: [opening, ...livedParts].join("\n\n") },
      ...(aspectBody ? [{ kind: "dated-aspect", heading: "", body: aspectBody }] : []),
      { kind: "exit-tone-shift", heading: "", body: close }
    ];
    const renderedText = parts.join("\n");
    if (/\{\{/u.test(renderedText)) {
      throw new SourceGapError(`SOURCE_GAP: Moon sign-entry slots ${planet}/${sign}`);
    }

    return {
      headline: `${transitRef(planet)} in ${title(sign)}`.replace(/^the /, "The "),
      tagline: null,
      closingCharge: null,
      keyDates: [],
      body: parts.join("\n\n"),
      parts,
      articleSections,
      templateKey: "sky-placement-moon-entry-v1",
      contentKey: entryRow.contentKey
    };
  }

  // ---- Sky page: FINAL articles render fixed authored sections and twelve public
  // rising-sign blocks. They are exclusive of the slot-tier frame, tagline,
  // Key Dates list, and separately assembled aspect copy. When no article matches,
  // the approved slot tier remains the deterministic fallback. ----
  function renderSkyPlacementCopy({
    planet,
    sign,
    events = [],
    asOfDate,
    articleMode = "current",
    articleKey,
    entryDate,
    exitDate,
    priorSign,
    priorSignEntryDate,
    priorSignExitDate,
    previousResidencyEntryDate,
    previousResidencyExitDate,
    hasPriorIngress = false,
    historyEligible,
    historyEntryDate,
    historyExitDate,
    historyDegreeRange,
    risingHouseMap,
    isRetrograde = false,
    isShadowPhase = false,
    includePlanetLore,
    includeSignLore
  }: SkyPlacementFacts): TransitRenderResult {
    const retrogradeGuidance = isRetrograde
      ? hooks.get(`fallback-hook/transit-retro/${planet}`)?.body_you
      : null;
    if (isRetrograde && !retrogradeGuidance) {
      throw new SourceGapError(`SOURCE_GAP: sky placement retrograde guidance ${planet}/${sign}`);
    }
    const authoredArticle = selectSkyArticle({
      planet,
      sign,
      events,
      asOfDate,
      articleMode,
      articleKey,
      isRetrograde,
      isShadowPhase
    });
    if (articleMode === "archive" && !authoredArticle) {
      throw new SourceGapError(`SOURCE_GAP: sky article archive ${articleKey ?? `${planet}/${sign}`}`);
    }
    if (authoredArticle) assertKey(authoredArticle.contentKey);
    if (authoredArticle) {
      assertSkyArticleCopy(authoredArticle);
      const finalArticle = renderFinalSkyArticle(authoredArticle, {
        planet,
        sign,
        events,
        asOfDate,
        articleMode,
        articleKey,
        entryDate,
        exitDate,
        hasPriorIngress,
        historyEligible,
        historyEntryDate,
        historyExitDate,
        historyDegreeRange,
        risingHouseMap,
        isRetrograde,
        isShadowPhase
      });
      if (finalArticle) {
        return {
          headline: authoredArticle.headline || `${capitalizeSentence(transitRef(planet))} in ${title(sign)}`,
          tagline: null,
          closingCharge: null,
          keyDates: [],
          articleWindow: articleWindow(authoredArticle),
          articleMode,
          ...finalArticle,
          templateKey: "sky-article-final-v1",
          contentKey: authoredArticle.contentKey
        };
      }
      const structuredParts = [
        authoredArticle.core_theme,
        authoredArticle.sign_jurisdiction,
        authoredArticle.lived_experience,
        authoredArticle.rulership_twist
      ];
      const isStructured = structuredParts.every((part) => typeof part === "string" && part.trim());

      if (isStructured) {
        const reviewNote = isRetrograde || isShadowPhase || hasPriorIngress
          ? authoredArticle.preview_note ?? retrogradeGuidance
          : null;
        const closingCharge = authoredArticle.closing_charge?.trim() || null;
        const parts = [
          reviewNote,
          ...structuredParts,
          skyPlacementHistoryAllowed(planet, isRetrograde, historyEligible)
            ? authoredArticle.history_echo
            : null,
          closingCharge
        ].filter((part): part is string => Boolean(part));

        return {
          headline: authoredArticle.headline || `${capitalizeSentence(transitRef(planet))} in ${title(sign)}`,
          tagline: null,
          closingCharge,
          keyDates: [],
          articleWindow: articleWindow(authoredArticle),
          articleMode,
          risingHoroscopes: (authoredArticle.rising_horoscopes ?? []).map((entry) => ({
            risingSign: entry.rising_sign,
            body: entry.body
          })),
          body: parts.join("\n\n"),
          parts,
          templateKey: "sky-article-v1",
          contentKey: authoredArticle.contentKey
        };
      }

      const parts = [authoredArticle.body, retrogradeGuidance]
        .filter((part): part is string => Boolean(part));
      return {
        headline: authoredArticle.headline || `${capitalizeSentence(transitRef(planet))} in ${title(sign)}`,
        tagline: null,
        keyDates: [],
        articleWindow: articleWindow(authoredArticle),
        articleMode,
        risingHoroscopes: (authoredArticle.rising_horoscopes ?? []).map((entry) => ({
          risingSign: entry.rising_sign,
          body: entry.body
        })),
        body: parts.join("\n\n"),
        parts,
        templateKey: "sky-article-v1",
        contentKey: authoredArticle.contentKey
      };
    }
    const moonEntryRow = hooks.get(`fallback-hook/sky-placement-hook/${planet}/${sign}`);
    if (moonEntryRow?.render_policy === "sky-placement-moon-entry-v1") {
      return renderMoonSignEntry(moonEntryRow, {
        planet,
        sign,
        events,
        entryDate,
        exitDate
      });
    }
    const signCopyKey = `fallback-hook/sky-sign-copy/${planet}/${sign}`;
    const signCopyRow = hooks.get(signCopyKey);
    const continuousSignCopy = signCopyRow?.render_policy === "sky-placement-continuous-v2"
      ? signCopyRow
      : null;
    if (continuousSignCopy) {
      return renderContinuousSkyPlacement(continuousSignCopy, {
        planet,
        sign,
        events,
        entryDate,
        exitDate,
        priorSign,
        priorSignEntryDate,
        priorSignExitDate,
        previousResidencyEntryDate,
        previousResidencyExitDate
      });
    }
    // Continuous articles win when they exist. Otherwise a standalone sign row
    // may supply the sign-specific slot to the canonical frame composer below;
    // it is never a finished page by itself.
    let standaloneSignCopy: string | null = null;
    const fourSlotEligible = skyPlacementRenderEligible(planet, sign);
    if (SKY_PLACEMENT_CONTINUOUS_PLANETS.has(planet) || (planet === "lilith" && continuousSignCopy)) {
      const standaloneHook = hooks.get(`fallback-hook/sky-placement-sign/${planet}/${sign}`);
      standaloneSignCopy = standaloneHook?.body_you?.trim() || null;
      if (!fourSlotEligible && !standaloneSignCopy) {
        throw new SourceGapError(`SOURCE_GAP: continuous sky placement sign copy ${planet}/${sign}`);
      }
    }

    const aspectParas = events
      .filter((event) => SKY_PLACEMENT_MAJOR_ASPECTS.has(event.aspect))
      .map((event) => skyPlacementAspectParagraph(planet, event))
      .filter((paragraph): paragraph is string => Boolean(paragraph));
    const pairKey = `fallback-hook/sky-placement-hook/${planet}/${sign}`;
    const pairHook = hooks.get(pairKey)?.body_you;
    const pairLived = hooks.get(`fallback-hook/sky-placement-lived/${planet}/${sign}`)?.body_you;
    const pairTurn = hooks.get(`fallback-hook/sky-placement-turn/${planet}/${sign}`)?.body_you;
    const signCopy = continuousSignCopy?.body_you;
    const signParts = signCopy
      ? [signCopy]
      : (fourSlotEligible || planet === "lilith") && pairHook && pairLived && pairTurn
        ? [pairHook, pairLived, pairTurn]
        : standaloneSignCopy
          ? [standaloneSignCopy]
        : [];
    const tagline = hooks.get(`fallback-hook/sky-placement-tagline/${planet}/${sign}`)?.body_you ?? null;
    {
      const placementTemplate = tpl("fallback-template/sky-placement-frame-v3");
      const compositionOptions = placementTemplate.compositionOptions as {
        includePlanetLore?: boolean;
        includeSignLore?: boolean;
      } | undefined;
      const shouldIncludePlanetLore = includePlanetLore ?? compositionOptions?.includePlanetLore !== false;
      const shouldIncludeSignLore = includeSignLore ?? compositionOptions?.includeSignLore !== false;
      const windowFrame = hooks.get(`fallback-hook/sky-placement/${planet}`)?.body_you;
      const directPlanetFrame = hooks.get(`fallback-hook/sky-placement-frame/${planet}`)?.body_you;
      const retrogradePlanetFrame = hooks.get(`fallback-hook/sky-placement-retro-frame/${planet}`)?.body_you;
      const planetFrame = isRetrograde || isShadowPhase
        ? retrogradePlanetFrame ?? directPlanetFrame
        : directPlanetFrame;
      const signLore = hooks.get(`fallback-hook/sky-placement-lore/${sign}`)?.body_you;
      const signStyle = vocab.get(`fallback-vocab/sky-sign-style/${sign}`)?.body;
      if (
        windowFrame
            && signStyle
        && entryDate
        && exitDate
        && signParts.length > 0
      ) {
        const ctx: Ctx = {
          signTitle: title(sign),
          signStyle,
          entryDate,
          exitDate
        };
        const parts = [
          windowFrame,
          ...(shouldIncludePlanetLore ? [planetFrame] : []),
          ...(shouldIncludeSignLore ? [signLore] : []),
          ...signParts,
          ...aspectParas
        ].filter((part): part is string => Boolean(part))
          .map((part) => fillKeep(part, ctx));
        if (parts.some((part) => /\{\{/u.test(part))) {
          throw new SourceGapError(`SOURCE_GAP: sky placement V3 frame ${planet}/${sign}`);
        }
        return {
          headline: `${transitRef(planet)} in ${title(sign)}`.replace(/^the /, "The "),
          tagline,
          body: parts.join("\n\n"),
          parts,
          templateKey: signCopy ? "sky-placement-article-v2" : "sky-placement-frame-v3",
          contentKey: standaloneSignCopy
            ? `fallback-hook/sky-placement-sign/${planet}/${sign}`
            : signCopy
              ? signCopyKey
              : `fallback-hook/sky-placement/${planet}`
        };
      }
    }

    throw new SourceGapError(`SOURCE_GAP: sky placement ${planet}/${sign}`);
  }

  function renderSkyPlacement(facts: SkyPlacementFacts): TransitRenderResult {
    const keyDates = skyPlacementKeyDates(facts);
    const rendered = {
      ...renderSkyPlacementCopy(facts),
      keyDates,
      keyDatesIntro: skyPlacementKeyDatesIntro(facts)
    };
    if (
      facts.surface === "calendar"
      && /\b(?:you|your|yours|yourself|you're|you've|you'll|you'd)\b/iu.test(
        [rendered.tagline, rendered.body].filter(Boolean).join(" ")
      )
    ) {
      throw new SourceGapError(`SOURCE_GAP: calendar ingress ${facts.planet}/${facts.sign} violates the collective register`);
    }
    return rendered;
  }

  // ---- Friends Circle feed (FRIENDS-CIRCLE-FEED-SPEC.md) ----
  // The engine decides WHO groups and WHEN (trigger tiers, reader-inclusive ranking, novelty,
  // expiry); this renders the group card copy only. Per-person sections are rendered by the
  // engine through the existing renderers (voice param, NEVER pronoun substitution) and passed
  // through as members[{name, body}]. An empty day beats a manufactured story: anything the
  // rows cannot say plainly is SOURCE_GAP.

  // Display names: reader-first "You" when included; missing/initial-only names become
  // "a friend"; up to three names in full, four or more cap at two + "and N more".
  function formatCircleNames(names: (string | null | undefined)[] = [], includesReader = true): string {
    const clean = names.map((n) => {
      const s = (n ?? "").toString().trim();
      return s.length >= 2 ? s : "a friend";
    });
    const list = includesReader ? ["You", ...clean] : clean;
    if (list.length < 2) throw new SourceGapError("SOURCE_GAP: circle story needs at least two people");
    if (list.length === 2) return `${list[0]} and ${list[1]}`;
    if (list.length === 3) return `${list[0]}, ${list[1]}, and ${list[2]}`;
    return `${list[0]}, ${list[1]}, and ${list.length - 2} more`;
  }

  function renderCircleStory(f: CircleStoryFacts): CircleRenderResult {
    const { trigger, names = [], includesReader = true, members = [] } = f;
    const namesLine = formatCircleNames(names, includesReader);
    // mid-sentence version: the reader's "You" drops its capital, friend names keep theirs
    const namesMid = includesReader ? "you" + namesLine.slice(3) : namesLine;
    const total = names.length + (includesReader ? 1 : 0);
    const row = (k: string) => hooks.get(`fallback-hook/${k}`) as CircleRow | undefined;
    const ctx: Ctx = { names: namesLine, namesMid, allWord: total >= 3 ? "all" : "both" };
    let r: CircleRow | undefined, subtitle: string | null = null, headline: string | null = null;
    if (trigger === "profection") {
      r = row(`circle-profection/${f.house}`);
      subtitle = `${ordinal(f.house ?? 0)} house years`;
    } else if (trigger === "lunation") {
      r = row(`circle-lunation/${f.kind}`);
      const label = f.kind === "full" ? "Full Moon" : "New Moon";
      ctx.lunationRef = f.sign ? `The ${label} in ${title(f.sign)}` : `The ${label}`;
      ctx.dateLine = f.dateLine; // e.g. "on July 29"
      subtitle = f.sign ? `${label} in ${title(f.sign)}` : label;
    } else if (trigger === "retro") {
      r = row("circle-cycle-retro");
      ctx.retroRef = `${title(f.planet ?? "")} retrograde`;
      ctx.window = f.window ?? WINDOW_RETRO[f.planet ?? ""] ?? "For the next few weeks";
      subtitle = `${title(f.planet ?? "")} retrograde`;
    } else if (trigger === "return") {
      r = row(`circle-cycle-return/${f.planet}`) ?? row("circle-cycle-return/generic");
      ctx.planetTitle = title(f.planet ?? "");
      ctx.planetTopic = vocab.get(`fallback-vocab/planet-topic/${f.planet}`)?.body;
      subtitle = `${title(f.planet ?? "")} returns`;
    } else if (trigger === "synastry") {
      r = row(`circle-synastry/${GROUP[f.aspect ?? ""] ?? f.aspect}`);
      ctx.nameA = f.nameA; ctx.nameB = f.nameB;
      const adj = vocab.get(`fallback-vocab/aspect-adj/${f.aspect}`)?.body;
      // headline stays astrology, same rule as the synastry cards
      if (f.planetA && f.planetB && adj && f.nameA && f.nameB)
        headline = `${f.nameA}'s ${title(f.planetA)} ${adj} ${f.nameB}'s ${title(f.planetB)}`;
      subtitle = "Chart to chart";
    }
    if (!r) throw new SourceGapError(`SOURCE_GAP: no circle row for trigger ${trigger}`);
    const body = fill(r.body_you, ctx);
    const leftover = body.match(/\{\{([\w.]+)\}\}/);
    if (leftover) throw new SourceGapError(`SOURCE_GAP: circle story ${trigger} missing slot ${leftover[1]}`);
    const question = r.question ? fill(r.question, ctx) : null;
    if (question && /\{\{/.test(question)) throw new SourceGapError(`SOURCE_GAP: circle question ${trigger} has an unfilled slot`);
    headline = headline ?? r.headline ?? "";
    const sections = members.filter((m) => m && m.body).map((m) => {
      const nm = (m.name ?? "").toString().trim();
      return { name: m.isReader ? "You" : nm.length >= 2 ? nm : "a friend", body: m.body as string };
    });
    const parts = [body, ...sections.map((s) => s.body), ...(question ? [question] : [])];
    return { headline, subtitle: `${subtitle} - ${namesLine}`, names: namesLine, body, sections, question, parts, templateKey: "fallback-template/circle.story", contentKey: r.contentKey };
  }

  // ---- Today between you two (PAIR-DAILY-TODAY-SPEC.md) ----
  // Selection stays in the engine; only approved rows can assemble here.
  const pairDailyRow = (key: string) => (
    hooks.get(key) ?? cards.get(key) ?? vocab.get(key) ?? null
  ) as ({ contentKey: string; body?: string; body_you?: string; body_they?: string } | null);
  const pairDailyVariantKeys = (baseKey: string) => [...hooks.keys()]
    .flatMap((key) => {
      if (key === baseKey) return [{ key, variant: 1 }];
      const prefix = `${baseKey}/variant-`;
      if (!key.startsWith(prefix)) return [];
      const variant = Number(key.slice(prefix.length));
      return Number.isInteger(variant) && variant >= 2 ? [{ key, variant }] : [];
    })
    .sort((first, second) => first.variant - second.variant);
  const pairDailyVariantKey = (baseKey: string, variant: number | null | undefined) => {
    const keys = pairDailyVariantKeys(baseKey);
    if (!keys.length) throw new SourceGapError(`SOURCE_GAP: pair daily family ${baseKey}`);
    const seed = Number.isFinite(Number(variant))
      ? Math.max(1, Math.abs(Math.trunc(Number(variant))))
      : 1;
    return keys[(seed - 1) % keys.length].key;
  };
  const pairDailyClauseVariantKey = (baseKey: string, variant: number | null | undefined) => {
    if (!pairDailyRow(baseKey)) {
      throw new SourceGapError(`SOURCE_GAP: pair daily base clause ${baseKey}`);
    }
    if (baseKey.startsWith("fallback-hook/pair-daily/clause/house/")) {
      return baseKey;
    }
    return pairDailyVariantKey(baseKey, variant);
  };
  const pairDailyBody = (key: string, voice: "you" | "they") => {
    const row = pairDailyRow(key);
    const body = voice === "they"
      ? row?.body_they
      : row?.body_you ?? row?.body;
    if (typeof body !== "string" || !body.trim()) {
      throw new SourceGapError(`SOURCE_GAP: pair daily row ${key} (${voice})`);
    }
    return body.trim();
  };
  const pairDailyFill = (body: string, ctx: Ctx) => body
    .replace(/\{\{([\w.]+)\}\}|\{([\w.]+)\}/g, (_match, doubleKey: string, singleKey: string) => {
      const key = doubleKey ?? singleKey;
      return ctx[key] ?? `{{${key}}}`;
    })
    .replace(/\s{2,}/g, " ")
    .trim();
  const pairDailyHandle = (handle: string | null | undefined) => {
    const normalized = (handle ?? "").toString().trim().replace(/^@+/u, "");
    return normalized ? `@${normalized}` : null;
  };
  const pairDailyFriendReference = (friend: PairDailyFacts["friend"]) => {
    const normalizedHandle = pairDailyHandle(friend.handle);
    if (normalizedHandle) return normalizedHandle;
    const normalizedName = (friend.displayName ?? "").toString().trim();
    return normalizedName || "your friend";
  };
  const PAIR_DAILY_WINDOW_RANGE = /\b(?:until|through)\s+(?:today\b|tomorrow\b|(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|\d|the end of\b|next\s+(?:day|week|month|year)\b)/iu;

  function renderPairDaily({ reader, friend, shared = { kind: null }, variant = 1 }: PairDailyFacts): TransitRenderResult {
    if (!reader?.clauseKey || !friend?.clauseKey) {
      throw new SourceGapError("SOURCE_GAP: pair daily requires both daily clause keys");
    }
    const readerHandle = pairDailyHandle(reader.handle);
    const readerClauseKey = pairDailyClauseVariantKey(reader.clauseKey, variant);
    const friendClauseKey = pairDailyClauseVariantKey(friend.clauseKey, variant);
    const readerClause = pairDailyBody(readerClauseKey, "you");
    const friendClause = pairDailyBody(friendClauseKey, "they");
    const clausesMatch = readerClause === friendClause;
    const openerKey = clausesMatch
      ? readerHandle
        ? "fallback-hook/pair-daily/opener/shared-clause"
        : "fallback-hook/pair-daily/opener/shared-clause/no-reader-handle"
      : readerHandle
        ? pairDailyVariantKey("fallback-hook/pair-daily/opener", variant)
        : "fallback-hook/pair-daily/opener/variant-3";
    const opener = pairDailyBody(openerKey, "you");
    const ctx: Ctx = {
      readerHandle: readerHandle ?? "",
      readerClause,
      friendHandle: pairDailyFriendReference(friend),
      friendClause,
      sharedClause: clausesMatch ? readerClause : undefined
    };
    const parts = [pairDailyFill(opener, ctx)];
    const sourceKeys = [openerKey, readerClauseKey, friendClauseKey];

    if (shared?.kind === "bond") {
      const transiting = (shared.transiting ?? "").toString().trim().toLowerCase();
      if (!shared.family || !transiting) {
        throw new SourceGapError("SOURCE_GAP: pair daily bond facts");
      }
      const bondClauseKey = `fallback-hook/pair-daily/bond-clause/${shared.family}/${transiting}`;
      const frameKey = pairDailyVariantKey(
        `fallback-hook/pair-daily/shared-bond/${shared.family}`,
        variant
      );
      parts.push(pairDailyFill(pairDailyBody(frameKey, "you"), {
        bondClause: pairDailyBody(bondClauseKey, "you")
      }));
      sourceKeys.push(frameKey, bondClauseKey);
      if (shared.family === "hard" && ["saturn", "mercury"].includes(transiting)) {
        const closeKey = "fallback-hook/pair-daily/close/hard";
        parts.push(pairDailyBody(closeKey, "you"));
        sourceKeys.push(closeKey);
      }
    } else if (shared?.kind === "moon") {
      if (!shared.element) throw new SourceGapError("SOURCE_GAP: pair daily Moon element");
      const frameKey = pairDailyVariantKey(
        `fallback-hook/pair-daily/shared-moon/${shared.element}`,
        variant
      );
      parts.push(pairDailyBody(frameKey, "you"));
      sourceKeys.push(frameKey);
    } else if (shared?.kind != null) {
      throw new SourceGapError(`SOURCE_GAP: pair daily shared kind ${shared.kind}`);
    }

    const body = parts.join(" ").replace(/\s{2,}/g, " ").trim();
    const leftover = body.match(/\{\{?([\w.]+)\}?\}/u);
    if (leftover) throw new SourceGapError(`SOURCE_GAP: pair daily missing slot ${leftover[1]}`);
    if (PAIR_DAILY_WINDOW_RANGE.test(body)) {
      throw new SourceGapError("SOURCE_GAP: pair daily must use today-only window wording");
    }
    return {
      headline: "",
      body,
      parts,
      templateKey: "fallback-template/pair.daily",
      contentKey: openerKey,
      sourceKeys
    };
  }

  // ---- Calendar page (CALENDAR-CONTENT-SPEC.md): lunar phases, void of course, season
  // markers, and the owner's weekly Moon-sign tone. Replaces the legacy phase sidebar copy. ----

  // phase: new-moon | waxing-crescent | first-quarter | waxing-gibbous | full-moon |
  // disseminating | last-quarter | balsamic. sign is always the Moon's current,
  // ephemeris-calculated sign. The generic phase row supplies phase metadata only;
  // reader copy must resolve through the exact phase x current-sign lane.
  function renderCalendarPhase({ phase, sign }: { phase: string; sign: string }): TransitRenderResult {
    const normalizedSign = sign.trim().toLowerCase();
    if (!normalizedSign) {
      throw new SourceGapError(`SOURCE_GAP: current Moon sign required for phase ${phase}`);
    }
    const phaseRow = hooks.get(`fallback-hook/moon-phase/${phase}`) as ({ contentKey: string; body_you: string; title?: string } | undefined);
    if (!phaseRow) throw new SourceGapError(`SOURCE_GAP: no phase row for ${phase}`);
    const exactKey = `fallback-hook/moon-phase/${phase}/${normalizedSign}`;
    const exactRow = hooks.get(exactKey) as ({ contentKey: string; body_you: string; title?: string } | undefined);
    const compactLunationRow = phase === "new-moon" || phase === "full-moon"
      ? hooks.get(`fallback-hook/lunation-sign-compact/${phase}/${normalizedSign}`) as ({ contentKey: string; body_you: string } | undefined)
      : undefined;
    const variantByPhase: Record<string, number> = {
      "new-moon": 1,
      "waxing-crescent": 2,
      "first-quarter": 3,
      "waxing-gibbous": 4,
      "full-moon": 1,
      "disseminating": 2,
      "last-quarter": 3,
      "balsamic": 4
    };
    const preferredVariant = variantByPhase[phase] ?? 1;
    const variantSuffix = preferredVariant > 1 ? `/variant-${preferredVariant}` : "";
    const signRow = card(`authored/calendar-weekly-moon/${normalizedSign}${variantSuffix}`)
      ?? card(`authored/calendar-weekly-moon/${normalizedSign}`);
    if (!exactRow && !compactLunationRow && !signRow) {
      throw new SourceGapError(`SOURCE_GAP: no approved Moon-sign row for ${phase} in ${normalizedSign}`);
    }
    const selectedRow = exactRow ?? compactLunationRow ?? signRow;
    const rawBody = exactRow?.body_you ?? compactLunationRow?.body_you ?? String(signRow?.body ?? "");
    const body = fill(rawBody, { signTitle: title(normalizedSign) }).replace(/^in \. /, "");
    if (/\{\{/.test(body)) throw new SourceGapError(`SOURCE_GAP: phase ${phase} in ${normalizedSign} has an unfilled slot`);
    if (/\b(?:you|your|yours|yourself|you're|you've|you'll|you'd)\b/iu.test(body)) {
      throw new SourceGapError(`SOURCE_GAP: calendar phase ${phase} in ${normalizedSign} violates the collective register`);
    }
    const PHASE_NAMES: Record<string, string> = { "new-moon": "New Moon", "waxing-crescent": "Waxing Crescent Moon", "first-quarter": "First Quarter Moon", "waxing-gibbous": "Waxing Gibbous Moon", "full-moon": "Full Moon", "disseminating": "Disseminating Moon", "last-quarter": "Last Quarter Moon", "balsamic": "Balsamic Moon" };
    const plain = `${PHASE_NAMES[phase] ?? title(phase)} in ${title(normalizedSign)}`;
    return {
      headline: plain,
      tagline: exactRow?.title ?? phaseRow.title ?? "",
      body,
      parts: [body],
      templateKey: "fallback-template/calendar.phase-sign",
      contentKey: selectedRow?.contentKey === exactKey
        ? exactKey
        : `fallback-hook/moon-phase-sign/${phase}/${normalizedSign}`,
      sourceKeys: [phaseRow.contentKey, selectedRow?.contentKey].filter((key): key is string => Boolean(key)),
      phaseSignSpecificity: exactRow || compactLunationRow ? "exact-reviewed" : "sign-derived"
    } as TransitRenderResult & { tagline: string };
  }

  function renderVoidOfCourse({ sign, nextSign, nextMoonSignEntryTime }: { sign: string; nextSign: string; nextMoonSignEntryTime: string }): TransitRenderResult {
    const r = hooks.get("fallback-hook/moon-void");
    if (!r) throw new SourceGapError("SOURCE_GAP: no void-of-course row");
    if (!nextSign?.trim() || !nextMoonSignEntryTime?.trim()) throw new SourceGapError("SOURCE_GAP: void-of-course facts missing");
    const body = fill(r.body_you, { signTitle: title(sign), nextSignTitle: title(nextSign), nextMoonSignEntryTime });
    if (/\{\{/.test(body)) throw new SourceGapError("SOURCE_GAP: void-of-course facts missing");
    return { headline: "Moon void of course", body, parts: [body], templateKey: "fallback-template/calendar.void", contentKey: r.contentKey };
  }

  // which: march-equinox | june-solstice | september-equinox | december-solstice
  function renderSeasonMarker({ which }: { which: string }): TransitRenderResult {
    const r = hooks.get(`fallback-hook/season-marker/${which}`) as ({ contentKey: string; body_you: string; title?: string } | undefined);
    if (!r) throw new SourceGapError(`SOURCE_GAP: no season marker for ${which}`);
    return { headline: r.title ?? "", body: r.body_you, parts: [r.body_you], templateKey: "fallback-template/calendar.season-marker", contentKey: r.contentKey };
  }

  // Owner's weekly Moon-sign tone. variant rotates the authored alternates (suggested:
  // stable per ISO week, e.g. (isoWeek % variantCount) + 1; 1 or absent = base card).
  function renderWeeklyMoon({ sign, variant }: { sign: string; variant?: number }): TransitRenderResult & { focus: string | null; strategy: string | null } {
    const rejectedOwnerFeedbackKeys = new Set([
      // Owner rejection, 2026-08-03: contains “The Cancer Moon doesn't make you weak; it makes you aware.”
      "authored/calendar-weekly-moon/cancer"
    ]);
    const candidateKeys = [
      variant && variant > 1 ? `authored/calendar-weekly-moon/${sign}/variant-${variant}` : null,
      `authored/calendar-weekly-moon/${sign}`,
      ...[2, 3, 4].map((candidateVariant) => `authored/calendar-weekly-moon/${sign}/variant-${candidateVariant}`)
    ].filter((key): key is string => Boolean(key));
    const contentKey = [...new Set(candidateKeys)].find((key) => (
      !rejectedOwnerFeedbackKeys.has(key) && Boolean(card(key))
    ));
    const c = (contentKey ? card(contentKey) : null) as (AuthoredCard & { focus?: string; strategy?: string }) | null;
    if (!c) throw new SourceGapError(`SOURCE_GAP: no weekly moon card for ${sign}`);
    const body = resolveZodiacSeasonVariables(c.body, { sign }, hooks);
    return { headline: `Weekly Moon: ${title(sign)}`, body, focus: c.focus ?? null, strategy: c.strategy ?? null, parts: [body], templateKey: "authored/calendar-weekly-moon", contentKey: c.contentKey };
  }

  // ---- Sky aspect card (Gifts/Lessons list under sky placement pages). This is a SKY event
  // between two transiting bodies, written for everyone at once. NEVER serve transit-to-natal
  // cards ("your natal Neptune") on sky pages; those belong to the You page. ----
  function renderSkyAspectCard({ a, b, aspect, aSign, bSign, dateLine }: { a: string; b: string; aspect: string; aSign?: string; bSign?: string; dateLine?: string }): TransitRenderResult {
    const reviewed = reviewedSkyAspectRow({ a, b, aspect, aSign, bSign });
    if (reviewed) {
      return {
        headline: `${title(a)} ${title(aspect)} ${title(b)}`,
        body: reviewed.body_you,
        parts: [reviewed.body_you],
        templateKey: reviewed.contentKey,
        contentKey: reviewed.contentKey
      };
    }

    throw new SourceGapError(`SOURCE_GAP: no approved collective Sky aspect copy for ${a}-${aspect}-${b}`);
  }

  // ---- Transits to your bond: a transiting planet activating the synastry contact between
  // the reader and a named friend. Reader-facing; the engine renders the friend's mirrored
  // card by swapping perspective (never by editing this output). ----
  function renderBondTransit({
    transiting,
    aspect,
    endpointPlanet,
    endpointOwner,
    activatedPlanets,
    otherName,
    friendPossessivePronoun,
    sign,
    variant,
    window: win
  }: BondTransitFacts): TransitRenderResult {
    if (!endpointPlanet || !["reader", "friend"].includes(endpointOwner) || !activatedPlanets?.length) {
      throw new SourceGapError(`SOURCE_GAP: bond transit ${transiting}/${aspect} missing endpoint facts`);
    }
    const g = GROUP[aspect] ?? aspect;
    const family = g === "soft" || (g === "conjunction" && !HEAVY.has(transiting)) ? "soft" : "hard";
      const { contentKey: effectKey, effect } = resolveBondEffect(hooks, {
      transiting, aspect, family, variant, endpointOwner, otherName
    }, SourceGapError);
    const aspectAdj = vocab.get(`fallback-vocab/aspect-adj/${aspect}`)?.body;
    if (!effect || !aspectAdj) throw new SourceGapError(`SOURCE_GAP: bond transit ${transiting}/${aspect} (${family})`);
    const timeOpen = win ?? WINDOW_ASPECT[transiting] ?? "Currently";
    const relation: Record<string, string> = {
      conjunction: "conjunct",
      opposition: "opposite",
      square: "square",
      trine: "trine",
      sextile: "sextile",
    };
    const timeClose = inlineWindow(timeOpen);
    const endpoint = endpointOwner === "reader"
      ? `your ${title(endpointPlanet)}`
      : `${otherName}'s ${title(endpointPlanet)}`;
    const activatedList = endpointOwner === "reader"
      ? `${otherName}'s ${serialList(activatedPlanets.map(title))}`
      : `your ${serialList(activatedPlanets.map(title))}`;
    const plural = activatedPlanets.length !== 1;
    const endpointReference = plural && endpointOwner === "friend"
      ? `their ${title(endpointPlanet)}`
      : "it";
    const closing = `${transitRef(transiting, sign).replace(/^./, (char) => char.toUpperCase())} is ${relation[aspect] ?? aspectAdj} ${endpoint}${timeClose ? ` ${timeClose}` : ""}, activating the connection${plural ? "s" : ""} ${endpointReference} makes with ${activatedList}.`;
    const paras = [effect, closing];
    const body = paras.join("\n\n");
    if (/\{\{/.test(body)) throw new SourceGapError(`SOURCE_GAP: bond transit ${transiting}/${aspect} unresolved slot`);
    const HL: Record<string, string> = { conjunction: "conjunct", opposition: "opposite" };
    const headline = `${title(transiting)} ${HL[aspect] ?? aspect} ${endpoint}`;
    return { headline, body, parts: paras, templateKey: "fallback-template/bond.transit", contentKey: effectKey };
  }

  // ---- Per-rising lunation horoscope (owner weekly shape): recognizable situation
  // -> house frame -> compact sign core -> full-moon counterpoint -> current ruler
  // house -> one present-tense ending. All moving-body
  // houses arrive as engine-computed event-time facts. ----
  const SIGN_ORDER = ["aries", "taurus", "gemini", "cancer", "leo", "virgo", "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces"];
  function renderLunationMacro({ kind, sign }: { kind: string; sign: string }): TransitRenderResult {
    const which = kind === "new-moon" || kind === "eclipse-solar" ? "new-moon" : "full-moon";
    const macro = card(`authored/sky-lunation-macro/${which}/${sign}`);
    if (!macro) throw new SourceGapError(`SOURCE_GAP: no lunation macro for ${which}/${sign}`);
    return result(macro, "authored/sky-lunation-macro");
  }

  function renderLunationHoroscope({
    kind,
    sign,
    risingSign,
    eventDate,
    matchingNewMoon,
    house,
    moonHouse,
    sunHouse,
    ruler,
    rulerHouse,
    rulerRetrograde,
    timeZone = "UTC",
    weekly = false
  }: LunationHoroscopeFacts): TransitRenderResult {
    const isEclipse = kind === "eclipse-solar" || kind === "eclipse-lunar";
    const which = kind === "new-moon" || kind === "eclipse-solar" ? "new" : "full";
    const h = moonHouse ?? house ?? ((SIGN_ORDER.indexOf(sign) - SIGN_ORDER.indexOf(risingSign) + 12) % 12) + 1;
    const bookCellKey = `authored/book-ritual-and-the-moon/lunation-horoscope/${kind}/${sign}/rising-${risingSign}/house-${h}`;
    const exactBookCell = card(bookCellKey);
    const exactEclipsePreview = isEclipse && allowUnreviewed ? exactBookCell : null;
    const evergreenKind = kind === "eclipse-lunar"
      ? "full-moon"
      : kind === "eclipse-solar"
        ? "new-moon"
        : null;
    const evergreenBookCellKey = evergreenKind
      ? `authored/book-ritual-and-the-moon/lunation-horoscope/${evergreenKind}/${sign}/rising-${risingSign}/house-${h}`
      : null;
    const evergreenBookCell = evergreenBookCellKey
      ? card(evergreenBookCellKey)
      : null;
    const bookCell = isEclipse ? exactEclipsePreview : exactBookCell;
    const eclipseSectionPrefix = `authored/lunation-eclipse-section/${sign}/rising-${risingSign}/house-${h}`;
    const eclipseSectionKey = (id: string) => (
      sharedLunationEclipseSectionKey(kind, id, h)
      ?? `${eclipseSectionPrefix}/${id}`
    );
    const eclipseSection = (id: string) => isEclipse ? card(eclipseSectionKey(id)) : null;
    const jurisdiction = vocab.get(`fallback-vocab/house-jurisdiction/${h}`)?.body;
    const paras: string[] = [];
    const partSourceKeys: string[][] = [];
    const pushPart = (body: string, sourceKeys: (string | null | undefined)[]) => {
      paras.push(body);
      partSourceKeys.push([...new Set(sourceKeys.filter((key): key is string => Boolean(key)))]);
    };
    const reviewFlags: NonNullable<TransitRenderResult["reviewFlags"]> = [];
    const flagOmittedSection = (sectionId: string, omittedContentKey: string, fallbackContentKey: string | null = null) => {
      reviewFlags.push({
        id: "conditional-section-omitted",
        status: "needs_review",
        sectionId,
        omittedContentKey,
        fallbackContentKey,
        reason: "missing-or-ineligible"
      });
    };
    let matchingNewMoonSlotCache: { matchingNewMoonSign: string; matchingNewMoonDate: string } | null = null;
    const matchingNewMoonSlots = () => {
      if (matchingNewMoonSlotCache) return matchingNewMoonSlotCache;
      const anchor = hooks.get("fallback-hook/lunation-matching-new-moon-anchor/full")?.body_you;
      const fullMoonTime = Date.parse(eventDate ?? "");
      const newMoonTime = Date.parse(matchingNewMoon?.exactAt ?? "");
      const label = kind === "eclipse-lunar" ? "Lunar Eclipse" : "Full Moon";
      if (
        !anchor
        || !Number.isFinite(fullMoonTime)
        || !Number.isFinite(newMoonTime)
        || normalizeLunationSign(matchingNewMoon?.sign) !== normalizeLunationSign(sign)
        || newMoonTime >= fullMoonTime
      ) {
        throw new SourceGapError(`SOURCE_GAP: invalid matching New Moon for ${label} ${eventDate ?? "unknown-date"}/${sign}`);
      }
      const fullMoonLocal = localizedLunationDateParts(eventDate!, timeZone, label);
      const newMoonLocal = localizedLunationDateParts(matchingNewMoon!.exactAt, timeZone, "matching New Moon");
      const crossYear = newMoonLocal.year !== fullMoonLocal.year;
      matchingNewMoonSlotCache = {
        matchingNewMoonSign: title(normalizeLunationSign(matchingNewMoon!.sign)),
        matchingNewMoonDate: `${newMoonLocal.month} ${newMoonLocal.day}${crossYear ? `, ${newMoonLocal.year}` : ""}`
      };
      return matchingNewMoonSlotCache;
    };
    const renderStoredBody = (stored: AuthoredCard) => {
      if (isStudioLunationRevision(stored) && sha256Text(stored.body ?? '') !== stored.protected_content?.body_sha256)
        throw new SourceGapError(`LUNATION_REVISION_MODIFIED: ${stored.contentKey}`);
      const needsMatchingNewMoon = /\{\{matchingNewMoon(?:Sign|Date)\}\}/u.test(stored.body ?? "");
      const renderedBookBody = needsMatchingNewMoon
        ? stored.body!.replace(/\{\{(matchingNewMoonSign|matchingNewMoonDate)\}\}/gu, (_match, key: 'matchingNewMoonSign' | 'matchingNewMoonDate') => matchingNewMoonSlots()[key])
        : stored.body!;
      if (/\{\{/u.test(renderedBookBody)) {
        throw new SourceGapError(`SOURCE_GAP: unresolved lunation book slot in ${stored.contentKey}`);
      }
      return renderedBookBody;
    };
    const assertStoredEclipseSectionIntegrity = (stored: AuthoredCard) => {
      const body = stored.body ?? "";
      const expectedHash = stored.protected_content?.body_sha256;
      const actualHash = sha256Text(body);
      if (
        !expectedHash
        || actualHash !== expectedHash
        || stored.approval?.payloadSha256 !== expectedHash
        || stored.approval?.approvalLevel !== "exact_owner_approved"
        || stored.promotion_authorized !== true
      ) {
        throw new SourceGapError(`ECLIPSE_SECTION_MODIFIED: ${stored.contentKey}`);
      }
    };
    const assertProtectedEclipseBookBody = (stored: AuthoredCard, source: AuthoredCard) => {
      assertStoredEclipseSectionIntegrity(stored);
      if (isStudioLunationRevision(stored)) return;
      if (isPinnedLunationBookRevision(stored, source, sha256Text(source.body ?? ''), sha256Text(stored.body ?? ''))) return;
      const sourceBody = source.body ?? "";
      const sourceHash = sha256Text(sourceBody);
      const protectedSourceHash = source.protected_content?.body_sha256;
      const integrity = stored.protected_content;
      if (
        !sourceBody
        || !protectedSourceHash
        || sourceHash !== protectedSourceHash
        || integrity?.source_body_sha256 !== sourceHash
      ) {
        throw new SourceGapError(`BOOK_BODY_MODIFIED: ${source.contentKey}`);
      }

      let expectedBody = sourceBody;
      const omissions = [...(integrity.approved_omissions ?? [])]
        .sort((left, right) => right.start - left.start);
      for (const omission of omissions) {
        const actual = sourceBody.slice(omission.start, omission.end);
        if (
          omission.ownerApproved !== true
          || actual !== omission.text
          || sha256Text(actual) !== omission.sha256
        ) {
          throw new SourceGapError(`BOOK_BODY_MODIFIED: ${source.contentKey}`);
        }
        expectedBody = `${expectedBody.slice(0, omission.start)}${expectedBody.slice(omission.end)}`;
      }

      const boundary = expectedBody.indexOf(". ");
      const sourceBoundary = sourceBody.indexOf(". ");
      if (boundary < 0 || sourceBoundary < 0) {
        throw new SourceGapError(`BOOK_BODY_MODIFIED: ${source.contentKey}`);
      }
      const sourceOpening = sourceBody.slice(0, sourceBoundary + 1);
      const sourceRemainder = sourceBody.slice(sourceOpening.length).trimStart();
      const emittedRemainder = expectedBody.slice(boundary + 2);
      if (
        integrity?.source_opening_sha256 !== sha256Text(sourceOpening)
        || integrity?.source_remainder_sha256 !== sha256Text(sourceRemainder)
        || integrity?.preservedBookRemainderSha256 !== sha256Text(emittedRemainder)
        || stored.body !== emittedRemainder
      ) {
        throw new SourceGapError(`BOOK_BODY_MODIFIED: ${source.contentKey}`);
      }
    };
    const pushEclipseSection = (id: string) => {
      const key = eclipseSectionKey(id);
      const stored = eclipseSection(id);
      if (!stored?.body) {
        flagOmittedSection(id, key);
        return null;
      }
      assertStoredEclipseSectionIntegrity(stored);
      try {
        pushPart(renderStoredBody(stored), [stored.contentKey, ...(stored.source_keys ?? [])]);
      } catch (error) {
      if (error instanceof SourceGapError && "publicationBlocked" in error) throw error;
        if (!(error instanceof SourceGapError)) throw error;
        flagOmittedSection(id, key);
        return null;
      }
      return stored;
    };
    let authoredBodyUsed = false;
    let suppressCycleAnchor = false;
    if (bookCell?.body) {
      pushPart(renderStoredBody(bookCell), [bookCell.contentKey, ...(bookCell.source_keys ?? [])]);
      authoredBodyUsed = true;
    } else if (isEclipse) {
      pushEclipseSection("opening");
      pushEclipseSection("nature");
      pushEclipseSection("mechanics");
      const bodyKey = `${eclipseSectionPrefix}/evergreen-body`;
      const eclipseBody = eclipseSection("evergreen-body");
      if (eclipseBody?.body) {
        if (!evergreenBookCell?.body) {
          throw new SourceGapError(`BOOK_BODY_MODIFIED: missing protected source ${evergreenBookCellKey}`);
        }
        assertProtectedEclipseBookBody(eclipseBody, evergreenBookCell);
        pushPart(renderStoredBody(eclipseBody), [
          eclipseBody.contentKey,
          evergreenBookCell.contentKey,
          ...(eclipseBody.source_keys ?? [])
        ]);
        authoredBodyUsed = true;
        suppressCycleAnchor = eclipseBody.suppress_cycle_anchor === true;
      } else if (evergreenBookCell?.body) {
        pushPart(renderStoredBody(evergreenBookCell), [evergreenBookCell.contentKey, ...(evergreenBookCell.source_keys ?? [])]);
        authoredBodyUsed = true;
        flagOmittedSection("evergreen-body", bodyKey, evergreenBookCell.contentKey);
      }
    } else if (evergreenBookCell?.body) {
      pushPart(renderStoredBody(evergreenBookCell), [evergreenBookCell.contentKey, ...(evergreenBookCell.source_keys ?? [])]);
      authoredBodyUsed = true;
    }
    if (!authoredBodyUsed) {
      const frame = hooks.get(`fallback-hook/lunation-horoscope/${which}`)?.body_you;
      if (!frame || !jurisdiction) throw new SourceGapError(`SOURCE_GAP: lunation horoscope ${which}/${risingSign} (house ${h})`);
      const houseFrame = fill(frame, { houseOrdinal: ordinal(h), jurisdiction });
      const opening = hooks.get(`fallback-hook/lunation-opening-situation/${h}`)?.body_you;
      pushPart(opening ? `${opening} ${houseFrame}` : houseFrame, [
        `fallback-hook/lunation-horoscope/${which}`,
        `fallback-vocab/house-jurisdiction/${h}`,
        opening ? `fallback-hook/lunation-opening-situation/${h}` : null
      ]);
    }
    if (kind === "eclipse-solar" && !bookCell) {
      const solarHouseLayerKey = `authored/lunation-eclipse-house-layer/solar/house-${h}`;
      const solarHouseLayer = card(solarHouseLayerKey);
      if (solarHouseLayer?.body) {
        pushPart(renderStoredBody(solarHouseLayer), [solarHouseLayer.contentKey, ...(solarHouseLayer.source_keys ?? [])]);
      } else {
        flagOmittedSection("eclipse-house-layer", solarHouseLayerKey);
      }
    }
    if ((kind === "full-moon" || kind === "eclipse-lunar") && !(isEclipse && bookCell) && !suppressCycleAnchor) {
      const anchor = hooks.get("fallback-hook/lunation-matching-new-moon-anchor/full")?.body_you;
      if (!anchor) throw new SourceGapError("SOURCE_GAP: missing Full Moon cycle anchor");
      try {
        pushPart(fill(anchor, matchingNewMoonSlots()), ["fallback-hook/lunation-matching-new-moon-anchor/full"]);
      } catch (error) {
      if (error instanceof SourceGapError && "publicationBlocked" in error) throw error;
        if (!(kind === "eclipse-lunar" && error instanceof SourceGapError)) throw error;
        flagOmittedSection("matching-new-moon-anchor", "fallback-hook/lunation-matching-new-moon-anchor/full");
      }
    } else if ((kind === "new-moon" || kind === "eclipse-solar") && !(isEclipse && bookCell)) {
      const anchor = hooks.get("fallback-hook/lunation-cycle-anchor/new")?.body_you;
      if (!anchor) throw new SourceGapError("SOURCE_GAP: missing New Moon cycle anchor");
      pushPart(anchor, ["fallback-hook/lunation-cycle-anchor/new"]);
    }
    // Per-rising cards use a compact, reviewed sign core. The full per-sign
    // section belongs to the Sky article and must never be copied into this card.
    // Sign packages use kind-qualified compact cores. The approved Aquarius
    // Full Moon calibration predates that namespace, so retain it as a
    // Full-Moon-only fallback until its kind-qualified replacement arrives.
    const signCompact = !authoredBodyUsed
      ? hooks.get(`fallback-hook/lunation-sign-compact/${which}-moon/${sign}`)?.body_you
        ?? (which === "full" ? hooks.get(`fallback-hook/lunation-sign-compact/${sign}`)?.body_you : null)
      : null;
    if (signCompact) pushPart(signCompact, [
      `fallback-hook/lunation-sign-compact/${which}-moon/${sign}`,
      which === "full" ? `fallback-hook/lunation-sign-compact/${sign}` : null
    ]);
    if (!authoredBodyUsed && which === "full" && sunHouse && sunHouse !== h && jurisdiction) {
      const sunJurisdiction = vocab.get(`fallback-vocab/house-jurisdiction/${sunHouse}`)?.body;
      if (sunJurisdiction) {
        const counterpoint = `The friction this week runs between your ${ordinal(sunHouse)} house of ${sunJurisdiction} and your ${ordinal(h)} house of ${jurisdiction}. The immediate demands on one side can compete with what is becoming undeniable on the other, so let the tension show you what needs to change.`;
        paras[paras.length - 1] = `${paras[paras.length - 1]} ${counterpoint}`;
        partSourceKeys[partSourceKeys.length - 1] = [
          ...new Set([
            ...(partSourceKeys[partSourceKeys.length - 1] ?? []),
            `fallback-vocab/house-jurisdiction/${sunHouse}`,
            `fallback-vocab/house-jurisdiction/${h}`,
            "resolver/engine-computed-full-moon-counterpoint"
          ])
        ];
      }
    }
    if ((!authoredBodyUsed || isEclipse || rulerRetrograde) && ruler && rulerHouse && ruler !== "sun" && ruler !== "moon") {
      const rulerHouseBody = hooks.get(`fallback-hook/lunation-ruler-house/${rulerHouse}`)?.body_you;
      if (rulerHouseBody) {
        const lunationLabel = isEclipse
          ? (which === "new" ? "Solar Eclipse" : "Lunar Eclipse")
          : (which === "new" ? "New Moon" : "Full Moon");
        const rulerTitle = title(ruler);
        let rulerParagraph = `${rulerTitle} rules this ${lunationLabel} from your ${ordinal(rulerHouse)} house, so ${rulerHouseBody.replace(/\.+$/u, "")}.`;
        if (rulerRetrograde) {
          const retroOverlay = hooks.get("fallback-hook/lunation-ruler-retro")?.body_you;
          if (!retroOverlay) {
            flagOmittedSection(
              "ruler-retrograde",
              "fallback-hook/lunation-ruler-retro"
            );
          } else {
            rulerParagraph += ` ${fill(retroOverlay, { rulerTitle })}`;
          }
        }
        pushPart(rulerParagraph, [
          `fallback-hook/lunation-ruler-house/${rulerHouse}`,
          rulerRetrograde ? "fallback-hook/lunation-ruler-retro" : null,
          "resolver/engine-computed-ruler-frame"
        ]);
      }
    }
    if (isEclipse && !bookCell) {
      pushEclipseSection("recommendation");
      pushEclipseSection("close");
    }
    const weekLayer = weekly && !authoredBodyUsed
      ? hooks.get("fallback-hook/lunation-week-layer")?.body_you
      : null;
    if (weekLayer) pushPart(weekLayer, ["fallback-hook/lunation-week-layer"]);
    // The former manifestations, moment, Release/Shift, Higher Path, intention,
    // and eclipse-note stack is intentionally retired on per-rising cards. A
    // dedicated reviewed closer may be added later; never synthesize one here.
    const label = isEclipse ? (which === "new" ? "Solar Eclipse" : "Lunar Eclipse") : (which === "new" ? "New Moon" : "Full Moon");
    const headline = isEclipse
      ? `${title(sign)} ${label} Horoscope`
      : bookCell?.headline || `${label} for ${title(risingSign)} Rising`;
    if (isEclipse && (partSourceKeys.length !== paras.length || partSourceKeys.some((keys) => keys.length === 0))) {
      throw new SourceGapError(`ECLIPSE_PROVENANCE_MISSING: ${kind}/${sign}/rising-${risingSign}/house-${h}`);
    }
    return {
      headline,
      body: paras.join("\n\n"),
      parts: paras,
      partSourceKeys: isEclipse ? partSourceKeys : undefined,
      templateKey: bookCell?.contentKey || "fallback-template/sky.lunation-horoscope",
      contentKey: bookCell?.contentKey,
      reviewFlags: reviewFlags.length > 0 ? reviewFlags : undefined
    };
  }

  // The You-page and weekly horoscope intentionally use different registers.
  // You-page event cards are date-keyed, per-rising Satori authored units:
  //   authored/satori-lunation/{YYYY-MM-DD}/{sign}-rising
  // The assembled blend remains the weekly product. Its use as a You-page
  // fallback is owner-pending, so callers must opt in explicitly.
  function renderLunationEventCard({
    eventDate,
    blendFallbackEnabled = false,
    ...blendFacts
  }: LunationEventCardFacts): TransitRenderResult {
    const normalizedEventDate = eventDate.trim().slice(0, 10);
    const risingKey = `${blendFacts.risingSign}-rising`;
    const satori = card(
      `authored/satori-lunation/${normalizedEventDate}/${risingKey}`
    );
    if (satori) return result(satori, "authored/satori-lunation-v1");
    if (blendFallbackEnabled) return renderLunationHoroscope({ eventDate, ...blendFacts });
    throw new SourceGapError(
      `SOURCE_GAP: no satori lunation card for ${normalizedEventDate}/${risingKey}`
    );
  }

  // ---- Daily At-a-Glance (Copy Batch A): engine-hidden headline + body driven by the
  // transiting Moon. Pass natal+aspect for the Moon's tightest applying aspect; pass house
  // (whole-sign house of the Moon) when no aspect is within orb. No astrology words render. ----
  const DAILY_GROUP: Record<string, string> = { conjunction: "conjunction", square: "square", opposition: "opposition", trine: "soft", sextile: "soft" };
  function renderDailyGlance({
    natal,
    aspect,
    house,
    dateKey,
    userId,
    previousVariantId,
    voice = "you",
    personSlots = {}
  }: DailyGlanceFacts): TransitRenderResult {
    const ownerWording = (row: HookRow | undefined) => row?.studio_owner_wording === true && row.review_status === 'approved';
    const renderFriendRow = (row: HookRow | undefined, contentKey: string) => {
      const raw = row?.body_they;
      if (!raw) return null;

      const ownerApprovedWording = ownerWording(row);
      try {
        return fillDailyGlancePersonSlots(raw, personSlots, { ownerApprovedWording });
      } catch (error) {
      if (error instanceof SourceGapError && "publicationBlocked" in error) throw error;
        throw new SourceGapError(
          `SOURCE_GAP: ${contentKey} friend voice slots ${error instanceof Error ? error.message : String(error)}`
        );
      }
    };

    const renderForVoice = ({
      headlineKey,
      bodyKey,
      contentKey
    }: {
      headlineKey: string;
      bodyKey: string;
      contentKey: string;
    }) => {
      if (voice === "they") {
        const headline = renderFriendRow(hooks.get(headlineKey), headlineKey);
        const body = renderFriendRow(hooks.get(bodyKey), bodyKey);
        return headline && body
          ? { headline, body, parts: [body], templateKey: "fallback-template/daily.glance", variantId: "primary-they" }
          : null;
      }

      const headline = hooks.get(headlineKey)?.body_you;
      const body = hooks.get(bodyKey)?.body_you;
      if (!headline || !body) return null;
      const selected = selectDailyGlanceVariantSet({
        variantSet: ownerWording(hooks.get(headlineKey)) || ownerWording(hooks.get(bodyKey))
          ? undefined : rowsFile.dailyGlanceVariants?.keys[contentKey],
        primary: { headline, body },
        dateKey,
        contentKey,
        userId,
        previousVariantId,
        allowUnreviewed
      });
      return {
        headline: selected.headline,
        body: selected.body,
        parts: [selected.body],
        templateKey: "fallback-template/daily.glance",
        variantId: selected.id
      };
    };

    if (natal && aspect) {
      const g = DAILY_GROUP[aspect] ?? aspect;
      const rendered = renderForVoice({
        headlineKey: `fallback-hook/daily-headline/${g}/${natal}`,
        bodyKey: `fallback-hook/daily-body/${g}/${natal}`,
        contentKey: `${g}/${natal}`
      });
      if (rendered) return rendered;
    }
    if (house) {
      const rendered = renderForVoice({
        headlineKey: `fallback-hook/daily-headline/house/${house}`,
        bodyKey: `fallback-hook/daily-body/house/${house}`,
        contentKey: `house/${house}`
      });
      if (rendered) return rendered;
    }
    throw new SourceGapError(`SOURCE_GAP: daily glance ${aspect ?? "no-aspect"}/${natal ?? house}`);
  }

  // ---- Do/Don't engine (TLDR-Remedial-DoDont-Spec): chart-specific lists assembled from
  // seeds. Do = sign seed + house seed + transiting counterweight. Don't = placement shadow
  // + transit friction + the aggravated natal aspect partner's shadow (when supplied). ----
  function renderDoDont({ planet, sign, house, transiting, weakPlanet, weakSign, moonSign, moonHouse, dayKey, voice = "you" }: { planet: string; sign: string; house?: number | null; transiting: string; weakPlanet?: string; weakSign?: string; moonSign?: string | null; moonHouse?: number | null; dayKey?: number | null; voice?: "you" | "they" }): { do: string[]; dont: string[]; templateKey: string } {
    const seed = (k: string) => vocabularyBodyForVoice(vocab.get(`fallback-vocab/${k}`), voice);
    const APPROVED = new Set(["approved", "approved_reuse", "reviewed"]);
    const moonSeed = (k: string) => { const r = vocab.get(`fallback-vocab/${k}`); return r && APPROVED.has(r.review_status ?? "") ? vocabularyBodyForVoice(r, voice) : null; };
    const day = Number.isFinite(dayKey ?? NaN) ? Math.abs(Math.trunc(dayKey as number)) : 0;
    const dos = [
      seed(`dodont-do/${planet}/${sign}`),
      house ? seed(`dodont-house/${house}`) : null,
      seed(`dodont-reward/${transiting}`),
    ].filter((x): x is string => Boolean(x));
    const donts = [
      seed(`dodont-shadow/${planet}/${sign}`),
      seed(`dodont-friction/${transiting}`),
      weakPlanet && weakSign ? seed(`dodont-shadow/${weakPlanet}/${weakSign}`) : seed(`dodont-friction/${planet}`),
    ].filter((x): x is string => Boolean(x));
    if (dos.length < 2 || donts.length < 2) throw new SourceGapError(`SOURCE_GAP: do/don't seeds for ${planet}/${sign} under ${transiting}`);
    // Moon day layer (owner design 2026-07-27): the pressed transit anchors the list, the
    // sky's Moon rotates a daily seed through it. Sign rows ship as drafts until approved.
    const mds = [
      moonSign ? moonSeed(`dodont-moon-do/${moonSign}`) : null,
      moonHouse ? seed(`dodont-house/${moonHouse}`) : null,
    ].filter((x): x is string => Boolean(x));
    const mdt = [moonSign ? moonSeed(`dodont-moon-dont/${moonSign}`) : null].filter((x): x is string => Boolean(x));
    const uniq = (a: string[]) => [...new Set(a)];
    const rot = (a: string[], n: number) => (a.length ? a.slice(n % a.length).concat(a.slice(0, n % a.length)) : a);
    const mDo = mds.length ? [mds[day % mds.length]] : [];
    const mDont = mdt.length ? [mdt[day % mdt.length]] : [];
    return {
      do: uniq([dos[0], ...mDo, ...rot(dos.slice(1), day)]).slice(0, 3),
      dont: uniq([donts[0], ...mDont, ...rot(donts.slice(1), day)]).slice(0, 3),
      templateKey: "fallback-template/daily.dodont",
    };
  }

  const renderer = { renderTransitHouse, renderTransitAspect, renderTransitLabel, renderTransitReturn, renderTransitRetro, renderCompat, renderSynastryAspect, renderSkySeason, renderSkyHoroscope, renderSkyLunation, renderSkyPlacement, renderSkyPlacementHouseCore, renderSkyAspectCard, renderCircleStory, renderPairDaily, formatCircleNames, renderCalendarPhase, renderVoidOfCourse, renderSeasonMarker, renderWeeklyMoon, renderBondTransit, renderLunationMacro, renderLunationHoroscope, renderLunationEventCard, renderDoDont, renderDailyGlance };
  return bindStudioVariableRenderer(renderer, ([authoredCards, templates, vocabularyRows, hookRows]: any[][]) => createTransitSynastryRenderer({ ...transitLib, authoredCards }, { ...templatesFile, templates }, { ...rowsFile, vocabularyRows, hookRows }, opts), [transitLib.authoredCards, templatesFile.templates, rowsFile.vocabularyRows, rowsFile.hookRows ?? []]) as typeof renderer;
}
