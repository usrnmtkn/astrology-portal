import { lunarSnapshot } from "../../../src/shared/lunarPhase.js";
import { placementCardCountdowns } from "./services/placementCardTiming";
import { FormattedParagraph, FormattedText } from "./components/FormattedProse";
import { skySummaryEventPlacements } from "./content/skySummaryEventPlacements";
import { calendarDayDistance } from "./services/calendarDayDistance";
import { skySummaryParagraphs } from "./content/skyDailySummary";
import { calendarSeasonTransitionFactsFromSun } from "./features/calendar/calendarSeasonTransitionFacts";
import { PublishedSkySummary } from "./features/sky/PublishedSkySummary";
import { skySunTransition } from "./content/skySunTransition";
import { useMinimumLoading } from "./hooks/useMinimumLoading";
import { LoadingStatus } from "./components/CardSkeleton";
import { useSkyCardsSettled } from "./features/sky/SkyReadingLayout";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PlanetPlacementRow, PlacementTableRow } from "./components/charts/PlacementRows";
import { astrologyDateRangeLabel, isDisplayRetrograde, lunarNodeTransitRangeLabel, skyPointDisplayName as skyDisplayPlanetName } from "./services/astrologyDisplay";
import type { LunarCalendarEvent } from "./services/ephemeris";
import { SKY_BODY_ORDER } from "./astrologyConfig";
import { SkyPlacementList, SkyPlacementListSkeleton, SkyPlacementListItem, SkyTodayView } from "./features/sky/SkyToday";
import { formatPlanetDegree, placementStatuses, skyNodeDisplayPositions, solarPhaseStatusFor } from "./features/sky/skyHelpers";
import { skyPlacementCardsSettled, skyPlacementDescriptionState, type SkyPlacementContentStatus } from "./features/sky/skyPlacementContentState";
import { type LiveGeneratedContent } from "./services/generatedContent";
import { isMajorSkyAspect } from "./services/skyDisplayAspects";
import { cachedTimeZoneValue, createCalendarDateFormatter, localDateParts as eventCalendarParts } from "./services/skyAspectTiming";
import { normalizedAngle, zodiacSignForLongitude, zodiacSignGlyphs } from "./services/chartMath";
import type { PlanetPosition, SkySnapshot } from "./types";
import { Maximize2 } from "lucide-react";
import { InteractiveZodiacWheel } from "./components/charts/LazyInteractiveZodiacWheel";
import { ChartDownload } from "./components/charts/ChartDownload";

const skyChartWheelId = "sky-chart-drawing";

export function SkyChartDownload({ sky }: { sky: SkySnapshot }) {
  return <ChartDownload source={{ kind: "sky", primary: sky }}
    getWheel={() => document.getElementById(skyChartWheelId)?.querySelector("svg") ?? null} />;
}

export function SkyChartPanel({ sky, onOpen, children }: { sky: SkySnapshot; onOpen: () => void; children?: React.ReactNode }) {
  return <section className="sky-panel sky-chart-column chart-layout__visual" aria-label="Current sky">
    <div className="chart-shell sky-chart-shell">
      <div id={skyChartWheelId} className="chart-frame"><InteractiveZodiacWheel snapshot={sky} /></div>
    </div>
    {children}
    <button id="sky-full-chart-title-open" type="button" className="sky-chart-expand"
      aria-label="Open full current sky chart" onClick={onOpen}><Maximize2 size={24} aria-hidden="true" /></button>
  </section>;
}

const SkyDebilityCard = lazy(() => import("./features/sky/SkyDebilityCard").then(module => ({ default: module.SkyDebilityCard })));



export function normalizeContentIdPart(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "-");
}







export function skyPlacementRoutePath(position: Pick<PlanetPosition, "planet"> & Partial<Pick<PlanetPosition, "sign">>) {
  const parts = ["sky", "placement", normalizeContentIdPart(position.planet)];

  if (position.sign) {
    parts.push(normalizeContentIdPart(position.sign));
  }

  return parts.map(encodeURIComponent).join("/");
}

