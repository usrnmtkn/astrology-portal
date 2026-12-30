import { calendarReadingPreview, calendarEventPreview, openingSentences } from "../../content/skySunSummaryExcerpt";
import { AstroGlyph } from "./AstroGlyph";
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
  contentKey?: string | null;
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

// Match the calendar's existing eight phases, with the waxing side on the right.
function MoonPhaseGlyph({ phase }: { phase: string }) {
  const waning = ["🌖", "🌗", "🌘"].includes(phase);
  const crescent = phase === "🌒" || phase === "🌘";
  const gibbous = phase === "🌔" || phase === "🌖";
  const edge = crescent ? "A6 10 0 0 0 12 2" : gibbous ? "A6 10 0 0 1 12 2" : "Z";
  return (
    <svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.6" fill={phase === "🌕" ? "currentColor" : "none"} />
      {phase !== "🌑" && phase !== "🌕" && (
        <path d={"M12 2A10 10 0 0 1 12 22" + edge} transform={waning ? "translate(24 0) scale(-1 1)" : undefined} />
      )}
    </svg>
  );
}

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

function DailyOverview({ paragraphs, sun, moonKey, lunation, hasActions, children }: {
  paragraphs: string[]; lunation: boolean; hasActions: boolean; sun?: ReactNode; moonKey?: string; children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const full = paragraphs.join("\n\n");
  const preview = lunation ? paragraphs[0] || "" : openingSentences(full, sun ? 4 : 5);
  const hasMore = preview !== full || hasActions;
  return (
    <section className="calendar-sky-card__body calendar-daily-overview" aria-label="Daily overview" aria-busy={false}>
      <div id={id} className="calendar-daily-overview__lead">
        {sun}
        {full && <section aria-label={moonKey ? "Moon guidance" : undefined} data-guidance-key={moonKey}>
          {(expanded ? paragraphs : preview.split("\n\n")).map((text, i) => <CalendarPassageProse key={i} text={text} />)}
        </section>}
        {(!hasMore || expanded) && children}
      </div>
      {hasMore && <button type="button" className="expand-day" aria-controls={id} aria-expanded={expanded}
        aria-label={expanded ? "Collapse daily overview" : "Read full daily overview"}
        onClick={() => setExpanded(value => !value)}>
        <ChevronRight size={18} aria-hidden="true" />
      </button>}
    </section>
  );
}

export function CalendarEntryButton({ label, hint, compact = false, onClick }: {
  label: string;
  hint?: string;
  compact?: boolean;
  onClick: () => void;
}) {
  const hintId = useId();
  return (
    <button className={`calendar-checkin-card is-empty${compact ? " calendar-entry-button" : ""}`}
      aria-label={label} aria-describedby={hint ? hintId : undefined} onClick={onClick} type="button">
      <CalendarMoodStar className="calendar-checkin-card__star" filled={false} mood={2} />
      <span className="calendar-checkin-card__copy">
        <strong>{label}</strong>
        {hint && <small id={hintId} className="calendar-checkin-card__hint">{hint}</small>}
      </span>
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}

function CheckInCard({
  entry,
  onCheckIn,
  compact = false
}: {
  entry?: CalendarCheckInEntry;
  onCheckIn: () => void;
  compact?: boolean;
}) {
  const mood = calendarMoodOf(entry);

  // The main Calendar keeps saved notes and ratings inside the editor.
  if (!entry || compact) {
    const label = entry ? "Edit Daily Entry" : "Check in";
    return (
      <CalendarEntryButton
        label={label}
        hint="Record your mood and sleep for this day"
        compact={compact}
        onClick={onCheckIn}
      />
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
  seasonLabel,
  season,
  elementTag,
  elementClass,
  phaseEmoji,
  phaseLabel,
  moonSignReading,
  phaseReading,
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
  seasonLabel?: string;
  season?: ReactNode;
  elementTag?: string;
  elementClass?: string;
  phaseEmoji?: string;
  phaseLabel?: string;
  moonSignReading?: { sign: string; glyph?: string; body: string };
  phaseReading?: { body: string; preview?: string; snapshot?: string; onOpen?: () => void };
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
  const orderedEvents = [...events].sort((left, right) => {
    if (embedded) return Date.parse(left.event.startsAt) - Date.parse(right.event.startsAt);
    const leftSeason = (left.kind ?? calendarKindFromEvent(left.event)) === "season" ? 0 : 1;
    const rightSeason = (right.kind ?? calendarKindFromEvent(right.event)) === "season" ? 0 : 1;
    return leftSeason - rightSeason;
  });

  const planning = !loading && contentState === "ready" && planningTimeZone && planningLocation
    ? <CalendarActivityGuidance date={dateKey} timeZone={planningTimeZone} location={planningLocation} surface={embedded ? "day" : "detail"} /> : null;
  const compactDay = embedded && !loading && contentState === "ready" && (paragraphs.length > 0 || sunSummary.length > 0);
  const entryButton = showCheckIn && !loading && (
    <CheckInCard compact entry={checkInEntry} onCheckIn={onCheckIn} />
  );
  const eventCount = orderedEvents.length + (orderedEvents.length === 1 ? " event" : " events");
  const [openPhaseDate, setOpenPhaseDate] = useState<string | null>(null);
  const phaseId = useId();
  const phase = embedded && !loading && contentState === "ready" ? phaseReading : undefined;
  const phaseName = embedded && phaseLabel ? phaseLabel : title;
  const sign = embedded && contentState !== "error" ? moonSignReading : undefined;
  const phasePreview = phaseReading?.preview ?? (phaseReading && calendarReadingPreview(phaseReading.body));
  const moonHeading = (
    <div className="calendar-sky-card__lockup">
      <div className={embedded ? `calendar-moon-section${phase?.onOpen ? " has-article" : ""}` : "calendar-moon-heading"}>
        {contentState !== "error" && phaseEmoji ? <span className="calendar-sky-card__visual" aria-hidden="true">{loading ? <SkeletonBar title /> : embedded ? <MoonPhaseGlyph phase={phaseEmoji} /> : phaseEmoji}</span> : null}
        <div className="calendar-sky-card__copy">
          {embedded && contentState !== "error" && <span className="calendar-kind-label">Moon Phase</span>}
          {loading ? <div className="calendar-sky-card__title" aria-hidden="true"><SkeletonText>{phaseName}</SkeletonText></div>
            : contentState !== "error" ? <h2 className="calendar-sky-card__title">{phaseName}</h2> : null}
          <p className="calendar-sky-card__meta" aria-hidden={loading || undefined}>
            {contentState !== "error" ? <>{!embedded && elementTag ? (
              <span className={`calendar-sky-card__element ${elementClass ?? ""}`}>{loading ? <SkeletonText>{elementTag}</SkeletonText> : elementTag}</span>
            ) : null}
            {metaLine ? <span>{loading ? <SkeletonText>{metaLine}</SkeletonText> : metaLine}</span> : null}
            {seasonLabel && <span className={embedded ? "sr-only" : undefined}>{loading ? <SkeletonText>{seasonLabel}</SkeletonText> : seasonLabel}</span>}
            </> : null}
          </p>
        </div>
        {embedded && loading && phasePreview && <>
          <span className="calendar-phase-open" aria-hidden="true"><ChevronRight size={16} /></span>
          <p className="calendar-phase-preview" aria-hidden="true"><SkeletonText>{phasePreview}</SkeletonText></p>
        </>}
        {phase && <>
          <button className="calendar-phase-open" type="button" aria-label={"Read " + title} aria-haspopup="dialog"
            aria-describedby={phasePreview ? phaseId : undefined} onClick={phase.onOpen ?? (() => setOpenPhaseDate(dateKey))}>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
          {phasePreview && <p id={phaseId} className="calendar-phase-preview">{phasePreview}</p>}
        </>}
      </div>
      {sign && <div className="calendar-moon-section calendar-moon-sign">
        <span className="calendar-sky-card__visual" aria-hidden="true">
          {loading ? <SkeletonBar title /> : sign.glyph && <AstroGlyph text={sign.glyph + "\uFE0E"} />}
        </span>
        <div className="calendar-sky-card__copy">
          <span className="calendar-kind-label">Moon Sign</span>
          {loading ? <div className="calendar-moon-sign__title" aria-hidden="true"><SkeletonText>{sign.sign}</SkeletonText></div>
            : <h2 className="calendar-moon-sign__title">{sign.sign}</h2>}
        </div>
        {sign.body && <div className="calendar-moon-sign__body">
          {loading ? <SkeletonText>{sign.body}</SkeletonText> : <CalendarPassageProse text={sign.body} />}
        </div>}
      </div>}
      {phase && !phase.onOpen && openPhaseDate === dateKey && (
        <CalendarSlideout label={title} onClose={() => setOpenPhaseDate(null)}>
          <div className="calendar-moon-reader">
            <section>
              <span className="calendar-kind-label">Moon Phase</span>
              <h2 className="calendar-reading__title">{phaseName}</h2>
              <div className="calendar-reading__body"><CalendarPassageProse text={phase.body} /></div>
            </section>
            {sign && <section>
              <span className="calendar-kind-label">Moon Sign</span>
              <h2 className="calendar-reading__title">{sign.sign}</h2>
              {sign.body && <div className="calendar-reading__body"><CalendarPassageProse text={sign.body} /></div>}
            </section>}
            {phase.snapshot && <p className="calendar-sky-card__meta">{phase.snapshot}</p>}
          </div>
        </CalendarSlideout>
      )}
    </div>
  );
  const body = (
      <article ref={geometry} aria-label="Selected lunar day" className={`calendar-day-panel${embedded ? " is-embedded" : ""}`} data-calendar-date={dateKey}>
        {loading && !showSky ? <LoadingStatus>Loading this day’s reading…</LoadingStatus> : null}
        {embedded && !showSky && (planning || season || entryButton) && <div className="calendar-day-overview">{planning}{season}{entryButton}</div>}
        {showSky ? (
        <section className={`calendar-sky-card${embedded ? "" : " is-flush"}`}>
          <p className={embedded ? "sr-only" : "calendar-sky-card__date"}>
            <span>{dateLine}</span>
            {isToday ? <span className="calendar-sky-card__today">Today</span> : null}
          </p>
          {compactDay && <DailyOverview paragraphs={paragraphs} lunation={moonPassages[0]?.role === "lunation"} hasActions={Boolean(prompt || journalAction)} key={dateKey} moonKey={moonPassages[0]?.contentKey}
            sun={sunSummary.length > 0 && <section aria-label="Sun in season">
              <CalendarSummaryText date={dateKey} parts={sunSummary} sky={sky} />
            </section>}>
            {prompt ? <FormattedProse className="calendar-sky-card__prompt" text={prompt} /> : null}
            {journalAction}
            <ReaderPassageEditLink href={editHref} />
          </DailyOverview>}
          {embedded ? (
            <div className="calendar-day-overview">
              {planning}
              {moonHeading}
              {season}
              {entryButton}
            </div>
          ) : moonHeading}
          {!compactDay && <div className="calendar-sky-card__body" aria-busy={loading}>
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
          </div>}
        </section>
        ) : null}

        {/* The reading's cold height is unknown. Reveal the following controls
            with it so loading prose cannot push a visible action down the page. */}
        {!embedded && planning}

        {(!showSky || !loading) && (loading || orderedEvents.length > 0) ? (
        <section className="calendar-day-events" aria-busy={loading} aria-label={loading ? undefined : eventCount}>
          <span className="calendar-section-label">{loading ? <span aria-hidden="true"><SkeletonBar short /></span> : eventCount}</span>
          <div className="calendar-day-events__grid">
            {loading && orderedEvents.length === 0 ? <><StoicCardSkeleton /><StoicCardSkeleton /></> : orderedEvents.map((card) => {
              const kind: CalendarEventKind = card.kind ?? calendarKindFromEvent(card.event);
              const rest = orderedEvents.filter((item) => (item.kind ?? calendarKindFromEvent(item.event)) !== "season");
              const isSeason = (card.kind ?? calendarKindFromEvent(card.event)) === "season";
              const wide = isSeason || (!isSeason && rest.length % 2 === 1 && rest.at(-1) === card);

              const metaBelowTitle = embedded ? kind !== "void" : card.event.type === "aspect";
              const excerpt = embedded && card.excerpt ? calendarEventPreview(card.excerpt) : card.excerpt;
              if (loading) return <StoicCardSkeleton key={card.event.id} wide={wide} moon={kind === "moon"} title={card.title} excerpt={excerpt} meta={card.meta} metaBelowTitle={metaBelowTitle} />;

              return (
                <button
                  aria-label={card.title}
                  data-content-key={card.contentKey ?? undefined}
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
                  {excerpt ? <FormattedProse className="calendar-stoic-card__excerpt" text={excerpt} /> : null}
                  <span className="calendar-stoic-card__cta">
                    {metaBelowTitle ? null : <time dateTime={card.event.startsAt}>{card.meta}</time>}
                    {!embedded && card.isKey ? <span className="calendar-stoic-card__key">⭐ Key</span> : null}
                    <ChevronRight size={16} aria-hidden="true" />
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        ) : null}

        {!embedded && showCheckIn && (!showSky || !loading) ? <CheckInCard entry={checkInEntry} onCheckIn={onCheckIn} /> : null}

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
