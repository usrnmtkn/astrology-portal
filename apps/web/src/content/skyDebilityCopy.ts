import type { CmsGeneratedContentMap } from "./cmsSurfaceOverrides";
import { contentPublication, publicationAllowsContent, publicationRestoresBaseline } from "./contentPublicationState.js";
import { skyDebilityField, skyDebilityFields } from "./skyDebilityCatalog.js";
import { assembleSkyDebilityCopy } from "./skyDebilityAssembly.js";
import type { TraditionalSkyDebilities } from "../services/planetSignDignity.mjs";
import { skyDebilityInterpretationKey } from "./skyDebilityInterpretation.js";
import type { SkyDebilityDisplayPosition } from "./skyDebilityPresentation";
export { skyDebilitySlots } from "./skyDebilityAssembly.js";

// Planet topics are the same in every sign. Combination readings and the
// earlier phrase bank remain available to Studio only.
export const skyPlanetTopics: Record<string, string> = {
  Sun: "Identity, vitality & purpose",
  Moon: "Feelings, care & belonging",
  Mercury: "Thinking & communication",
  Venus: "Love, beauty, money & values",
  Mars: "Desire, action & conflict",
  Jupiter: "Growth, belief & opportunity",
  Saturn: "Time, limits & commitments"
};

export const skyDignitySummary = {
  title: "What may take more effort",
  helpTitle: "What is dignity?",
  introduction: "Dignity describes how easily a planet can express its qualities in a particular sign.",
  groups: [
    {
      condition: "detriment",
      label: "In detriment",
      description: "A planet feels at home in a sign it rules. In the opposite sign, it’s in detriment. We may need a different approach to something that usually comes naturally."
    },
    {
      condition: "fall",
      label: "In fall",
      description: "A planet is exalted in the sign that brings out its strengths. In the opposite sign, it’s in fall. Those strengths can be harder to draw on when we need them."
    }
  ]
} as const;

export function skyDebilityContentKeys() { return skyDebilityFields.map(field => field.key); }
export function skyDebilityDefinition(content?: CmsGeneratedContentMap) {
  const override = savedOverride(content, "cms/sky-debility/dignityDefinition");
  return override === undefined ? skyDignitySummary : override;
}

function savedCopy(content: CmsGeneratedContentMap | undefined, key: string) {
  const override = savedOverride(content, key);
  return override === undefined ? skyDebilityField(key)?.body : override;
}

// Undefined selects the caller’s baseline. Null means the publication is unavailable.
function savedOverride(content: CmsGeneratedContentMap | undefined, key: string) {
  const publication = contentPublication(key);
  const row = content?.get(key);
  if (publication && publicationRestoresBaseline(publication)) return undefined;
  if (publication?.state === "retired") return null;
  if (publication) {
    // Never substitute bundled wording for a missing, retired or stale published
    // revision. The shared loader owns last-known-good recovery.
    return row && publicationAllowsContent(key, row.id, row.updatedAt)
      && (!row.status || row.status === "LIVE") ? row.body : null;
  }
  if (row && (!row.status || row.status === "LIVE") && publicationAllowsContent(key, row.id, row.updatedAt)) return row.body;
  return undefined;
}
export function resolveSkyDebilityCopy(content: CmsGeneratedContentMap | undefined, snapshot: TraditionalSkyDebilities, positions: readonly SkyDebilityDisplayPosition[] = []) {
  const key = skyDebilityInterpretationKey(positions);
  if (key) {
    const publication = contentPublication(key);
    const row = content?.get(key);
    if (!(publication && publicationRestoresBaseline(publication)) && (publication || row?.status === "LIVE")) {
      // A published exact reading is indivisible. Missing/stale/retired copy
      // must never bring back the old paragraph or another combination's text.
      if (publication?.state === "retired" || !row || row.status !== "LIVE"
        || !publicationAllowsContent(key, row.id, row.updatedAt)) {
        return { ...assembleSkyDebilityCopy(snapshot), visible: false, hiddenReason: "unavailable-published-interpretation", interpretationKey: key };
      }
      return assembleSkyDebilityCopy(snapshot, undefined, { contentKey: key, headline: row.headline, body: row.body });
    }
  }
  return assembleSkyDebilityCopy(snapshot, key => savedCopy(content, key));
}