export function skyAspectRoutePath(aspect: Pick<SkySnapshot["aspects"][number], "from" | "type" | "to">) {
  return [
    "sky",
    "aspect",
    normalizeContentIdPart(aspect.from),
    normalizeContentIdPart(aspect.type),
    normalizeContentIdPart(aspect.to)
  ].map(encodeURIComponent).join("/");
}

export function positionFromLongitude({
  planet,
  glyph,
  longitude
}: {
  planet: string;
  glyph: string;
  longitude: number;
}): PlanetPosition {
  const normalizedLongitude = normalizedAngle(longitude);
  const sign = zodiacSignForLongitude(normalizedLongitude);

  return {
    planet,
    glyph,
    sign,
    signGlyph: zodiacGlyphText(sign),
    degree: normalizedLongitude % 30,
    house: 0,
    motion: "direct"
  };
}

function zodiacGlyphText(sign: string) {
  const glyph = zodiacSignGlyphs[sign];

  return glyph ? `${glyph}\uFE0E` : "";
}

function lunationCountdownLabel(selectedDate: Date, exactAt: Date, timeZone?: string) {
  const daysUntil = Math.max(0, calendarDayDistance(selectedDate, exactAt, timeZone));

  if (daysUntil === 0) {
    return "TODAY";
  }

  if (daysUntil === 1) {
    return "TOMORROW";
  }

  return `IN ${daysUntil} DAYS`;
}

export const averageDailyMotion: Record<string, number> = {
  Sun: 0.9856,
  Moon: 13.176,
  Mercury: 1.25,
  Venus: 1,
  Mars: 0.52,
  Jupiter: 0.083,
  Saturn: 0.033,
  Uranus: 0.012,
  Neptune: 0.006,
  Pluto: 0.004,
  "North Node": 0.053,
  "True Node": 0.053
};

function daysFrom(dateValue: string, days: number) {
  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    return new Date();
  }

  date.setUTCDate(date.getUTCDate() + Math.round(days));
  return date;
}

const editorialDateFormatters = new Map<string, Intl.DateTimeFormat>();

export function formatEditorialDate(date: Date, includeYear = false, timeZone = "UTC") {
  const key = (includeYear ? "1" : "0") + timeZone;
  const formatter = cachedTimeZoneValue(editorialDateFormatters, key, () =>
    createCalendarDateFormatter("en-US", timeZone, includeYear));
  // Reuse only the locale rules; every requested instant is formatted anew.
  return formatter.format(date);
}

export function formatEditorialTime(date: Date, timeZone = "UTC") {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric", minute: "numeric", timeZone
  }).format(date).replace(":00", "");
}

export function formatTransitRange(
  start: Date,
  end: Date,
  position: Pick<PlanetPosition, "transitTimeZone">,
  referenceDate = new Date()
) {
  // Match the article facts: compare calendar parts in the calculated location's
  // zone as well as formatting there. UTC parts can cross a different day/year.
  const timeZone = position.transitTimeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const first = eventCalendarParts(start, timeZone), last = eventCalendarParts(end, timeZone), reference = eventCalendarParts(referenceDate, timeZone);
  const formatDate = (date: Date, includeYear = false) => formatEditorialDate(date, includeYear, timeZone);
  const sameYear = first.year === last.year;
  const sameMonth = sameYear && first.month === last.month;
  if (sameMonth && first.day === last.day) {
    const today = first.year === reference.year && first.month === reference.month && first.day === reference.day;
    const time = (date: Date) => formatEditorialTime(date, timeZone);
    return `${today ? "Today" : formatDate(start)} · ${time(start)} - ${time(end)}`;
  }
  const showYear = !sameYear || first.year !== reference.year;
  if (sameMonth) return `${formatDate(start, showYear)} - ${last.day}${showYear ? `, ${last.year}` : ""}`;
  return `${formatDate(start, showYear)} - ${formatDate(end, showYear)}`;
}

function placementTransitRange(position: PlanetPosition, generatedAt: string) {
  const { start, end } = placementTransitEndpoints(position, generatedAt);

  return formatTransitRange(start, end, position);
}

