let sentenceSegmenter: Intl.Segmenter | undefined;

/** Sky uses the first two sentences; the shared source remains complete.
 * Slice the original string at sentence boundaries, never by character
 * count, and keep shorter copy unchanged.
 */
export function skySunSummaryExcerpt(body: string): string {
  return openingSentences(body, 2);
}

export function openingSentences(body: string, limit: number): string {
  if (!body.trim() || typeof Intl.Segmenter !== "function") return body;
  sentenceSegmenter ??= new Intl.Segmenter("en", { granularity: "sentence" });
  let sentences = 0;
  let boundary = 0;
  for (const { segment, index } of sentenceSegmenter.segment(body)) {
    if (!segment.trim()) continue;
    if (sentences >= limit) {
      const head = body.slice(0, boundary);
      // Keep a Markdown link intact if its label spans a sentence boundary.
      if (head.lastIndexOf("[") <= head.lastIndexOf("]")) return body.slice(0, extendThroughOpenList(body, boundary)).trimEnd();
    }
    sentences += 1;
    boundary = index + segment.length;
  }
  return body;
}

/** The ellipsis belongs only to the card, never to the stored reading. */
export function calendarEventPreview(body: string) {
  const text = body.trim();
  const two = openingSentences(text, 2);
  const preview = two === text ? openingSentences(text, 1) : two;
  return preview === text ? text : preview.replace(/[.]+$/u, "") + "...";
}

/** Read the opening prose only. The linked reading keeps its headings and links. */
export function calendarReadingPreview(body: string): string {
  const prose = body.replace(/^#{1,6} .+$/gmu, "").replace(/\[([^\]\n]+)\]\([^\s)]+\)/gu, "$1")
    .replace(/\*\*|__/gu, "").replace(/\s+/gu, " ").trim();
  if (typeof Intl.Segmenter === "function") return skySunSummaryExcerpt(prose);
  return prose.split(/(?<=[.!?])\s+(?=[A-Z“‘])/u, 2).join(" ");
}

/** Sentence segmentation counts each list item on its own. Once the excerpt
 * has entered a list, keep the rest of that list instead of stopping mid-list.
 */
function extendThroughOpenList(body: string, boundary: number) {
  const head = body.slice(0, boundary);
  if (!/(?:^|\n)[ \t]*(?:[-+*]|\d+\.)[ \t]+[^\n]*\n?$/u.test(head)) return boundary;
  const rest = body.slice(boundary).match(/^(?:[ \t]*\n)?(?:[ \t]*(?:[-+*]|\d+\.)[ \t]+[^\n]*(?:\n|$))*/u);
  return boundary + (rest?.[0].length ?? 0);
}
