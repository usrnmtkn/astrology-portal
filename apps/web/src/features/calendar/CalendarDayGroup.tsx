import { CalendarPassageProse } from './CalendarPassageProse';
import { FormattedProse } from "../../components/FormattedProse";
import { ChevronRight } from "lucide-react";
import { useId, type ReactNode } from "react";
import { useSeasonArticle } from "../../components/SeasonArticleLink";
import { calendarReadingPreview } from "../../content/skySunSummaryExcerpt";
import type { LunarCalendarEvent } from "../../services/ephemeris";
import { AstroGlyph } from "./AstroGlyph";
import { CalendarKindTag } from "./CalendarKindTag";
import { type CalendarEventKind } from "./calendarKinds";

export type CalendarDayGroupRow = {
  id: string;
  kind: CalendarEventKind;
  glyph?: string;
  title: string;
  meta?: string;
  excerpt?: string;
  paragraphs?: string[];
  event?: LunarCalendarEvent;
};

export function CalendarDayGroup({
  dateKey,
  number,
  numberClass,
  weekday,
  isToday = false,
  isSelected = false,
  rows,
  paragraphs = [],
  prompt,
  journalAction,
  guidanceKey,
  onSelectDay,
  onOpenEvent
}: {
  dateKey: string;
  number: string;
  numberClass: string;
  weekday: string;
  isToday?: boolean;
  isSelected?: boolean;
  rows: CalendarDayGroupRow[];
  paragraphs?: string[];
  prompt?: string;
  journalAction?: ReactNode;
  guidanceKey?: string;
  onSelectDay: () => void;
  onOpenEvent: (event: LunarCalendarEvent) => void;
}) {
  return (
    <section
      className={`calendar-day-group${isSelected ? " is-selected" : ""}${isToday ? " is-today" : ""}`}
      id={`calendar-day-group-${dateKey}`}
    >
      <button
        aria-label={`${number} ${weekday}${isToday ? " · Today" : ""}`}
        className="calendar-day-group__header"
        onClick={onSelectDay}
        type="button"
      >
        <span aria-hidden="true" className={`lunar-calendar-day__number ${numberClass}`}>{number}</span>
        <span className="calendar-day-group__weekday">
          {weekday}
          {isToday ? <span> · Today</span> : null}
        </span>
        <ChevronRight size={12} aria-hidden="true" />
      </button>
      {rows.length > 0 ? (
        <div className="calendar-day-group__rows">
          {rows.map((row) => (
            <div className="calendar-day-group__block" key={row.id}>
              <button
                className="calendar-day-group__row"
                onClick={() => (
                  row.event ? onOpenEvent(row.event) : onSelectDay()
                )}
                type="button"
              >
                <CalendarKindTag event={row.event} glyph={row.glyph} kind={row.kind} />
                <span>{row.title}</span>
                {row.meta ? <small>{row.meta}</small> : <span />}
              </button>
              {row.excerpt ? <FormattedProse className="calendar-day-group__excerpt" text={row.excerpt} /> : null}
              {row.paragraphs?.map((paragraph, index) => (
                <FormattedProse key={`${row.id}-paragraph-${index}`} className="calendar-day-group__excerpt" text={paragraph} />
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {paragraphs.length > 0 || prompt ? (
        <div className="calendar-day-group__blurb" data-guidance-key={guidanceKey || undefined}>
          {paragraphs.map((paragraph) => (
            <CalendarPassageProse key={paragraph.slice(0, 48)} text={paragraph} />
          ))}
          {prompt ? <FormattedProse className="calendar-day-group__prompt" text={prompt} /> : null}
        </div>
      ) : null}
      {journalAction}
    </section>
  );
}

export function CalendarSeasonPill({
  sign,
  glyph,
  daysLeft,
  inHeader = false,
  ingress,
  onClick
}: {
  sign: string;
  glyph: string;
  daysLeft?: number | null;
  inHeader?: boolean;
  ingress?: { startsAt: string; timeZone: string };
  onClick: () => void;
}) {
  const article = useSeasonArticle(sign, ingress?.startsAt, ingress?.timeZone);
  // A dated ingress lead duplicates the calendar. Use the first prose
  // sentence after an introductory timing and rulership paragraph.
  const body = article?.body.trim() ?? "";
  const excerpt = body.match(/^The Sun enters \w+ on [^.!?]+[.!?]\s+\w+ is an? [^.!?]+ruled by [^.!?]+[.!?]\s+([^.!?]+[.!?])/u);
  const preview = calendarReadingPreview(excerpt?.[1] || body);
  const previewId = useId();
  const remaining = daysLeft != null && daysLeft > 0
    ? String(daysLeft) + (daysLeft === 1 ? " day left" : " days left")
    : null;
  const label = <>
    <AstroGlyph text={glyph} />
    <strong>{sign} season</strong>
    {remaining && <span>{remaining}</span>}
    <ChevronRight size={16} aria-hidden="true" />
  </>;
  if (article && preview) return (
    <a className="calendar-season-pill" href={article.href}
      aria-label={[sign + " season", remaining].filter(Boolean).join(" · ")} aria-describedby={previewId}>
      {label}
      <span className="calendar-season-preview" id={previewId}>{preview}</span>
    </a>
  );
  return (
    <button className={inHeader ? "calendar-header-season" : "calendar-season-pill"} onClick={onClick} type="button">
      {label}
    </button>
  );
}

export function CalendarDayGroupList({
  children,
  label
}: {
  children: ReactNode;
  label: string;
}) {
  return (
    <div className="calendar-day-groups" aria-label={label}>
      {children}
    </div>
  );
}
