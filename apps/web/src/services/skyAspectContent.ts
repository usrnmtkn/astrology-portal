import { isContentRetired } from "../content/contentPublicationState.js";
import { withCalendarAspectRetrograde } from "./calendarAspectRetrogradeContent.js";
import { isReaderFacingCopy } from "../content/readerSafety.js";
import type { LiveGeneratedContent } from "./generatedContent";
import { skyAspectContentKey, skyAspectInstanceContentKey, slugContentPart } from "./generatedContentKeys.js";

const collectiveSkyAspectBodyOrder = [
  "sun",
  "moon",
  "mercury",
  "venus",
  "mars",
  "jupiter",
  "saturn",
  "uranus",
  "neptune",
  "pluto",
  "chiron",
  "lilith",
  "nodes"
];

const contentStudioExactBodyOrder = [
  "sun",
  "moon",
  "mercury",
  "venus",
  "mars",
  "jupiter",
  "saturn",
  "uranus",
  "neptune",
  "pluto",
  "chiron",
  "lilith"
];

const southNodeAspectForNorthNodeAspect: Record<string, string> = {
  conjunction: "opposition",
  sextile: "trine",
  square: "square",
  trine: "sextile",
  opposition: "conjunction"
};

function canonicalCollectiveSkyPoint(value: string) {
  const point = slugContentPart(value);
  return ["north-node", "south-node", "true-node", "node", "nodes", "lunar-nodes"].includes(point)
    ? "nodes"
    : point === "black-moon-lilith"
      ? "lilith"
      : point;
}

export function canonicalContentStudioExactSkyPoint(value: string) {
  const point = slugContentPart(value);
  return point === "true-node" ? "north-node" : point === "black-moon-lilith" ? "lilith" : point;
}

type ResolveSkyAspectContentOptions = {
  generatedContent: Map<string, LiveGeneratedContent>;
  first: string;
  second: string;
  aspect: string;
  firstSign: string;
  secondSign: string;
  firstMotion?: string | null;
  secondMotion?: string | null;
  targetDate?: string | null;
};

type SkyAspectContentKeyOptions = Omit<ResolveSkyAspectContentOptions, "generatedContent">;

type ExpectedSkyAspectFacts = {
  a: string;
  b: string;
  aspect: string;
  signA: string;
  signB: string;
  pairKey: string;
  pairSource: string;
};

