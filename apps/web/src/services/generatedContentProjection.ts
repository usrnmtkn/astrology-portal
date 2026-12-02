import type { GeneratedContentPreviewMode, GeneratedContentRow, LiveGeneratedContent } from "./generatedContent";
import { fromRow, isReaderServableGeneratedContent } from "./generatedContentRendering";
import { publicationAllowsContent } from "../content/contentPublicationState";
import { isEmergencyFloorContentKey, isGeneratedContentReaderBoundaryAllowed, isReaderServableGeneratedContentRow } from "../content/generatedContentEligibility";
import { generatedContentAliases } from "./generatedContentKeys";

export const generatedContentPreviewModeStorageKey = "tldrastro:generatedContentPreviewMode";

function isLocalGeneratedContentPreviewHost() {
  if (typeof window === "undefined") {
    return false;
  }

  return ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname);
}

export function readGeneratedContentPreviewMode(): GeneratedContentPreviewMode {
  if (!isLocalGeneratedContentPreviewHost()) {
    return "normal";
  }

  try {
    const override = new URL(window.location.href).searchParams.get("contentPreview");

    if (override === "normal") {
      window.localStorage.removeItem(generatedContentPreviewModeStorageKey);
      return "normal";
    }

    if (override === "emergency-floor" || override === "hide-emergency-floor") {
      window.localStorage.setItem(generatedContentPreviewModeStorageKey, override);
      return override;
    }
  } catch {
    // Fall through to the stored preview mode.
  }

  try {
    const value = window.localStorage.getItem(generatedContentPreviewModeStorageKey);

    if (value === "emergency-floor" || value === "hide-emergency-floor") {
      return value;
    }
  } catch {
    return "normal";
  }

  return "normal";
}

function shouldReplaceAlias(alias: string, current: LiveGeneratedContent, next: LiveGeneratedContent) {
  if (current.contentKey === alias) {
    return false;
  }

  if (next.contentKey === alias) {
    return true;
  }

  if (alias.startsWith("sky-retrograde-")) {
    const currentDate = current.targetDate ?? "";
    const nextDate = next.targetDate ?? "";

    if (nextDate !== currentDate) {
      return nextDate > currentDate;
    }
  }

  return false;
}

function isEmergencyFloorGeneratedRow(row: Pick<GeneratedContentRow, "content_key" | "event_type" | "block_type" | "source_snapshot">) {
  const sourceSnapshot = row.source_snapshot && typeof row.source_snapshot === "object"
    ? row.source_snapshot as Record<string, unknown>
    : null;

  return sourceSnapshot?.servingFloor === true
    || sourceSnapshot?.emergencyFloor === true
    || isEmergencyFloorContentKey(row.content_key)
    || row.event_type === "fallback-hook"
    || row.event_type === "vocabulary"
    || row.block_type === "fallback_template";
}

export function generatedContentMapFromRows(
  rows: GeneratedContentRow[],
  previewMode: GeneratedContentPreviewMode = readGeneratedContentPreviewMode()
) {
  const byKey = new Map<string, LiveGeneratedContent>();

  for (const row of rows) {
    // Snapshot loading must apply the same serving filter as the live database query.
    if ((row.content_key.startsWith("cms/sky-daily-summary/")
      || row.content_key.startsWith("cms/sky-debility/")
      || row.content_key.startsWith("cms/natal-insight/"))
      && (row.status !== "LIVE" || row.lane !== "serving" || row.review_state)) continue;
    if (!publicationAllowsContent(row.content_key, row.id, row.updated_at, row.target_date)) continue;
    if (!isGeneratedContentReaderBoundaryAllowed(row)) {
      continue;
    }

    if (!isReaderServableGeneratedContentRow(row)) {
      continue;
    }

    const emergencyFloorRow = isEmergencyFloorGeneratedRow(row);

    const compatibilityPlanetCardRow = row.event_type === "friends.compatibility.planet-card";

    if (previewMode === "emergency-floor" && !emergencyFloorRow && !compatibilityPlanetCardRow) {
      continue;
    }

    if (previewMode === "hide-emergency-floor" && emergencyFloorRow) {
      continue;
    }

    const content = fromRow(row);

    if (!isReaderServableGeneratedContent(content)) {
      continue;
    }

    const existingForExactKey = byKey.get(row.content_key);

    if (!existingForExactKey || existingForExactKey.contentKey !== row.content_key) {
      byKey.set(row.content_key, content);
    }

    const aliases = generatedContentAliases(row);

    for (const alias of aliases) {
      const existing = byKey.get(alias);

      if (!existing || shouldReplaceAlias(alias, existing, content)) {
        byKey.set(alias, content);
      }
    }
  }

  return byKey;
}