export function verifiedPlacementResidencyPasses(position: PlanetPosition) {
  return (position.residencyPasses ?? [])
    .map((pass) => ({ start: new Date(pass.entryDate), end: new Date(pass.exitDate) }))
    .filter((pass) => (
      !Number.isNaN(pass.start.getTime())
      && !Number.isNaN(pass.end.getTime())
      && pass.start <= pass.end
    ))
    .sort((left, right) => left.start.getTime() - right.start.getTime());
}

export function placementTransitEndpoints(position: PlanetPosition, generatedAt: string) {
  const generatedDate = new Date(generatedAt);
  const currentPass = verifiedPlacementResidencyPasses(position)
    .find((pass) => generatedDate >= pass.start && generatedDate <= pass.end);
  if (currentPass) return currentPass;

  if (position.transitStart && position.transitEnd) {
    return {
      start: new Date(position.transitStart),
      end: new Date(position.transitEnd)
    };
  }

  const speed = averageDailyMotion[position.planet] ?? 1;
  const isRetrograde = isDisplayRetrograde(position);
  const entryOffset = isRetrograde
    ? 30 - position.degree
    : position.degree;
  const exitOffset = isRetrograde
    ? position.degree
    : 30 - position.degree;

  return {
    start: daysFrom(generatedAt, -(entryOffset / speed)),
    end: daysFrom(generatedAt, exitOffset / speed)
  };
}

export function placementTransitRangeLabel(position: PlanetPosition, generatedAt: string) {
  if (position.transitStart && position.transitEnd) {
    const { start, end } = placementTransitEndpoints(position, generatedAt);
    return formatTransitRange(start, end, position);
  }

  const nodeRangeLabel = lunarNodeTransitRangeLabel(position);
  if (nodeRangeLabel) {
    return nodeRangeLabel;
  }

  return placementTransitRange(position, generatedAt);
}





export const skyPlacementPlanetOrder = [...SKY_BODY_ORDER];



export function retrogradePlacementTitle(position: PlanetPosition) {
  return `${skyDisplayPlanetName(position.planet)} Rx in ${position.sign}`;
}

export function retrogradeRangeText(position: PlanetPosition) {
  if (!position.retrogradeStart || !position.retrogradeEnd) {
    return null;
  }

  return astrologyDateRangeLabel(
    position.retrogradeStart,
    position.retrogradeEnd,
    position.transitTimeZone || "UTC"
  );
}

export function activeRetrogradePositions(positions: PlanetPosition[]) {
  return positions.filter((position) => isDisplayRetrograde(position));
}

export type SkyOpeningPlacementInput = {
  position: PlanetPosition;
  displayPositions: PlanetPosition[];
  aspects: SkySnapshot["aspects"];
  generatedAt: string;
  locationLatitude?: number | null;
  moonEvent?: SkySnapshot["moonEvent"] | null;
};

export type SkyOpeningArticleInput = SkyOpeningPlacementInput & {
  aspectFacts?: SkySnapshot["placementAspectFacts"];
  locationTimeZone?: string | null;
};

type OpenSkyPlacement = (input: SkyOpeningArticleInput) => void;

type PreviewSkyPlacement = (input: SkyOpeningPlacementInput) => string;

