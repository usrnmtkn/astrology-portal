import type { PlacementDignity } from "./PlacementRows";
import type { PlanetPosition } from "../../types";
import { normalizeSkyBodyName } from "../../astrologyConfig";
import { planetSignDignity, type EssentialDignity } from "../../services/planetSignDignity.mjs";
import { natalCardTagline } from "../../services/natalPlacementTaglines";
import { fallbackV3DignityGlossary, fallbackV3DignityLine, fallbackV3PlacementSentence } from "../../content/fallbackArchitectureV3Runtime";
import { isReaderFacingCopy } from "../../content/readerSafety";
import { cmsSurfaceKeys, resolveCmsSurfaceOverride, type CmsGeneratedContentMap } from "../../content/cmsSurfaceOverrides";

type PlacementDescriptionContext = "self" | "person" | "chart" | "composite";
type PlacementMicrocopyLayer = "authored" | "fallback";

type NormalizedPlacementMicrocopySection = {
  slot: "description" | "dignity";
  required: boolean;
  layer: PlacementMicrocopyLayer;
  tier: string;
  sourceKeys: string[];
  body: string;
};

function namedPlacementDescription(_planet: string, _ownerName: string) {
  return "";
}

const dignityLabelParts: Record<EssentialDignity, { adjective: string; name: string; tone: PlacementDignity["tone"] }> = {
  domicile: { adjective: "Natural", name: "Domicile", tone: "good" },
  exaltation: { adjective: "Empowered", name: "Exaltation", tone: "good" },
  detriment: { adjective: "Constrained", name: "Detriment", tone: "weak" },
  fall: { adjective: "Weakened", name: "Fall", tone: "weak" }
};


function normalizePlacementMicrocopySection(
  slot: NormalizedPlacementMicrocopySection["slot"],
  body: string,
  sourceKeys: string[],
  required = false
): NormalizedPlacementMicrocopySection | null {
  const copy = body.trim();

  if (!isReaderFacingCopy(copy)) {
    return null;
  }

  return {
    slot,
    required,
    layer: "fallback",
    tier: "source-based-local-placement-microcopy",
    sourceKeys,
    body: copy
  };
}

function placementDignityFromValue(dignity: EssentialDignity, planet: string, voice: "you" | "they" | "sky"): PlacementDignity {
  const labelParts = dignityLabelParts[dignity];
  const glossaryDescription = fallbackV3DignityGlossary(dignity);
  const specificDescription = fallbackV3DignityLine(dignity, planet, voice);
  const description = [glossaryDescription, specificDescription]
    .filter(isReaderFacingCopy)
    .join(" ");

  return {
    dignity,
    label: `${labelParts.adjective} · ${labelParts.name}`,
    tone: labelParts.tone,
    description,
    glossaryDescription,
    specificDescription
  };
}

export function dignitiesFor(planet: string, sign: string, voice: "you" | "they" | "sky" = "you"): PlacementDignity[] {
  return planetSignDignity(planet, sign).dignities.map((value) => placementDignityFromValue(value, planet, voice));
}

export function dignityFor(planet: string, sign: string, voice: "you" | "they" | "sky" = "you"): PlacementDignity | null {
  return dignitiesFor(planet, sign, voice)[0] ?? null;
}

export function placementDignity(position: PlanetPosition, voice: "you" | "they" | "sky" = "you") {
  return dignityFor(position.planet, position.sign, voice);
}

// Friend/event placement description: approved third-person ("they") placement
// sentence from the v3 source. Ascendant and Midheaven are covered in 23c;
// Descendant and IC stay empty until their rows are supplied. Never substitutes copy.
export function friendPlacementDescription(planet: string, sign: string, generatedContent?: CmsGeneratedContentMap) {
  const override = resolveCmsSurfaceOverride(
    generatedContent,
    cmsSurfaceKeys.placementRow(planet),
    { planet, sign, voice: "they" }
  );
  const body = override?.body ?? fallbackV3PlacementSentence(planet, sign, "they");

  return isReaderFacingCopy(body) ? body : "";
}

export function natalPlacementDescription(
  planet: string,
  context: PlacementDescriptionContext = "self",
  ownerName?: string,
  generatedContent?: CmsGeneratedContentMap,
  sign = ""
) {
  const sourceKeys = [`placement.description.${context}.${normalizeSkyBodyName(planet).toLowerCase().replace(/\s+/g, "-")}`];
  const override = resolveCmsSurfaceOverride(
    generatedContent,
    cmsSurfaceKeys.placementRow(planet),
    { planet, sign, voice: context === "self" ? "you" : "they", ownerName: ownerName ?? "" }
  );
  if (override?.unavailable) return "";
  let body = override?.body ?? "";

  if (!body && context === "person" && ownerName?.trim()) {
    body = namedPlacementDescription(planet, ownerName);
  } else if (!body && (context === "chart" || context === "composite")) {
    body = "";
  } else if (!body) {
    body = natalCardTagline(planet);
  }

  return normalizePlacementMicrocopySection("description", body, sourceKeys, false)?.body ?? "";
}
