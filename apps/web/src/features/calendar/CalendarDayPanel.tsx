import { CalendarPassageProse } from './CalendarPassageProse';
import { ReaderPassageEditLink } from '../../components/ReaderPassageEditLink';
import { useId, useState, type ReactNode } from "react";
import { useMinimumLoading } from "../../hooks/useMinimumLoading";
import { useSkeletonGeometry } from "../../hooks/useSkeletonGeometry";
import { LoadingStatus, SkeletonBar, SkeletonText } from "../../components/CardSkeleton";
import { StoicCardSkeleton, SeasonTransitRowSkeleton } from "./CalendarDaySkeleton";
import { FormattedProse } from "../../components/FormattedProse";
import { ChevronRight } from "lucide-react";
import type { SummaryPart } from "../../content/skyDailySummary";
import type { LunarCalendarEvent } from "../../services/ephemeris";
import type { SkySnapshot } from "../../types";
import {
  CalendarMoodStar,
  calendarMoodOf,
  checkInSubtitle,
  checkInTitle,
  socialWordOf,
  type CalendarCheckInEntry
} from "./CalendarCheckIn";
import { CalendarKindLabel, CalendarKindTag } from "./CalendarKindTag";
import { CalendarSlideout } from "./CalendarSlideout";
import { CalendarSummaryText } from "./CalendarSummaryText";
import { CalendarActivityGuidance } from "./CalendarActivityGuidance";
import type { CalendarLocation } from "./calendarSubscription";
import { calendarKindFromEvent, type CalendarEventKind } from "./calendarKinds";
import { PageLoadError } from "../../components/PageLoading";

export type CalendarDayEventCard = {
  event: LunarCalendarEvent;
  kind?: CalendarEventKind;
  title: string;
  excerpt?: string;
  meta: string;
  isKey?: boolean;
};

export type CalendarSeasonTransit = {
  id: string;
  glyph: string;
  title: string;
  meta: string;
  retrograde?: boolean;
  event?: LunarCalendarEvent;
};

export type CalendarMoonPassage = {
  contentKey: string;
  paragraphs: string[];
  role?: "lunation" | "leftover";
};

function MoonPassage({ passage }: { passage: CalendarMoonPassage }) {
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const hasMore = passage.role === "lunation" && passage.paragraphs.length > 1;

  return (
    <section aria-label="Moon guidance" data-guidance-key={passage.contentKey}>
      {/* Owner-requested Calendar preview: one complete opening paragraph;
          expanding retains every paragraph from the same published passage. */}
      <div id={bodyId} className="calendar-sky-card__moon-passage">
        {(hasMore && !expanded ? passage.paragraphs.slice(0, 1) : passage.paragraphs)
          .map((paragraph, index) => passage.role === "leftover"
            ? <CalendarPassageProse key={index} text={paragraph} />
            : <FormattedProse key={index} text={paragraph} />)}
      </div>
      {hasMore ? (
        <button
          type="button"
          className="card-read-more calendar-sky-card__toggle"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={() => setExpanded(current => !current)}
        >
          {expanded ? "Read less" : "Read more"}
        </button>
      ) : null}
    </section>
  );
}