export function SkyCards({
  onOpenEvent,
  onOpenPlacement,
  generatedContent,
  sky,
  dateLabel,
  locationLabel
}: {
  onOpenEvent: (event: LunarCalendarEvent) => void;
  onOpenPlacement: OpenSkyPlacement;
  generatedContent: Map<string, LiveGeneratedContent>;
  sky: SkySnapshot;
  dateLabel: string;
  locationLabel: string;
}) {
  const [dailyEvents, setDailyEvents] = useState<{ key: string; events: LunarCalendarEvent[] }>({ key: "", events: [] });
  const [summaryFactsError, setSummaryFactsError] = useState<string | null>(null);
  const [summaryFactsRetry, setSummaryFactsRetry] = useState(0);
  const timeZone = sky.location.timeZone || "UTC";
  const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(sky.generatedAt));
  const requestKey = `${dayKey}:${sky.location.latitude}:${sky.location.longitude}:${timeZone}`;
  useEffect(() => {
    let active = true;
    setSummaryFactsError(null);
    if (sky.dailyEvents) return;
    const anchor = new Date(sky.generatedAt);
    void import("./services/calendarApi").then(({ getLunarCalendarFromApi }) => getLunarCalendarFromApi(sky.location, "week", anchor, "full"))
      .catch(() => import("./services/skyCalculationClient").then(({ getLunarCalendarWeekOffMainThread }) => getLunarCalendarWeekOffMainThread(sky.location, anchor, { detail: "full" })))
      .then(async calendar => {
        const events = calendar.days.find(day => day.dateKey === dayKey)?.events.filter(event => event.type === "aspect" || event.type === "ingress" || event.type === "station" || event.type === "lunation") ?? [];
        if (!active) return;
        setDailyEvents({ key: requestKey, events });

      }).catch(error => {
        console.warn("Daily sky events could not load.", error);
        if (active) setSummaryFactsError(requestKey);
      });
    return () => { active = false; };
  }, [requestKey, summaryFactsRetry, sky.dailyEvents]);
  const events = (sky.dailyEvents ?? (dailyEvents.key === requestKey ? dailyEvents.events : []))
    .filter(event => event.type !== "aspect" || (event.aspect && isMajorSkyAspect(event.aspect)));
  const sun = sky.positions.find((position) => position.planet === "Sun");
  const moon = sky.positions.find((position) => position.planet === "Moon");
  const lunar = lunarSnapshot(sky);
  // Use the event-time ephemeris event supplied by the snapshot. Do not infer
  // a future event sign from the Moon's mean motion for this narrative.
  const todayLunation = events.filter(event => event.type === "lunation" && event.primary !== false && /^(New|Full) Moon\b/i.test(event.title) && event.dateKey === dayKey && event.sign).sort((a, b) => (a.eclipseType === "solar" ? 0 : a.eclipseType === "lunar" ? 1 : a.title.includes("New") ? 2 : 3) - (b.eclipseType === "solar" ? 0 : b.eclipseType === "lunar" ? 1 : b.title.includes("New") ? 2 : 3))[0];
  const event = todayLunation ? { name: todayLunation.title.includes("Full") ? "Full Moon" : "New Moon", sign: todayLunation.sign!, occursAt: todayLunation.startsAt, eclipseType: todayLunation.eclipseType } : sky.moonEvent;
  const selectedDate = new Date(sky.generatedAt);
  const eventDate = event ? new Date(event.occursAt) : null;
  const validEvent = event && eventDate && Number.isFinite(eventDate.getTime())
    && Number.isFinite(selectedDate.getTime()) && (Boolean(todayLunation) || eventDate >= selectedDate);
  const eventIsToday = Boolean(validEvent && eventDate && new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(eventDate) === dayKey);
  const exactEventKey = eventIsToday && event ? `${requestKey}:${event.occursAt}:${event.name}:${event.eclipseType ?? ""}` : "";
  const [summaryEventSky, setSummaryEventSky] = useState<{ key: string; placements: ReturnType<typeof skySummaryEventPlacements> | null } | null>(null);
  useEffect(() => {
    if (!exactEventKey || !event) return;
    let active = true;
    void import("./services/skyApi").then(({ getSkyOnlineFirst }) =>
      getSkyOnlineFirst(sky.location, new Date(event.occursAt), false))
      .then(exactSky => {
        const placements = skySummaryEventPlacements(event, exactSky.positions);
        if (active) setSummaryEventSky({ key: exactEventKey, placements });
      }).catch(error => {
        console.warn("Daily sky lunation placements could not be verified.", error);
        if (!active) return;
        // A disproven calendar event is resolved and omitted. A failed
        // calculation still needs Retry before its facts can be used.
        if (error instanceof Error && error.message.startsWith("IMPOSSIBLE_SKY:")) {
          setSummaryEventSky({ key: exactEventKey, placements: null });
        } else setSummaryFactsError(exactEventKey);
      });
    return () => { active = false; };
  }, [exactEventKey, summaryFactsRetry]);
  const eventResolved = summaryEventSky?.key === exactEventKey;
  const verifiedEventSky = eventResolved ? summaryEventSky.placements : null;
  const sunTransition = skySunTransition(events, sky.generatedAt, timeZone);
  const summaryFacts = {
    sun,
    sunTransition,
    moon,
    moonIsVoid: sky.moonStatus?.kind === "void",
    retrogradePlacements: activeRetrogradePositions(sky.positions).map(position => ({ ...position, planet: skyDisplayPlanetName(position.planet) })),
    asOf: sky.generatedAt,
    voidRemainingLabel: sky.moonStatus?.remainingLabel,
    voidNextSign: sky.moonStatus?.nextSign,
    event: validEvent && (!eventIsToday || verifiedEventSky) ? {
      name: event.name,
      sun: verifiedEventSky?.sun,
      degree: verifiedEventSky?.moon.degree,
      eclipseType: event.eclipseType,
      sign: event.sign,
      isToday: eventIsToday,
      countdown: lunationCountdownLabel(selectedDate, eventDate, sky.location.timeZone).toLowerCase()
    } : undefined,
    ...calendarSeasonTransitionFactsFromSun({
      sunSign: sun?.sign,
      transitEnd: sun?.transitEnd,
      asOf: sky.generatedAt,
      timeZone
    })
  };

  return (
    <>
      <section className="sky-today-ledger sky-daily-summary" aria-label="The sky today">
        <header className="sky-today-ledger__head">
          <h3>
            <span>The sky</span>
            {" "}
            <span className="soft">today</span>
          </h3>
          <p>
            <span>{dateLabel}</span>
            <span>{locationLabel}</span>
            {lunar && <span className="sky-lunar-phase">{lunar.name}{lunar.name.endsWith("Moon") ? "" : " Moon"} in {lunar.moonSign} · {lunar.illumination}% lit</span>}
          </p>
        </header>

        <PublishedSkySummary facts={summaryFacts} events={events}
          factsReady={(Boolean(sky.dailyEvents) || dailyEvents.key === requestKey) && (!exactEventKey || eventResolved)}
          factsError={summaryFactsError === requestKey || Boolean(exactEventKey && summaryFactsError === exactEventKey)}
          onRetryFacts={() => setSummaryFactsRetry(value => value + 1)}>
          {summaryParts => skySummaryParagraphs(summaryParts).map((paragraph, paragraphIndex) => <FormattedParagraph key={paragraphIndex} parts={paragraph} renderPart={(part, index) => {
            if (part.action === "event") {
              const item = events.find(event => event.id === part.eventId);
              if (!item) return null;
              const route = item.type === "aspect" && item.planets && item.aspect
                ? `${skyAspectRoutePath({ from: item.planets[0], to: item.planets[1], type: item.aspect })}/at/${encodeURIComponent(item.startsAt)}`
                : skyPlacementRoutePath({ planet: item.planet!, sign: item.toSign || item.sign });
              return <a key={index} className="sky-daily-summary__link" href={`#${route}`} onClick={click => {
                if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return;
                click.preventDefault(); onOpenEvent(item);
              }}><FormattedText text={part.text} /></a>;
            }
            const placement = part.action === "sun" ? sunTransition ? sun : verifiedEventSky?.sun ?? sun : part.action === "moon" ? moon
              : part.action === "retrograde" ? sky.positions.find(position => skyDisplayPlanetName(position.planet) === part.planet) : undefined;
            if (placement) {
              return (
                <a key={index} className="sky-daily-summary__link" href={`#${skyPlacementRoutePath(placement)}`}
                  aria-label={`Read about ${placement.planet} in ${placement.sign}`}
                  onClick={click => {
                    if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return;
                    click.preventDefault();
                    onOpenPlacement({
                      aspects: sky.aspects,
                      aspectFacts: sky.placementAspectFacts,
                      generatedAt: sky.generatedAt,
                      locationLatitude: sky.location.latitude,
                      locationTimeZone: sky.location.timeZone,
                      moonEvent: sky.moonEvent,
                      position: placement,
                      displayPositions: skyNodeDisplayPositions(sky.positions)
                    });
                  }}>
                  <FormattedText text={part.text} />
                </a>
              );
            }
            if (part.action === "lunation" && event) {
              return (
                <a key={index} className="sky-daily-summary__link"
                  href={`#sky/lunation/${event.occursAt.slice(0, 10)}/${normalizeContentIdPart(event.sign)}`}>
                  <FormattedText text={part.text} />
                </a>
              );
            }
            if (part.highlight) return <mark key={index} className="content-highlight"><FormattedText text={part.text} /></mark>;
            return undefined;
          }} />)}
        </PublishedSkySummary>


      </section>
      <Suspense fallback={null}><SkyDebilityCard generatedContent={generatedContent} positions={sky.positions} /></Suspense>

    </>
  );
}

