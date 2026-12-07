import { hasBanned } from "../../src/astro-writing/validateCopy.mjs";
import type { GeneratedTransitReadingDraft } from "./transit-reading-generation.js";
import type { GeneratedReportJudgeFinding } from "./transit-reading-judge-rules.js";

export function weeklyPassageRepair(
  draft: GeneratedTransitReadingDraft,
  terms: string[],
  findings: GeneratedReportJudgeFinding[]
) {
  const containsTerm = (text: string) => terms.some(term => hasBanned(text.toLowerCase(), term));
  if (!terms.length || containsTerm(draft.summary) || containsTerm(draft.headline)) return null;
  const parts = draft.body.split(/(\r?\n[^\S\r\n]*\r?\n(?:[^\S\r\n]*\r?\n)*)/u);
  const positions = parts.flatMap((part, index) => index % 2 === 0 && containsTerm(part) ? [index] : []);
  if (positions.length !== 1) return null;

  const index = positions[0];
  const originalParagraph = parts[index];
  // A full-report finding cannot be handed to a writer limited to one paragraph.
  if (findings.some(finding => {
    const quote = finding.draftQuote?.trim();
    return !/^body\b/iu.test(finding.location) || !quote || !originalParagraph.includes(quote)
      || draft.body.indexOf(quote) !== draft.body.lastIndexOf(quote)
      || draft.summary.includes(quote) || draft.headline.includes(quote);
  })) return null;

  return {
    prompt: [
      "YOU WEEKLY: SINGLE-PARAGRAPH CORRECTION v1",
      "Return only the replacement text for the specified paragraph. Fix the diagnosed wording and supported review findings. Preserve its facts and meaning. Check the replacement for every listed term. Use one paragraph without a heading.",
      "This JSON identifies the paragraph and wording to repair.",
      JSON.stringify({ paragraphNumber: index / 2 + 1, forbiddenTerms: terms, originalParagraph })
    ].join("\n"),
    apply(value: Record<string, unknown>) {
      const replacement = value?.replacement;
      if (Object.keys(value ?? {}).length !== 1 || typeof replacement !== "string" || !replacement.trim() || /[\r\n]/u.test(replacement.trim())) {
        throw new Error("Weekly correction did not return one replacement paragraph.");
      }
      return parts.map((part, position) => position === index ? replacement.trim() : part).join("");
    }
  };
}