function CheckInCard({
  entry,
  onCheckIn
}: {
  entry?: CalendarCheckInEntry;
  onCheckIn: () => void;
}) {
  const mood = calendarMoodOf(entry);

  if (!entry) {
    return (
      <button className="calendar-checkin-card is-empty" onClick={onCheckIn} type="button">
        <CalendarMoodStar className="calendar-checkin-card__star" filled={false} mood={2} />
        <span className="calendar-checkin-card__copy">
          <strong>Check in</strong>
          <small className="calendar-checkin-card__hint is-web">Record your mood and sleep for this day</small>
          <small className="calendar-checkin-card__hint is-mobile">Mood, rest, and a few words about today</small>
        </span>
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    );
  }

  return (
    <button className="calendar-checkin-card" onClick={onCheckIn} type="button">
      <span className="calendar-checkin-card__marks">
        <CalendarMoodStar className="calendar-checkin-card__star" mood={entry.mood ?? 2} />
        <span className="calendar-checkin-card__sleep" aria-label={`Rest ${entry.sleep}`}>
          <span className="calendar-checkin-card__sleep-fill" style={{ width: `${entry.sleep}%` }} />
          <span>{entry.sleep}</span>
        </span>
      </span>
      <span className="calendar-checkin-card__copy">
        <strong>{checkInTitle(entry)}</strong>
        <small className="calendar-checkin-card__subtitle">{checkInSubtitle(entry)}</small>
        <span className="calendar-checkin-card__meters">
          {entry.mood != null ? (
          <span>
            <span>Mood</span>
            <span className="calendar-checkin-card__meter">
              <span style={{ width: `${((entry.mood + 1) / 5) * 100}%`, background: "var(--calendar-mood-meter)" }} />
            </span>
            <span>{mood?.label}</span>
          </span>
          ) : null}
          <span>
            <span>Rest</span>
            <span className="calendar-checkin-card__meter">
              <span style={{ width: `${entry.sleep}%`, background: "var(--calendar-rest-fill)" }} />
            </span>
            <span>{entry.sleep}%</span>
          </span>
          <span>
            <span>Social</span>
            <span className="calendar-checkin-card__meter">
              <span style={{ width: `${entry.social}%`, background: "var(--calendar-social-fill)" }} />
            </span>
            <span>{entry.social != null ? socialWordOf(entry.social) : "—"}</span>
          </span>
        </span>
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

export function CalendarDayPanel({
  dateKey,
  title,
  dateLine,
  metaLine,
  elementTag,
  elementClass,
  phaseEmoji,
  sunSummary = [],
  sky = null,
  paragraphs,
  moonPassages = [],
  prompt,
  journalAction,
  editHref,
  events,
  seasonTransits,
  checkInEntry,
  isToday = false,
  embedded = false,
  showSky = true,
  showCheckIn = true,
  planningTimeZone,
  planningLocation,
  contentState = "ready",
  onRetryContent = () => undefined,
  onClose,
  onOpenEvent,
  onCheckIn
}: {
  dateKey: string;
  title: string;
  dateLine: string;
  metaLine: string;
  elementTag?: string;
  elementClass?: string;
  phaseEmoji?: string;
  sunSummary?: SummaryPart[];
  sky?: SkySnapshot | null;
  paragraphs: string[];
  moonPassages?: CalendarMoonPassage[];
  prompt?: string;
  journalAction?: ReactNode;
  editHref?: string | null;
  events: CalendarDayEventCard[];
  seasonTransits: CalendarSeasonTransit[];
  checkInEntry?: CalendarCheckInEntry;
  isToday?: boolean;
  embedded?: boolean;
  showSky?: boolean;
  showCheckIn?: boolean;
  planningTimeZone?: string;
  planningLocation?: CalendarLocation;
  contentState?: "loading" | "ready" | "error";
  onRetryContent?: () => void;
  onClose?: () => void;
  onOpenEvent: (event: LunarCalendarEvent) => void;
  onCheckIn: () => void;
}) {
  const holding = useMinimumLoading(contentState === "loading");
  const loading = contentState !== "error" && holding;
  const geometry = useSkeletonGeometry(`calendar:${dateKey}`, loading, ".calendar-stoic-card, .calendar-season-transits li");
  const seasonFirst = [...events].sort((left, right) => {
    const leftSeason = (left.kind ?? calendarKindFromEvent(left.event)) === "season" ? 0 : 1;
    const rightSeason = (right.kind ?? calendarKindFromEvent(right.event)) === "season" ? 0 : 1;
    return leftSeason - rightSeason;
  });

  const body = (
      <article ref={geometry} aria-label="Selected lunar day" className={`calendar-day-panel${embedded ? " is-embedded" : ""}`} data-calendar-date={dateKey}>
        {loading && !showSky ? <LoadingStatus>Loading this day’s reading…</LoadingStatus> : null}
        {showSky ? (
        <section className={`calendar-sky-card${embedded ? "" : " is-flush"}`}>
          <p className="calendar-sky-card__date">
            <span>{dateLine}</span>
            {isToday ? <span className="calendar-sky-card__today">Today</span> : null}
          </p>
          <div className="calendar-sky-card__lockup">
            {contentState !== "error" && phaseEmoji ? <span className="calendar-sky-card__visual" aria-hidden="true">{loading ? <SkeletonBar title /> : phaseEmoji}</span> : null}
            <div className="calendar-sky-card__copy">
              {loading ? <div className="calendar-sky-card__title" aria-hidden="true"><SkeletonText>{title}</SkeletonText></div>
                : contentState !== "error" ? <h2 className="calendar-sky-card__title">{title}</h2> : null}
              <p className="calendar-sky-card__meta" aria-hidden={loading || undefined}>
                {contentState !== "error" ? <>{elementTag ? (
                  <span className={`calendar-sky-card__element ${elementClass ?? ""}`}>{loading ? <SkeletonText>{elementTag}</SkeletonText> : elementTag}</span>
                ) : null}
                {metaLine ? <span>{loading ? <SkeletonText>{metaLine}</SkeletonText> : metaLine}</span> : null}
                </> : null}
              </p>
            </div>
          </div>
          <div className="calendar-sky-card__body" aria-busy={loading}>
            {loading ? <><LoadingStatus>Loading this day’s reading…</LoadingStatus><p aria-hidden="true"><SkeletonBar /><br /><SkeletonBar /></p></> : contentState === "error" ? (
              <PageLoadError message="This day’s reading could not load." onRetry={onRetryContent} />
            ) : <>
            {sunSummary.length > 0 ? (
              <section aria-label="Sun in season">
                <CalendarSummaryText date={dateKey} parts={sunSummary} sky={sky} />
              </section>
            ) : null}
            {moonPassages.length > 0 ? moonPassages.map((passage) => (
              <MoonPassage key={`${dateKey}:${passage.contentKey}`} passage={passage} />
            )) : paragraphs.length > 0 ? (
              <section aria-label="Moon guidance">
                {paragraphs.map((paragraph) => <CalendarPassageProse key={paragraph.slice(0, 48)} text={paragraph} />)}
              </section>
            ) : null}
            {prompt ? <FormattedProse className="calendar-sky-card__prompt" text={prompt} /> : null}
            {journalAction}
            <ReaderPassageEditLink href={editHref} />
            </>}
          </div>
        </section>
        ) : null}

        {/* The reading's cold height is unknown. Reveal the following controls
            with it so loading prose cannot push a visible action down the page. */}
        {showCheckIn && (!showSky || !loading) ? <CheckInCard entry={checkInEntry} onCheckIn={onCheckIn} /> : null}
        {!loading && contentState === "ready" && planningTimeZone && planningLocation
          ? <CalendarActivityGuidance date={dateKey} timeZone={planningTimeZone} location={planningLocation} nested /> : null}

        {(!showSky || !loading) && (loading || seasonFirst.length > 0) ? (
        <section className="calendar-day-events" aria-busy={loading} aria-label={loading ? undefined : `${seasonFirst.length} events`}>
          <span className="calendar-section-label">{loading ? <span aria-hidden="true"><SkeletonBar short /></span> : <>{seasonFirst.length} {seasonFirst.length === 1 ? "event" : "events"}</>}</span>
          <div className="calendar-day-events__grid">
            {loading && seasonFirst.length === 0 ? <><StoicCardSkeleton /><StoicCardSkeleton /></> : seasonFirst.map((card) => {
              const kind: CalendarEventKind = card.kind ?? calendarKindFromEvent(card.event);
              const rest = seasonFirst.filter((item) => (item.kind ?? calendarKindFromEvent(item.event)) !== "season");
              const isSeason = (card.kind ?? calendarKindFromEvent(card.event)) === "season";
              const wide = isSeason || (!isSeason && rest.length % 2 === 1 && rest.at(-1) === card);

              const metaBelowTitle = card.event.type === "aspect";
              if (loading) return <StoicCardSkeleton key={card.event.id} wide={wide} moon={kind === "moon"} title={card.title} excerpt={card.excerpt} meta={card.meta} metaBelowTitle={metaBelowTitle} />;

              return (
                <button
                  aria-label={card.title}
                  className={`calendar-stoic-card is-revealing${wide ? " is-wide" : ""}${kind === "moon" ? " calendar-stoic-card--moon" : ""}`}
                  key={card.event.id}
                  onClick={() => onOpenEvent(card.event)}
                  type="button"
                >
                  <CalendarKindTag event={card.event} kind={kind} />
                  <span className="calendar-stoic-card__copy">
                    <CalendarKindLabel event={card.event} kind={kind} />
                    <strong>{card.title}</strong>
                    {metaBelowTitle ? <time className="calendar-stoic-card__meta" dateTime={card.event.startsAt}>{card.meta}</time> : null}
                  </span>
                  {card.excerpt ? <FormattedProse className="calendar-stoic-card__excerpt" text={card.excerpt} /> : null}
                  <span className="calendar-stoic-card__cta">
                    {metaBelowTitle ? null : <span>{card.meta}</span>}
                    {card.isKey ? <span className="calendar-stoic-card__key">⭐ Key</span> : null}
                    <ChevronRight size={16} aria-hidden="true" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        ) : null}

        {(!showSky || !loading) && (loading || seasonTransits.length > 0) ? (
          <section className="calendar-season-transits" aria-busy={loading} aria-label="Season-long transits">
            <span className="calendar-section-label">
              Season-long transits
              <small>
                {loading ? <span aria-hidden="true"><SkeletonBar short /></span> : seasonTransits.filter((row) => row.retrograde).length
                  ? `${seasonTransits.filter((row) => row.retrograde).length} of ${seasonTransits.length} retrograde`
                  : "All direct"}
              </small>
            </span>
            <ul>
              {loading ? Array.from({ length: seasonTransits.length || 3 }, (_, index) => <SeasonTransitRowSkeleton key={index} />) : seasonTransits.map((row) => {
                const content = (
                  <>
                    <CalendarKindTag glyph={row.glyph} kind={row.retrograde ? "station" : "ingress"} />
                    <span className="calendar-season-transits__title">{row.title}</span>
                    <small>{row.meta}</small>
                  </>
                );

                return (
                  <li className={`is-revealing${row.retrograde ? " is-rx" : ""}`} key={row.id}>
                    {row.event ? (
                      <button onClick={() => onOpenEvent(row.event!)} type="button">
                        {content}
                      </button>
                    ) : (
                      <span className="calendar-season-transits__row">{content}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </article>
  );

  if (embedded) {
    return body;
  }

  return (
    <CalendarSlideout label="Day slideout" onClose={onClose ?? (() => undefined)} variant="day">
      {body}
    </CalendarSlideout>
  );
}