export function TodayView({
  sky,
  positions,
  aspects,
  generatedAt,
  previewPlacement,
  contentStatus,
  locationLatitude,
  moonEvent,
  orderPlacements,
  onOpenPlacement
}: {
  sky: SkySnapshot;
  positions: PlanetPosition[];
  aspects: SkySnapshot["aspects"];
  generatedAt: string;
  previewPlacement: PreviewSkyPlacement;
  contentStatus: SkyPlacementContentStatus;
  locationLatitude?: number | null;
  moonEvent?: SkySnapshot["moonEvent"] | null;
  orderPlacements?: (positions: PlanetPosition[]) => PlanetPosition[];
  onOpenPlacement: OpenSkyPlacement;
}) {
  return (
    <SkyTodayView
      placements={<>
        <PlacementTable
          positions={positions}
          aspects={aspects}
          generatedAt={generatedAt}
          previewPlacement={previewPlacement}
          contentStatus={contentStatus}
          locationLatitude={locationLatitude}
          moonEvent={moonEvent}
          orderPlacements={orderPlacements}
          onOpenPlacement={onOpenPlacement}
        />
        <SkyAngles sky={sky} />
      </>}
      aspects={null}
    />
  );
}

function SkyAngles({ sky }: { sky: SkySnapshot }) {
  const angles = [
    { planet: "Ascendant", glyph: "AC", longitude: sky.ascendantLongitude },
    { planet: "Midheaven", glyph: "MC", longitude: sky.midheavenLongitude }
  ].flatMap(angle => typeof angle.longitude === "number" && Number.isFinite(angle.longitude)
    ? [positionFromLongitude({ ...angle, longitude: angle.longitude })] : []);
  if (!angles.length) return null;
  return <section className="sky-placement-group sky-angle-group" aria-label="Angles">
    <h3>Angles</h3>
    <div className="placement-table">
      {angles.map(angle => <PlacementTableRow key={angle.planet} asButton disabled
        title={`${angle.planet} in ${angle.sign}`} pointName={angle.planet}
        glyph={angle.glyph} sign={angle.sign} metadata={formatPlanetDegree(angle)} />)}
    </div>
  </section>;
}

