import { openingSentences } from "./skySunSummaryExcerpt";

export type TransitCardContact = {
  planet: string;
  sign?: string;
  aspectWord: string;
  natal: string;
  untilDate?: string;
};

const ongoingVerbs: Record<string, string> = {
  conjunct: "sitting right on", opposite: "opposing", trine: "trining", sextile: "sextiling", square: "squaring"
};

/** A preview only. Keep the source passage, including its dates, intact in the article. */
export function personalTransitCardCopy(contact: TransitCardContact, headline: string, body: string, owner: "your" | "their" = "your") {
  const { planet, aspectWord, natal, untilDate } = contact;
  const plain = `${planet} ${aspectWord} ${owner} ${natal}`;
  const full = `${planet} ${aspectWord} ${owner} natal ${natal}`;
  const label = headline.trim().toLowerCase().replace(/\bconjunction\b/u, "conjunct").replace(/\bopposition\b/u, "opposite");
  const signed = contact.sign ? `${planet} in ${contact.sign}` : planet;
  const technical = [plain, full, `${signed} ${aspectWord} ${owner} natal ${natal}`].some(name => name.toLowerCase() === label);
  const title = technical ? "" : headline.trim();
  let text = body.trim();

  // Match only known chart labels for this exact contact and window.
  // A date in an observation or a different transit belongs to the reading.
  if (untilDate) {
    const prefixes = [plain, full].flatMap(name => [
      `Through ${untilDate}, ${name}. `, `Through ${untilDate}, the ${name}. `,
      `With transiting ${name} through ${untilDate}, `, `With the transiting ${name} through ${untilDate}, `
    ]);
    const verb = ongoingVerbs[aspectWord];
    if (verb) {
      for (const source of new Set([planet, signed])) {
        const clause = `${source} is ${verb} ${owner} natal ${natal}. `;
        prefixes.push(`Until ${untilDate}, ${clause}`, `Until ${untilDate}, the ${clause}`);
      }
    }
    if (aspectWord === "opposite") {
      prefixes.push(`With transiting ${planet} opposition ${owner} natal ${natal} through ${untilDate}, `,
        `With the transiting ${planet} opposition ${owner} natal ${natal} through ${untilDate}, `);
    }
    const lower = text.toLowerCase();
    const prefix = prefixes.find(value => lower.startsWith(value.toLowerCase()));
    if (prefix && text.slice(prefix.length).trim()) {
      text = text.slice(prefix.length).trimStart();
      text = text[0].toUpperCase() + text.slice(1);
    }
  }
  const first = openingSentences(text, 1);
  const opening = text.split(/\n\s*\n/u, 1)[0];
  // Give an existing, complete thought the headline position when the source
  // has only a chart label. Never invent a headline or split rich text.
  if (!title && first && first !== text && first.length <= 96 && /[.!?]$/u.test(first)
    && !/^(?:Through |Until |With (?:the )?transiting )|[;*_[\]{}]/iu.test(first)) {
    return { title: first, preview: openingSentences(text.slice(first.length).trimStart(), 1) };
  }
  // The first paragraph can supply an explanation as well as an observation.
  // Stop at sentence boundaries, never at a character or line limit.
  return { title, preview: openingSentences(opening, 2) };
}
