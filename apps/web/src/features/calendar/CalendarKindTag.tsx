import { PLANET_GLYPHS, SIGN_GLYPHS, aspectGlyph, normalizeGlyphKey } from "../../components/charts/chartAssets";
import type { LunarCalendarEvent } from "../../services/ephemeris";
import { AstroGlyph } from "./AstroGlyph";
import { calendarKindClass, calendarKindFromEvent, calendarKindLabel, type CalendarEventKind } from "./calendarKinds";
import { AspectBadge } from "../../components/charts/AspectBadge";

export function eventGlyphText(event: LunarCalendarEvent) {
  if (event.type === "lunation") {
    if (/new moon/i.test(event.title)) return "🌑";
    if (/full moon/i.test(event.title)) return "🌕";
    if (/first quarter/i.test(event.title)) return "◐";
    if (/last quarter/i.test(event.title)) return "◑";
  }
  if (event.eclipseType === "solar") return "◉";
  if (event.eclipseType === "lunar") return "◍";
  const planet = event.planet ? PLANET_GLYPHS[normalizeGlyphKey(event.planet)] : "";
  const sign = SIGN_GLYPHS[normalizeGlyphKey(event.toSign ?? event.sign ?? "")];
  if (event.type === "aspect" && event.aspect) {
    return aspectGlyph(event.aspect);
  }
  if (event.type === "ingress") {
    return `${planet}→${sign}`;
  }
  if (event.type === "station") {
    return `${planet}${event.direction === "direct" ? "D" : "Rx"}`;
  }
  return planet || sign || event.glyph;
}

export function monthChipGlyph(event: LunarCalendarEvent) {
  if (event.type === "aspect" && event.aspect) {
    const symbol = aspectGlyph(event.aspect);
    const [first, second] = event.planets?.map(name => PLANET_GLYPHS[normalizeGlyphKey(name)])
      ?? Array.from(event.glyph);
    return first && second ? `${first}${symbol}${second}` : symbol;
  }
  if (calendarKindFromEvent(event) === "key") return "⭐";
  if (event.type === "lunation") {
    return SIGN_GLYPHS[normalizeGlyphKey(event.sign ?? event.toSign ?? "")] || eventGlyphText(event);
  }
  if (event.type === "station") {
    return event.planet ? PLANET_GLYPHS[normalizeGlyphKey(event.planet)] : event.glyph;
  }
  return eventGlyphText(event);
}

export function monthChipText(event: LunarCalendarEvent) {
  if (event.type === "lunation") {
    if (/new moon/i.test(event.title)) return "New";
    if (/full moon/i.test(event.title)) return "Full";
    if (/first quarter/i.test(event.title)) return "First Quarter";
    if (/last quarter/i.test(event.title)) return "Last Quarter";
    return event.title.replace(/\s+Moon.*$/i, "");
  }
  if (event.type === "station") {
    const planet = event.planet ?? event.title.split(" ")[0] ?? "";
    return `${planet} ${event.direction === "direct" ? "direct" : "Rx"}`.trim();
  }
  if (event.type === "ingress") {
    return event.toSign ?? event.sign ?? "";
  }
  return "";
}

export function CalendarMonthChip({ event }: { event: LunarCalendarEvent }) {
  const kind = calendarKindFromEvent(event);
  const text = monthChipText(event);

  return (
    <span className={`calendar-month-chip ${calendarKindClass(kind)}`} title={event.title} data-aspect={event.aspect}>
      <AstroGlyph text={monthChipGlyph(event)} />
      {text ? <span className="calendar-month-chip__text">{text}</span> : null}
    </span>
  );
}

export function CalendarKindTag({
  kind,
  event,
  glyph
}: {
  kind: CalendarEventKind;
  event?: LunarCalendarEvent;
  glyph?: string;
}) {
  const text = glyph ?? (kind === "void" ? "VOC" : event ? eventGlyphText(event) : "");
  const moonEmoji = text === "🌑" || text === "🌕";

  if (event?.type === "aspect" && event.aspect) return <AspectBadge aspect={event.aspect} className={calendarKindClass(kind)} />;

  return (
    <span className={`${calendarKindClass(kind)}${moonEmoji ? " calendar-kind--bare" : ""}`}>
      {text ? <AstroGlyph text={text} size="14" /> : null}
    </span>
  );
}

export function CalendarKindLabel({ kind, event }: { kind: CalendarEventKind; event?: LunarCalendarEvent }) {
  return <span className="eyebrow calendar-kind-label">{calendarKindLabel(kind, event)}</span>;
}

export { calendarKindFromEvent };