export function placementDetailTitle(position: PlanetPosition, _activeAspects: SkySnapshot["aspects"]) {
  if (isDisplayRetrograde(position)) {
    return retrogradePlacementTitle(position);
  }

  return `${skyDisplayPlanetName(position.planet)} in ${position.sign}`;
}

function PlacementTable({
  positions,
  aspects,
  generatedAt,
  previewPlacement,
  contentStatus,
  locationLatitude,
  moonEvent,
  orderPlacements,
  onOpenPlacement
}: {
  positions: PlanetPosition[];
  aspects: SkySnapshot["aspects"];
  generatedAt: string;
  previewPlacement: PreviewSkyPlacement;
  contentStatus: SkyPlacementContentStatus;
  locationLatitude?: number | null;
  moonEvent?: SkySnapshot["moonEvent"] | null;
  orderPlacements?: (positions: PlanetPosition[]) => PlanetPosition[];
  onOpenPlacement: OpenSkyPlacement;
}) {
  const displayPositions = useMemo(() => skyNodeDisplayPositions(positions), [positions]);
  const orderedPositions = useMemo(() => {
    const ordered = skyPlacementPlanetOrder
      .map(planet => displayPositions.find(position => position.planet === planet))
      .filter((position): position is PlanetPosition => Boolean(position));
    return orderPlacements ? orderPlacements(ordered) : ordered;
  }, [displayPositions, orderPlacements]);
  const cardsSettled = skyPlacementCardsSettled(orderedPositions, contentStatus, skyPlacementPlanetOrder.length);
  const holdingCards = useMinimumLoading(!cardsSettled);
  const cardsLoading = contentStatus !== "error" && holdingCards;
  const factsSettled = skyPlacementCardsSettled(orderedPositions, "ready", skyPlacementPlanetOrder.length);
  const hasShownCards = useRef(false);
  useLayoutEffect(() => {
    if (!cardsLoading) hasShownCards.current = true;
  }, [cardsLoading]);
  useSkyCardsSettled(cardsSettled && !cardsLoading);
  const aspectsByPlacement = useMemo(() => {
    const nextAspects = new Map<string, SkySnapshot["aspects"]>();

    aspects.forEach((aspect) => {
      const fromAspects = nextAspects.get(aspect.from) ?? [];
      fromAspects.push(aspect);
      nextAspects.set(aspect.from, fromAspects);

      const toAspects = nextAspects.get(aspect.to) ?? [];
      toAspects.push(aspect);
      nextAspects.set(aspect.to, toAspects);
    });

    nextAspects.forEach((placementAspects, planet) => {
      nextAspects.set(planet, placementAspects.slice().sort((a, b) => a.orb - b.orb).slice(0, 2));
    });

    return nextAspects;
  }, [aspects]);

  // Initial loading remains complete. Later publication changes keep the native
  // controls mounted so a press can finish while their old prose is withdrawn.
  if (cardsLoading && (!hasShownCards.current || !factsSettled)) return <SkyPlacementListSkeleton count={skyPlacementPlanetOrder.length} grouped />;

  return (
    <>{cardsLoading ? <LoadingStatus>Loading description</LoadingStatus> : null}{[
      { label: "Planets", positions: orderedPositions.filter(position => !["North Node", "South Node", "Lilith", "Chiron"].includes(position.planet)) },
      { label: "Points", positions: ["North Node", "South Node", "Lilith", "Chiron"].flatMap(planet => orderedPositions.filter(position => position.planet === planet)) }
    ].filter(group => group.positions.length).map(group => <section className="sky-placement-group" aria-label={group.label} key={group.label}>
      <h3>{group.label}</h3>
      <SkyPlacementList loading={cardsLoading}>
        {group.positions.map((position) => {
          const activeAspects = aspectsByPlacement.get(position.planet) ?? [];
          const title = placementDetailTitle(position, activeAspects);
          const solarPhase = solarPhaseStatusFor(position, positions);
          const statuses = placementStatuses(position);
          const isRetrograde = isDisplayRetrograde(position);
          const transitRangeLabel = isRetrograde
            ? retrogradeRangeText(position)
            : placementTransitRangeLabel(position, generatedAt);
          const placementReady = contentStatus === "ready" && Boolean(position.transitStart && position.transitEnd);
          const rowSummary = placementReady ? previewPlacement({
            position, displayPositions, aspects, generatedAt, locationLatitude, moonEvent
          }) : "";
          const descriptionState = skyPlacementDescriptionState(rowSummary,
            contentStatus === "ready" && !placementReady ? "loading" : contentStatus);
          const openDetail = () => onOpenPlacement({
            aspects,
            generatedAt,
            locationLatitude,
            moonEvent,
            position,
            displayPositions
          });

          return (
            <SkyPlacementListItem id={position.planet} key={position.planet}>
              <PlanetPlacementRow
                ariaLabel={`Read more about ${title}`}
                degree={formatPlanetDegree(position)}
                description={rowSummary}
                descriptionLoading={cardsLoading || descriptionState === "loading"}
                {...placementCardCountdowns(position, generatedAt)}
                glyph={position.glyph}
                onClick={openDetail}
                pointName={position.planet}
                progress={position.transitStart && position.transitEnd
                  ? (Date.parse(generatedAt) - Date.parse(position.transitStart)) / (Date.parse(position.transitEnd) - Date.parse(position.transitStart))
                  : undefined}
                rangeLabel={transitRangeLabel}
                retrograde={isRetrograde}
                sign={position.sign}
                statuses={solarPhase ? [...statuses, solarPhase] : statuses}
                title={title}
                variant="sky"
              />
            </SkyPlacementListItem>
          );
        })}
      </SkyPlacementList>
    </section>)}</>
  );
}