function recordField(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function skyAspectBody(content: LiveGeneratedContent) {
  return content.body
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .join("\n\n");
}

function normalizedCollectiveSkyAspectFacts({
  first,
  second,
  aspect,
  firstSign,
  secondSign
}: Omit<ResolveSkyAspectContentOptions, "generatedContent" | "targetDate">): ExpectedSkyAspectFacts | null {
  const normalizedFirst = canonicalCollectiveSkyPoint(first);
  const normalizedSecond = canonicalCollectiveSkyPoint(second);
  const normalizedAspect = slugContentPart(aspect);
  const normalizedFirstSign = slugContentPart(firstSign);
  const normalizedSecondSign = slugContentPart(secondSign);
  const firstIndex = collectiveSkyAspectBodyOrder.indexOf(normalizedFirst);
  const secondIndex = collectiveSkyAspectBodyOrder.indexOf(normalizedSecond);

  if (
    firstIndex < 0
    || secondIndex < 0
    || firstIndex === secondIndex
    || !["conjunction", "sextile", "square", "trine", "quincunx", "opposition"].includes(normalizedAspect)
    || !normalizedFirstSign
    || !normalizedSecondSign
  ) {
    return null;
  }

  const [a, b, signA, signB] = firstIndex < secondIndex
    ? [normalizedFirst, normalizedSecond, normalizedFirstSign, normalizedSecondSign]
    : [normalizedSecond, normalizedFirst, normalizedSecondSign, normalizedFirstSign];

  return {
    a,
    b,
    aspect: normalizedAspect,
    signA,
    signB,
    pairKey: `${a}-${b}`,
    pairSource: `data/pairs/${a}-${b}.json`
  };
}

function normalizedContentStudioExactSkyAspectFacts({
  first,
  second,
  aspect,
  firstSign,
  secondSign
}: Omit<ResolveSkyAspectContentOptions, "generatedContent" | "targetDate">): ExpectedSkyAspectFacts | null {
  const normalizedFirst = canonicalContentStudioExactSkyPoint(first);
  const normalizedSecond = canonicalContentStudioExactSkyPoint(second);
  const normalizedAspect = slugContentPart(aspect);
  const normalizedFirstSign = slugContentPart(firstSign);
  const normalizedSecondSign = slugContentPart(secondSign);
  const nodePoles = new Set(["north-node", "south-node"]);
  const firstIsNode = nodePoles.has(normalizedFirst);
  const secondIsNode = nodePoles.has(normalizedSecond);
  const firstIndex = contentStudioExactBodyOrder.indexOf(normalizedFirst);
  const secondIndex = contentStudioExactBodyOrder.indexOf(normalizedSecond);

  if (
    // Equal indices cover self-contacts and node-only pairs (both -1).
    firstIndex === secondIndex
    || (!firstIsNode && firstIndex < 0)
    || (!secondIsNode && secondIndex < 0)
    || !["conjunction", "sextile", "square", "trine", "quincunx", "opposition"].includes(normalizedAspect)
  ) {
    return null;
  }

  let a = normalizedFirst;
  let b = normalizedSecond;
  let signA = normalizedFirstSign;
  let signB = normalizedSecondSign;

  // Published exact-aspect Content Studio rows have always put the node first.
  // Preserve that key shape so North Node rows do not migrate, while keeping
  // North and South Node as distinct editable identities.
  if (secondIsNode || (!firstIsNode && firstIndex > secondIndex)) {
    [a, b, signA, signB] = [normalizedSecond, normalizedFirst, normalizedSecondSign, normalizedFirstSign];
  }

  return {
    a,
    b,
    aspect: normalizedAspect,
    signA,
    signB,
    pairKey: `${a}-${b}`,
    pairSource: `data/pairs/${a}-${b}.json`
  };
}

export function skyAspectReaderCopyPassesBoundary(body: string) {
  const containsMechanics = /\b(?:orb|degrees?)\b|°/i.test(body);
  const containsDate = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?\b|\b20\d{2}\b|\b\d{4}-\d{2}-\d{2}\b/i.test(body);
  const containsInternalMetadata = /\b(?:provenance|linter|lint score|editorial status|draft status|review queue)\b/i.test(body);
  return Boolean(body && isReaderFacingCopy(body) && !containsMechanics && !containsDate && !containsInternalMetadata);
}

function generatedSkyAspectCardPassesBoundary(
  content: LiveGeneratedContent,
  expected: ExpectedSkyAspectFacts
) {
  const source = content.sourceSnapshot ?? {};
  const lint = recordField(source.skyAspectVoiceLint);
  const approval = recordField(source.studioOwnerApproval);
  const ownerFinal = approval?.action === "publish-owner-content" && approval.contentKey === content.contentKey
    && typeof approval.bodyHash === "string";
  const facts = recordField(source.cardFacts);
  const body = skyAspectBody(content);
  return Boolean(
    Boolean(body.trim()) && (ownerFinal || skyAspectReaderCopyPassesBoundary(body))
    && (ownerFinal || (lint?.score === 3
    && lint?.fails === 0
    && (content.judgeScore === 3 || (recordField(source.studioWritingCheck)?.reviewPolicy === "owner-final-v1"
      && recordField(source.studioWritingCheck)?.contentKey === content.contentKey))))
    && content.status === "LIVE"
    && content.judgeGate === "human-review"
    && (source.pairSource === expected.pairSource
      || (source.pairSource === `content-studio/source/sky-aspect-pair/${expected.pairKey}`
        && typeof recordField(source.studioPairSourceRevision)?.bodyHash === "string"
        && typeof recordField(source.studioPairSourceRevision)?.id === "string") || (
      (ownerFinal || (recordField(source.studioWritingCheck)?.contentKey === content.contentKey
      && typeof recordField(source.studioWritingCheck)?.bodyHash === "string"))
      && (source.pairSource === "content-studio/manual" || (typeof source.pairSource === "string" && source.pairSource.startsWith("content-studio/source/sky-aspect-pair/")))
    ))
    && source.pairKey === expected.pairKey
    && facts?.a === expected.a
    && facts?.b === expected.b
    && facts?.aspect === expected.aspect
    && facts?.signA === expected.signA
    && facts?.signB === expected.signB
  );
}

function skyAspectContentKeysFromExpected(expected: ExpectedSkyAspectFacts, targetDate?: string | null) {
  const evergreenKey = skyAspectInstanceContentKey(expected.a, expected.aspect, expected.b, {
    firstSign: expected.signA,
    secondSign: expected.signB
  });
  const datedKey = targetDate
    ? skyAspectInstanceContentKey(expected.a, expected.aspect, expected.b, {
        firstSign: expected.signA,
        secondSign: expected.signB,
        targetDate
      })
    : "";

  return [evergreenKey, datedKey, skyAspectContentKey(expected.a, expected.aspect, expected.b)].filter(Boolean);
}

function signedStudioAspectKey(expected: ExpectedSkyAspectFacts) {
  return `sky.aspect.${expected.a}.${expected.aspect}.${expected.b}.${expected.signA}.${expected.signB}`;
}

export function isSkyAspectRetired(first: string, aspect: string, second: string) {
  const a = canonicalContentStudioExactSkyPoint(first);
  const b = canonicalContentStudioExactSkyPoint(second);
  const relation = slugContentPart(aspect);
  return isContentRetired(`sky.aspect.${a}.${relation}.${b}`) || isContentRetired(`sky.aspect.${b}.${relation}.${a}`);
}

export function contentStudioExactSkyAspectKeys(first: string, aspect: string, second: string) {
  const expected = normalizedContentStudioExactSkyAspectFacts({
    first,
    second,
    aspect,
    firstSign: "",
    secondSign: ""
  });
  if (!expected) return [];
  const keys = [`sky.aspect.${expected.a}.${expected.aspect}.${expected.b}`];
  if (expected.a === "north-node") {
    const southAspect = southNodeAspectForNorthNodeAspect[expected.aspect];
    if (southAspect) keys.push(`sky.aspect.south-node.${southAspect}.${expected.b}`);
  }
  return keys;
}

export function contentStudioExactRow(
  generatedContent: Map<string, LiveGeneratedContent>,
  expected: Pick<ExpectedSkyAspectFacts, "a" | "b" | "aspect">
) {
  const contentKey = `sky.aspect.${expected.a}.${expected.aspect}.${expected.b}`;
  const content = generatedContent.get(contentKey);
  const source = content?.sourceSnapshot ?? {};
  const identity = recordField(source.exactSkyAspectIdentity);
  const body = content ? skyAspectBody(content) : "";

  if (
    !content
    || source.contentStudioExactAspect !== true
    || identity?.a !== expected.a
    || identity?.b !== expected.b
    || identity?.aspect !== expected.aspect
    || !body
    || !isReaderFacingCopy(body)
  ) {
    return null;
  }

  return { body, content };
}

export function resolveSkyAspectContentStudioExact(options: ResolveSkyAspectContentOptions) {
  // Exact Studio passages describe the planet pair and aspect, independently
  // of signs. Sign-specific generated cards still require both verified signs.
  const expected = normalizedContentStudioExactSkyAspectFacts(options);
  if (!expected) return null;

  const baseline = contentStudioExactRow(options.generatedContent, expected);
  const selected = baseline ? withCalendarAspectRetrograde(baseline.content, options) : null;
  const primary = baseline && selected ? { body: selected === baseline.content ? baseline.body : selected.body, content: selected } : null;
  if (!primary) return null;

  if (expected.a === "north-node") {
    const southAspect = southNodeAspectForNorthNodeAspect[expected.aspect];
    const south = southAspect
      ? contentStudioExactRow(options.generatedContent, {
          a: "south-node",
          b: expected.b,
          aspect: southAspect
        })
      : null;

    if (south) {
      const southContent = withCalendarAspectRetrograde(south.content, {
        first: "south-node", second: expected.b,
        secondMotion: canonicalContentStudioExactSkyPoint(options.first) === expected.b ? options.firstMotion : options.secondMotion
      });
      const southBody = southContent === south.content ? south.body : southContent.body;
      if (primary.body === southBody) return primary;
      return {
        body: [
          `North Node (${expected.aspect}): ${primary.body}`,
          `South Node (${southAspect}): ${southBody}`
        ].join("\n\n"),
        content: primary.content
      };
    }
  }

  return primary;
}

// Calendar proposals retain the composed card's exact sign identity. These
// keys are deliberately separate from the sign-independent exact-aspect keys.
export function calendarAspectPublicationKeys(options: SkyAspectContentKeyOptions) {
  const [a, b, aspect, signA, signB] = [options.first, options.second, options.aspect, options.firstSign, options.secondSign].map(slugContentPart);
  if (!a || !b || !aspect || !signA || !signB) return [];
  return [`sky-card/${a}/${signA}/${aspect}/${b}/${signB}`, `sky-card/${b}/${signB}/${aspect}/${a}/${signA}`];
}

export function skyAspectGeneratedContentKeys(options: SkyAspectContentKeyOptions) {
  const expected = normalizedCollectiveSkyAspectFacts(options);
  const studioExpected = normalizedContentStudioExactSkyAspectFacts(options);
  const keys = expected ? skyAspectContentKeysFromExpected(expected, options.targetDate) : [];
  if (expected?.signA && expected.signB) keys.push(signedStudioAspectKey(expected));

  if (studioExpected) {
    if (studioExpected.signA && studioExpected.signB) keys.push(signedStudioAspectKey(studioExpected));
    keys.push(`sky.aspect.${studioExpected.a}.${studioExpected.aspect}.${studioExpected.b}`);

    if (studioExpected.a === "north-node") {
      const southAspect = southNodeAspectForNorthNodeAspect[studioExpected.aspect];
      if (southAspect) keys.push(`sky.aspect.south-node.${southAspect}.${studioExpected.b}`);
    }
  }

  return Array.from(new Set(keys));
}

export function resolveSkyAspectGeneratedContent(options: ResolveSkyAspectContentOptions) {
  const expected = normalizedCollectiveSkyAspectFacts(options);

  if (!expected) {
    return null;
  }

  // New manual five-value drafts retain a named node pole. Older generated
  // cards use the shared "nodes" identity; keep that lookup as the fallback.
  const exact = normalizedContentStudioExactSkyAspectFacts(options);
  for (const identity of [exact, expected]) {
    const exactContent = identity ? options.generatedContent.get(signedStudioAspectKey(identity)) : null;
    if (identity && exactContent && generatedSkyAspectCardPassesBoundary(exactContent, identity)) {
      const selected = withCalendarAspectRetrograde(exactContent, options);
      return { body: selected === exactContent ? skyAspectBody(exactContent) : selected.body, content: selected, pairSource: identity.pairSource };
    }
  }
  const content = skyAspectContentKeysFromExpected(expected, options.targetDate)
    .map((key) => options.generatedContent.get(key))
    .find((candidate): candidate is LiveGeneratedContent => Boolean(
      candidate && generatedSkyAspectCardPassesBoundary(candidate, expected)
    ));

  if (!content) {
    return null;
  }

  const selected = withCalendarAspectRetrograde(content, options);
  return {
    body: selected === content ? skyAspectBody(content) : selected.body,
    content: selected,
    pairSource: expected.pairSource
  };
}

// Manual signed passages use the same publication and factual boundary as
// generated cards, but occupy the authored exact slot in both public readers.
export function resolveSkyAspectOwnerAuthoredSigned(options: ResolveSkyAspectContentOptions) {
  const resolved = resolveSkyAspectGeneratedContent(options);
  return resolved?.content.sourceSnapshot?.contentType === "owner-authored-sky-aspect"
    && !isContentRetired(resolved.content.contentKey) ? resolved : null;
}
