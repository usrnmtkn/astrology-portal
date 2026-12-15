import { FormattedParagraph, FormattedText } from '../../components/FormattedProse';

/** Keep the assembled preview and reader identical, including their calculated article links. */
function calendarPassageHref(href: string) {
  if (/^\?date=\d{4}-\d{2}-\d{2}#sky\/(?:placement\/[a-z]+\/[a-z]+|lunation\/\d{4}-\d{2}-\d{2}\/[a-z]+)$/u.test(href)) return `/${href}`;
  if (!href.startsWith("#calendar?")) return null;
  const query = new URLSearchParams(href.slice("#calendar?".length));
  if ([...query.keys()].length !== 4 || query.get("view") !== "day" || !query.get("timeZone")) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(query.get("date") ?? "") || !/^lunation-full-moon-[\dT:.Z-]+$/u.test(query.get("event") ?? "")) return null;
  return `/${href}`;
}

export function CalendarPassageProse({ text }: { text: string }) {
  return <>{text.split(/\n\s*\n/u).filter(Boolean).map((paragraph, index) => {
    const parts: Array<{ text: string; href?: string }> = [];
    let cursor = 0;
    // Only app-owned Calendar article routes are links. Arbitrary HTML/URLs stay plain text.
    for (const match of paragraph.matchAll(/\[([^\]\n]+)\]\(([^\s)]+)\)/gu)) {
      const href = calendarPassageHref(match[2]);
      if (!href) continue;
      if (match.index! > cursor) parts.push({ text: paragraph.slice(cursor, match.index) });
      parts.push({ text: match[1], href });
      cursor = match.index! + match[0].length;
    }
    if (cursor < paragraph.length) parts.push({ text: paragraph.slice(cursor) });
    return <FormattedParagraph key={index} parts={parts} renderPart={part => part.href
      ? <a className={part.href.startsWith("/#calendar?") ? "sky-daily-summary__link" : undefined} href={part.href}><FormattedText text={part.text} /></a> : null} />;
  })}</>;
}
