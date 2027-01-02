import { FloatingTooltipPortal } from "../../components/ui/FloatingTooltip";
import { aspectGlyph } from "../../components/charts/chartAssets";
import { AspectBadge } from "../../components/charts/AspectBadge";
import {PublishedMonthlyOverview} from './PublishedMonthlyOverview';
import { CalendarActivityGuidance } from "./CalendarActivityGuidance";
import { calendarLocationFromParams } from "./calendarSubscription";
import { calendarWeeklyDayParagraphs } from './calendarWeeklyPresentation';
import { CalendarPassageProse } from './CalendarPassageProse';
import { calendarPassageRequestKeys, useCalendarPassages } from './useCalendarPassages';
import { calendarPassageKey } from './calendarPassageTemplates';
import { studioPassageEditHref } from '../../../../../src/shared/studioPassageEdit';
import { calendarMoonResolvedByDate, packagedWeeklyMoon, moonWritingForDay, calendarMoonCycleFallbackPiece } from './calendarMoonSources';
import { LoadingStatus, SkeletonBar } from "../../components/CardSkeleton";
import { useMinimumLoading } from "../../hooks/useMinimumLoading";
import { CalendarDaySkeleton, CalendarLoading } from "./CalendarDaySkeleton";
import { FormattedProse } from "../../components/FormattedProse";
import { useCalendarCheckIns } from "./useCalendarCheckIns";
import { startReaderMeasurement } from "../../services/readerPerformance";
import { withRequestDeadline } from "../../services/requestDeadline";
import {
  addCalendarCheckInLibraryItem,
  removeCalendarCheckInLibraryItem,
  upsertCalendarCheckIn
} from "../../services/calendarCheckIns";
import { calendarSunSummary, calendarSkyForDay } from "./calendarDaySummary";
import { skyDateTimeFromInput } from "../../services/skySelection";
import { skyDailySummaryParts } from "../../content/skyDailySummary";
import { calendarPhaseReadings } from "./calendarPhaseReadings";
import { skyDailySummaryFields } from "../../content/skyDailySummaryCatalog";
import { calendarSeasonTransitionSummaryKey } from '../../../../../src/shared/features/calendar/calendarSeasonTransitionSummaryKey';
import type { SkySnapshot } from "../../types";
import { CardReadMore } from "../../components/CardReadMore";
import { PageLoadError, PageLoading, PageLoadState } from "../../components/PageLoading";
import { calendarMotionTitle } from "../../content/skyMotionLabels";
import { calendarSkyEventRoute } from "../../services/calendarSkyEventIdentity";
import { calendarEventArticleSourceKeys, contentMatchesCalendarEventFacts } from "./calendarEventContentIdentity";
import { isDisplayRetrograde } from "../../services/astrologyDisplay";
import { CalendarCheck, CalendarDays, CalendarPlus, ChevronDown, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { SegmentedControl } from "../../components/SegmentedControl";
import {
  type LunarCalendarDay,
  type LunarCalendarEvent,
  type LunarCalendarMonth as LunarCalendarMonthData
} from "../../services/ephemeris";
import {
  getLunarCalendarMonthOffMainThread as getLunarCalendarMonth,
  getLunarCalendarRangeEventsOffMainThread as getLunarCalendarRangeEvents,
  getLunarCalendarWeekOffMainThread as getLunarCalendarWeek
} from "../../services/skyCalculationClient";
import { getLunarCalendarFromApi, getLunarCalendarRangeEventsFromApi } from "../../services/calendarApi";
import {
  fallbackArchitectureV3AuthoredContentForKey,
  generatedContentParagraphs,
  type LiveGeneratedContent
} from "../../services/generatedContent";
import {
  type CalendarEditorialContent
} from "../../services/weeklyHoroscope";
import {
  fallbackV3HookBody,
  fallbackV3PlanetTopic,
  fallbackV3VocabularyBody,
  KNOWLEDGE_MATRIX_V9_VERSION,
  isCalendarFallbackArchitectureV3BundleLoaded,
  loadCalendarFallbackArchitectureV3Bundle,
  loadSkyPlacementFallbackArchitectureV3Bundle,
  isSkyPlacementFallbackArchitectureV3BundleLoaded,
  loadKnowledgeMatrixV9Runtime,
  skyV4ReaderRenderer,
  SourceGapError as FallbackV3SourceGapError,
  transitSynastryFallbackRendererV3 as calendarFallbackRendererV3
} from "../../content/fallbackArchitectureV3Runtime";
import {
  firstReaderFacingCopy,
  fullDetailReaderFacingCopy,
  isReaderFacingCopy
} from "../../content/readerSafety";
import { calendarReadingPreview } from "../../content/skySunSummaryExcerpt";
import { cmsSurfaceKeys, resolveCmsSurfaceOverride } from "../../content/cmsSurfaceOverrides";
import { slugContentPart } from "../../services/generatedContentKeys";
import { isContentRetired } from "../../content/contentPublicationState";
import { resolveCalendarAspectPublication } from "./calendarAspectPublication";
import { skyAspectReadingDateLine, skyAspectPackageCandidates } from "../../services/skyAspectReaderFacts";
import { resolveSkyAspectMasterOverride, resolveSkyAspectReading } from "../../services/skyAspectReading";
import { isSkyAspectRetired, resolveSkyAspectContentStudioExact, resolveSkyAspectGeneratedContent } from "../../services/skyAspectContent";
import {
  type ApprovedExactSkyAspectLookup,
  type SkyCalendarComposedCardLookup
} from "../../services/skyAspectRouting";
import { zonedDateTimeToUtc } from "../../services/timezones";
import type { LocationInput } from "../../types";
import { calendarEventGeneratedContentKeys, calendarContentRequestResolved, type CalendarContentRequest } from "./calendarContentKeys";
import { resolveCalendarLunationAspectReading } from '../../content/skyLunationAspectReading';
import {resolveLunationReaderSource} from '../../content/lunationReaderSource';
import {datedLunationContentKey} from '../../content/lunationArticleIdentity';
import { calendarDayMoonWriting, calendarLunationMacroKey, calendarMoonWritingParagraphs, calendarMoonWritingSequenceWithoutRepeat, type CalendarMoonWritingPiece } from "./calendarDayMoonReading";
import { calendarDateKeyDistance, calendarLunarDayNumber, calendarMoonCycleFactsForDays, type CalendarMoonCycleFacts } from "./calendarMoonCycle";
import { resolveCalendarMoonFallback } from "./calendarMoonFallback";
import { calendarMoonPhaseCopy } from "./calendarMoonPhaseCopy";
import { calendarTransitionPhraseKeys } from "./calendarTransitionPhrases";
import { moonContinuationSummaryKey } from "./moonContinuationSummaries";
import { calendarSeasonTransitionKeyForSurface, calendarSeasonTransitionKeys } from "./calendarSeasonTransitions";
import { calendarMoonTransitionReading } from '../../../../../src/shared/features/calendar/calendarMoonTransitionReading';
import { moonSignTransitionKey, nextZodiacSignName } from './moonSignTransitions';
import type { SkyPlacementContentStatus } from "../sky/skyPlacementContentState";
import {
  calendarV9TransitFacts,
  resolveCalendarV9Transit,
  type CalendarV9TransitResolver
} from "./calendarV9Transit";
import { lunarSnapshot } from "../../../../../src/shared/lunarPhase.js";
import { calendarPhaseLabelForDay, formatEventTime } from "./calendarPhaseLabel";
import { lunarDayGeneratedContentKeys } from "./lunarDayResolver";
import type { LunarDay, LunarDayArcPoint } from "./lunarDayTypes";
import { sunIngressSeasonSign, sunIngressSeasonWindow } from "./seasonWindow";
import { AstroGlyph } from "./AstroGlyph";
import {
  CalendarCheckIn,
  CalendarMoodChip,
  calendarMoodOf
} from "./CalendarCheckIn";
import { CalendarDayGroup, CalendarDayGroupList, CalendarSeasonPill, type CalendarDayGroupRow } from "./CalendarDayGroup";
import { CalendarDayPanel, CalendarEntryButton, type CalendarDayEventCard } from "./CalendarDayPanel";
import { CalendarEventReading, CalendarJournalBlocks } from "./CalendarEventReading";
import { CalendarLinkedReading } from "./CalendarLinkedReading";
import { CalendarSlideout } from "./CalendarSlideout";
import { CalendarSubscribeSheet } from "./CalendarSubscribeSheet";
import { loadCalendarSubscription } from "./calendarSubscription";
import { CalendarMonthChip, eventGlyphText } from "./CalendarKindTag";
import { calendarKindFromEvent } from "./calendarKinds";
import {
  calendarMarkTone,
  daySeasonStart,
  daySurfaceEvents,
  isEclipseDay,
  isExactQuarterMoonDay,
  isLunarReturnDay,
  isMonthAgendaDay,
  isQuarterMoonLabel,
  isSpanningRetrogradeEvent,
  majorRangeEvents,
  monthAgendaEvents,
  monthCellDisplay,
  moonIngressEvent,
  moonPhaseEmoji,
  seasonLongTransits,
  weekAgendaEvents,
  weekStripDots
} from "./calendarSurfaceEvents";
import {
  journalTypeForEvent,
  lunarJournalSkyBlurbs,
  lunarJournalSkyParagraphs,
  lunarJournalSkyPrompt,
  resolveLunarJournal
} from "./lunarJournal";
import {
  weeklyEventDescriptionFitsDateContext,
  weeklyLeadLunationKind
} from "./weeklyDayRole";

type LunarCalendarStatus = "loading" | "ready" | "error";
type LunarCalendarViewMode = "week" | "month" | "weekly";
type CalendarEventProseLayer = "authored" | "fallback" | "generated";

type NormalizedCalendarEventSection = {
  slot: "description" | "details";
  required: boolean;
  layer: CalendarEventProseLayer;
  tier: string;
  sourceKeys: string[];
  body: string;
};

type NormalizedCalendarEventSurface = {
  surface: "calendar-event";
  status: "servable" | "partial" | "not-servable";
  sections: NormalizedCalendarEventSection[];
};

type LunarCalendarProps = {
  sky?: SkySnapshot | null;
  location: LocationInput;
  generatedContent?: Map<string, LiveGeneratedContent>;
  generatedContentStatus?: "idle" | "loading" | "ready";
  resolvedContentRequest?: CalendarContentRequest | null;
  skyState?: "loading" | "ready" | "error";
  onRetrySky?: () => void;
  skyPlacementContentStatus?: SkyPlacementContentStatus;
  contentVersion?: number;
  onGeneratedContentRequest?: (request: { cacheKey: string; contentKeys: string[] }) => void;
  onOpenTransit?: (event: LunarCalendarEvent, description?: string) => void;
  onSignIn?: () => void;
  natalSunSign?: string | null;
  natalMoonSign?: string | null;
};

const viewModeOptions: Array<{ value: LunarCalendarViewMode; label: string }> = [
  { value: "week", label: "Day" },
  { value: "weekly", label: "Week" },
  { value: "month", label: "Month" }
];

// Invalidate calendars that assigned phase labels in 45° sectors.
const calendarStorageVersion = "v20";
const calendarStorageTtlMs = 12 * 60 * 60_000;
const enableLunarArcContent = String(import.meta.env.VITE_ENABLE_LUNAR_ARC_CONTENT ?? "true").toLowerCase() !== "false";
const enableCalendarApi = import.meta.env.PROD
  || String(import.meta.env.VITE_USE_LUNAR_CALENDAR_API ?? "false").toLowerCase() === "true";

type StoredCalendarPayload = {
  savedAt: number;
  detail: "full";
  calendar: LunarCalendarMonthData;
};

function calendarRouteStateFromUrl(fallbackDate: string) {
  try {
    const cleanHash = window.location.hash.replace(/^#\/?/, "");
    const [path = "", query = ""] = cleanHash.split("?");

    if (path !== "calendar") return null;

    const params = new URLSearchParams(query);
    const rawView = params.get("view");
    const rawDate = params.get("date") ?? new URLSearchParams(window.location.search).get("date");
    const view: LunarCalendarViewMode = rawView === "day" || rawView === "daily" || rawView === "week"
      ? "week"
      : rawView === "weekly" || rawView === "month"
        ? rawView
        : "week";
    const date = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : fallbackDate;

    const eventId = params.get("event");
    let eventTimeZone = params.get("timeZone");
    try { if (eventTimeZone) new Intl.DateTimeFormat("en", { timeZone: eventTimeZone }); } catch { eventTimeZone = null; }
    const eventLocation = eventId?.startsWith("daily-") ? calendarLocationFromParams(params) : undefined;
    return { view, date, eventId, eventTimeZone, eventLocation };
  } catch {
    return null;
  }
}

function updateCalendarRouteUrl(view: LunarCalendarViewMode, date: string, mode: "push" | "replace" = "push") {
  try {
    const url = new URL(window.location.href);
    const params = new URLSearchParams();

    params.set("view", view === "week" ? "day" : view);
    params.set("date", date);
    const sharedDateChanged = url.searchParams.get("date") !== date;
    url.searchParams.set("date", date);
    url.hash = `calendar?${params.toString()}`;
    window.history[mode === "replace" ? "replaceState" : "pushState"]({}, "", url.toString());
    if (sharedDateChanged) window.dispatchEvent(new PopStateEvent("popstate"));
    else window.dispatchEvent(new HashChangeEvent("hashchange"));
  } catch {
    // URL state is an enhancement; Calendar remains usable without history.
  }
}

function addMonths(date: Date, amount: number) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + amount, 15, 12));
}

function dateKeyFromDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function monthAnchorFromDateKey(
  dateKey: string,
  _timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
) {
  const [year = new Date().getFullYear(), month = 1] = dateKey.split("-").map(Number);
  // This Date is a month identifier, not an event instant. A midpoint stays in
  // the same month in both the browser and selected zone, including UTC+14/-12.
  return new Date(Date.UTC(year, month - 1, 15, 12));
}

function dateFromDateKey(
  dateKey: string,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
) {
  return zonedDateTimeToUtc(dateKey, "12:00 PM", timeZone);
}

function calendarNavUnit(mode: LunarCalendarViewMode) {
  if (mode === "week") return "day";
  if (mode === "weekly") return "week";
  return "month";
}

function isWeekBasedView(mode: LunarCalendarViewMode) {
  return mode === "week" || mode === "weekly";
}

function calendarStorageKey(
  location: LocationInput,
  mode: LunarCalendarViewMode,
  anchor: Date
) {
  // Keep view-specific caches; Day and editorial Week both store full facts
  // so passage selection never runs against a partial event list.
  const normalizedMode = mode === "weekly" ? "weekly" : mode;
  const civilKey = timestampDateKey(anchor.toISOString(), location.timeZone || "UTC");
  const civilDate = new Date(`${civilKey}T12:00:00Z`);
  const weekday = civilDate.getUTCDay();
  const normalizedKey = isWeekBasedView(mode)
    ? new Date(civilDate.getTime() - weekday * 86_400_000).toISOString().slice(0, 10)
    : `${civilKey.slice(0, 7)}-01`;

  return [
    "tldr-lunar-calendar",
    calendarStorageVersion,
    normalizedMode,
    normalizedKey,
    location.latitude.toFixed(4),
    location.longitude.toFixed(4),
    location.timeZone || "UTC"
  ].join("|");
}

function readStoredCalendar(key: string): LunarCalendarMonthData | null {
  try {
    const raw = window.localStorage.getItem(key);

    if (!raw) return null;

    const parsed = JSON.parse(raw) as StoredCalendarPayload;

    if (!parsed?.calendar || parsed.detail !== "full" || Date.now() - parsed.savedAt > calendarStorageTtlMs) {
      window.localStorage.removeItem(key);
      return null;
    }

    return parsed.calendar;
  } catch {
    return null;
  }
}

function writeStoredCalendar(key: string, calendar: LunarCalendarMonthData) {
  try {
    window.localStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), detail: "full", calendar }));
  } catch {
    // Best effort cache only.
  }
}

async function loadCalendarData(
  location: LocationInput,
  mode: LunarCalendarViewMode,
  anchor: Date,
  detail: "basic" | "full"
) {
  const dataMode = isWeekBasedView(mode) ? "week" : "month";
  const loadCalendar = dataMode === "week" ? getLunarCalendarWeek : getLunarCalendarMonth;

  if (!enableCalendarApi) {
    return loadCalendar(location, anchor, { detail });
  }

  try {
    return await getLunarCalendarFromApi(location, dataMode, anchor, detail);
  } catch {
    return loadCalendar(location, anchor, { detail });
  }
}

async function loadSeasonEvents(location: LocationInput, start: Date, end: Date) {
  if (enableCalendarApi) {
    try { return await getLunarCalendarRangeEventsFromApi(location, start, end); }
    catch { /* The offline calculation owns recovery when the API is unavailable. */ }
  }
  return getLunarCalendarRangeEvents(location, start, end);
}

function todayKey(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function formatMonthLabel(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric"
  }).format(date);
}

function formatMonthParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric"
  }).formatToParts(date);

  return {
    month: parts.find((part) => part.type === "month")?.value ?? "",
    year: parts.find((part) => part.type === "year")?.value ?? ""
  };
}

function formatDayNumber(day: LunarCalendarDay, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    day: "numeric"
  }).format(new Date(day.date));
}

function formatSelectedDay(day: LunarCalendarDay, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric"
  }).format(new Date(day.date));
}

function formatSlideoutDate(day: LunarCalendarDay, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "long",
    day: "numeric",
    year: "numeric"
  }).format(new Date(day.date));
}

function formatCheckInDate(day: LunarCalendarDay, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "long",
    day: "numeric"
  }).format(new Date(day.date));
}

function formatWeeklyDate(day: LunarCalendarDay, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    month: "short",
    day: "numeric"
  }).format(new Date(day.date));
}

function formatWeeklyRange(days: LunarCalendarDay[], timeZone: string) {
  const first = days[0];
  const last = days.at(-1);

  if (!first || !last) {
    return "";
  }

  const start = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric"
  }).format(new Date(first.date));
  const end = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(last.date));

  return `${start} – ${end}`;
}

function formatWeekday(day: LunarCalendarDay, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short"
  }).format(new Date(day.date));
}

function formatEventDate(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric"
  }).format(new Date(value)).replace(",", " ·");
}

function formatCompactEventTime(value: string, timeZone: string) {
  return formatEventTime(value, timeZone)
    .replace(/\s?AM$/, "a")
    .replace(/\s?PM$/, "p");
}

function abbreviateMonthName(month: string) {
  return month.length > 5 ? month.slice(0, 3) : month;
}

function formatCalendarDayHead(day: LunarCalendarDay, timeZone: string) {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(new Date(day.date));
  const month = new Intl.DateTimeFormat("en-US", { timeZone, month: "short" }).format(new Date(day.date));
  return `${weekday}, ${month} ${formatDayNumber(day, timeZone)}`;
}

function formatCalendarWeekHead(days: LunarCalendarDay[], timeZone: string) {
  const first = days[0];
  const last = days.at(-1);
  if (!first || !last) return "";
  const startMonth = new Intl.DateTimeFormat("en-US", { timeZone, month: "short" }).format(new Date(first.date));
  const endMonth = new Intl.DateTimeFormat("en-US", { timeZone, month: "short" }).format(new Date(last.date));
  const startDay = formatDayNumber(first, timeZone);
  const endDay = formatDayNumber(last, timeZone);
  if (startMonth === endMonth) return `${startMonth} ${startDay} – ${endDay}`;
  return `${startMonth} ${startDay} – ${endMonth} ${endDay}`;
}

function formatWeekdayLong(day: LunarCalendarDay, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(new Date(day.date));
}

function timestampDateKey(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(value));
}

function formatEventDateMonthDay(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric"
  }).format(new Date(value));
}

function formatSeasonRange(startDateKey: string, endDateKey: string, timeZone: string) {
  const start = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric"
  }).format(dateFromDateKey(startDateKey, timeZone));
  const end = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric"
  }).format(dateFromDateKey(endDateKey, timeZone));

  return `${start} – ${end}`;
}

function formatEventDateTime(value: string, timeZone: string) {
  return `${formatEventDateMonthDay(value, timeZone)}, ${formatEventTime(value, timeZone)}`;
}

function formatCompactEventDateTime(value: string, timeZone: string) {
  return `${formatEventDateMonthDay(value, timeZone)} ${formatCompactEventTime(value, timeZone)}`;
}

function eventPriority(event: LunarCalendarEvent) {
  if (event.type === "lunation") return 0;
  if ((event.type === "ingress" || event.type === "station") && event.primary) return 1;
  if (event.type === "aspect" && event.primary) return 2;
  if (event.type === "ingress" || event.type === "station") return 3;
  return 4;
}

function dayEventPreview(events: LunarCalendarEvent[]) {
  return [...events].sort((first, second) => {
    const priorityDifference = eventPriority(first) - eventPriority(second);

    if (priorityDifference !== 0) {
      return priorityDifference;
    }

    return new Date(first.startsAt).getTime() - new Date(second.startsAt).getTime();
  });
}

function weeklyWriteupEvents(day: LunarCalendarDay, previousDay?: LunarCalendarDay | null) {
  return daySurfaceEvents(day, previousDay);
}

function monthTransitCardEvents(days: LunarCalendarDay[]) {
  return majorRangeEvents(days.filter((day) => day.inMonth));
}

function isActiveRetrogradeEvent(event: LunarCalendarEvent) {
  return isSpanningRetrogradeEvent(event);
}

function activeRetrogradeUntilLabel(event: LunarCalendarEvent, timeZone: string) {
  if (!event.endsAt) {
    return "retrograde";
  }

  return `until ${formatEventDateMonthDay(event.endsAt, timeZone)}`;
}

function weekTransitCardEvents(days: LunarCalendarDay[]) {
  return majorRangeEvents(days);
}

function calendarDayTooltipEvents(day: LunarCalendarDay, previousDay?: LunarCalendarDay | null) {
  return daySurfaceEvents(day, previousDay).filter((event) => event.type !== "lunation");
}

function calendarDayTooltipLines(
  day: LunarCalendarDay,
  events: LunarCalendarEvent[],
  timeZone: string,
  calendarDays: LunarCalendarDay[]
) {
  const voidWindow = formatVoidCourseTooltip(day, timeZone);
  const phase = calendarPhaseLabelForDay(day, calendarDays);
  const ongoing = /^(New Moon|Full Moon|First Quarter|Last Quarter)$/.test(phase)
    && !day.events.some(event => event.type === "lunation");

  return [
    formatSelectedDay(day, timeZone),
    ongoing ? phase + " phase" : phase,
    `Moon in ${day.moonSign}`,
    ...events.map(calendarMotionTitle),
    ...(voidWindow ? [`Void of course · ${voidWindow}`] : [])
  ];
}

type CalendarVoidPeriod = NonNullable<LunarCalendarDay["voidOfCourse"]>;

function calendarVoidPeriods(day: LunarCalendarDay): CalendarVoidPeriod[] {
  return day.voidOfCoursePeriods ?? (day.voidOfCourse ? [day.voidOfCourse] : []);
}

function formatVoidCourseGridPeriod(voidPeriod: CalendarVoidPeriod, cellDateKey: string, timeZone: string) {

  if (!voidPeriod?.startsAt || !voidPeriod.until) {
    return voidPeriod?.durationLabel || voidPeriod?.remainingLabel || "";
  }

  const startsDateKey = timestampDateKey(voidPeriod.startsAt, timeZone);
  const endsDateKey = timestampDateKey(voidPeriod.until, timeZone);
  const start = formatCompactEventTime(voidPeriod.startsAt, timeZone);
  const end = formatCompactEventTime(voidPeriod.until, timeZone);

  if (startsDateKey === cellDateKey && endsDateKey === cellDateKey) {
    return `${start} - ${end}`;
  }

  if (startsDateKey === cellDateKey) {
    return `${start} - ${end} (next day)`;
  }

  if (endsDateKey === cellDateKey) {
    return `${start} (prev. day) - ${end}`;
  }

  return `${start} - ${end}`;
}

function formatVoidCourseGridWindow(day: LunarCalendarDay, timeZone: string) {
  return calendarVoidPeriods(day).map(period => formatVoidCourseGridPeriod(period, day.dateKey, timeZone)).join("; ");
}

function formatVoidCourseMonthChip(day: LunarCalendarDay, timeZone: string) {
  const periods = calendarVoidPeriods(day);
  if (periods.length > 1) return `${periods.length} windows`;
  const [voidPeriod] = periods;
  if (!voidPeriod) return "";

  const cellDateKey = day.dateKey;
  if (voidPeriod.until && timestampDateKey(voidPeriod.until, timeZone) === cellDateKey) {
    return formatCompactEventTime(voidPeriod.until, timeZone);
  }
  if (voidPeriod.startsAt && timestampDateKey(voidPeriod.startsAt, timeZone) === cellDateKey) {
    return formatCompactEventTime(voidPeriod.startsAt, timeZone);
  }

  return "";
}

function formatVoidCourseDetailWindow(voidPeriod: CalendarVoidPeriod, timeZone: string) {
  if (!voidPeriod?.startsAt || !voidPeriod.until) {
    return voidPeriod?.durationLabel || voidPeriod?.remainingLabel || "";
  }

  if (timestampDateKey(voidPeriod.startsAt, timeZone) !== timestampDateKey(voidPeriod.until, timeZone)) {
    return `${formatEventDateTime(voidPeriod.startsAt, timeZone)} - ${formatEventDateTime(voidPeriod.until, timeZone)}`;
  }

  return `${formatEventTime(voidPeriod.startsAt, timeZone)} - ${formatEventTime(voidPeriod.until, timeZone)}`;
}

function formatVoidCourseTooltip(day: LunarCalendarDay, timeZone: string) {
  return calendarVoidPeriods(day).map(period =>
    [formatVoidCourseDetailWindow(period, timeZone), period.durationLabel].filter(Boolean).join(" · ")
  ).join("; ");
}

function voidCourseDescription(day: LunarCalendarDay, period: CalendarVoidPeriod | undefined, timeZone: string) {
  if (!period?.nextSign || !period.until) return "";

  try {
    const rendered = calendarFallbackRendererV3.renderVoidOfCourse({
      sign: slugContentPart(period.sign ?? day.moonSign),
      nextSign: slugContentPart(period.nextSign),
      nextMoonSignEntryTime: formatEventTime(period.until, timeZone)
    });

    return firstReaderFacingCopy(rendered.parts);
  } catch (error) {
    if (error instanceof FallbackV3SourceGapError) {
      return "";
    }

    throw error;
  }
}

function isEclipseLunation(event: LunarCalendarEvent | null | undefined) {
  return Boolean(event?.eclipseType) || Boolean(event?.title.toLowerCase().includes("eclipse"));
}

function eclipseKindForLunation(event: LunarCalendarEvent) {
  const title = event.title.toLowerCase();

  if (event.eclipseType) return event.eclipseType;
  if (title.includes("solar eclipse")) return "solar";
  if (title.includes("lunar eclipse")) return "lunar";

  return null;
}

function lunationDisplayLabel(event: LunarCalendarEvent) {
  return event.title.replace(/ in .+$/, "");
}

function primaryLunationForDay(day: LunarCalendarDay) {
  return day.events.find((event) => (
    event.type === "lunation"
    && (event.title.startsWith("New Moon") || event.title.startsWith("Full Moon"))
  ));
}

function compactEventLabel(event: LunarCalendarEvent) {
  if (event.type === "lunation") {
    const eclipseKind = eclipseKindForLunation(event);

    if (eclipseKind) return eclipseKind === "solar" ? "Solar Ecl." : "Lunar Ecl.";
    if (event.title.startsWith("New Moon")) return "New";
    if (event.title.startsWith("Full Moon")) return "Full";
    if (event.title.startsWith("First Quarter")) return "1Q";
    if (event.title.startsWith("Last Quarter")) return "3Q";
  }

  if (event.type === "ingress") {
    return `${event.glyph} ${event.toSign ?? event.sign ?? ""}`;
  }

  if (event.planets && event.aspect) {
    return `${event.glyph} ${event.aspect}`;
  }

  return event.title;
}

function monthCellEventLabel(event: LunarCalendarEvent) {
  if (event.type === "lunation") {
    return compactEventLabel(event);
  }

  if (event.type === "ingress") {
    const signGlyph = signGlyphs[event.toSign ?? event.sign ?? ""] ?? "";
    return `${event.glyph}→${signGlyph}`;
  }

  if (event.type === "station") {
    return `${event.glyph}${retrogradeGlyph}`;
  }

  if (event.type === "aspect" && event.planets && event.aspect) {
    const [firstGlyph = "", secondGlyph = ""] = Array.from(event.glyph);
    return `${firstGlyph}${isDisplayRetrograde({ planet: event.planets[0], motion: event.fromMotion ?? "direct" }) ? retrogradeGlyph : ""}${aspectGlyph(event.aspect)}${secondGlyph}${isDisplayRetrograde({ planet: event.planets[1], motion: event.toMotion ?? "direct" }) ? retrogradeGlyph : ""}`;
  }

  return event.glyph;
}

function transitCardGlyphParts(event: LunarCalendarEvent) {
  if (event.type === "ingress") {
    return [
      { value: event.glyph, className: "" },
      { value: "\u{2192}", className: "tx-link" },
      { value: signGlyphs[event.toSign ?? event.sign ?? ""] ?? "", className: "tx-sign" }
    ].filter((part) => part.value);
  }

  if (event.type === "station") {
    return [
      { value: event.glyph, className: "" },
      { value: retrogradeGlyph, className: "tx-rx" }
    ].filter((part) => part.value);
  }

  if (event.title.toLowerCase().includes("cazimi")) {
    const [firstGlyph = ""] = Array.from(event.glyph);

    return [
      { value: firstGlyph, className: "" },
      { value: "\u{2609}", className: "tx-link" }
    ].filter((part) => part.value);
  }

  if (event.type === "aspect" && event.planets && event.aspect) {
    const [firstGlyph = "", secondGlyph = ""] = Array.from(event.glyph);

    return [
      { value: firstGlyph, className: "" },
      { value: isDisplayRetrograde({ planet: event.planets[0], motion: event.fromMotion ?? "direct" }) ? retrogradeGlyph : "", className: "tx-rx" },
      { value: aspectGlyph(event.aspect), className: "tx-link" },
      { value: secondGlyph, className: "" },
      { value: isDisplayRetrograde({ planet: event.planets[1], motion: event.toMotion ?? "direct" }) ? retrogradeGlyph : "", className: "tx-rx" }
    ].filter((part) => part.value);
  }

  return Array.from(monthCellEventLabel(event)).map((glyph) => ({ value: glyph, className: "" }));
}

function transitCardStatusTag(event: LunarCalendarEvent) {
  if (event.type === "ingress") return "Ingress";
  if (isActiveRetrogradeEvent(event)) return "Retrograde";
  if (event.type === "station") return "Station";
  if (event.title.toLowerCase().includes("cazimi")) return "Cazimi";

  if (event.type === "aspect") {
    if (event.aspect === "trine" || event.aspect === "sextile") return "Soft aspect";
    if (event.aspect === "square" || event.aspect === "opposition") return "Hard aspect";
  }

  return "Transit";
}


export function liveCalendarEventContent(
  generatedContent: Map<string, LiveGeneratedContent> | undefined,
  event: LunarCalendarEvent,
  timeZone?: string
) {
  if (event.type === "lunation") {
    const selected = resolveLunationReaderSource(event, generatedContent, timeZone);
    if (selected) {
      const source = generatedContent?.get(selected.contentKey) ?? fallbackArchitectureV3AuthoredContentForKey(selected.contentKey);
      return selected.unavailable || !source ? null : {...source, body: selected.body};
    }
  }
  if (
    event.type === "aspect"
    && event.planets
    && event.aspect
  ) {
    if (!generatedContent) {
      return null;
    }

    const [first, second] = event.planets;

    const lunar = resolveCalendarLunationAspectReading(event, generatedContent);
    if (lunar) return lunar.body ? generatedContent.get(lunar.contentKey) ?? null : null;

    const master = resolveSkyAspectMasterOverride({ generatedContent, first, second, aspect: event.aspect, firstSign: event.fromSign ?? "", secondSign: event.toSign ?? "" });
    if (master) return master.content;

    const calendarPublication = resolveCalendarAspectPublication({
      generatedContent, first, second, aspect: event.aspect,
      firstMotion: event.fromMotion, secondMotion: event.toMotion,
      firstSign: event.fromSign ?? "", secondSign: event.toSign ?? ""
    });
    if (calendarPublication) return calendarPublication.content;

    const signedDraft = resolveSkyAspectGeneratedContent({ generatedContent, first, second, aspect: event.aspect,
      firstMotion: event.fromMotion, secondMotion: event.toMotion,
      firstSign: event.fromSign ?? "", secondSign: event.toSign ?? "", targetDate: event.dateKey || event.startsAt.slice(0, 10) });
    if (signedDraft?.content.sourceSnapshot?.contentType === "owner-authored-sky-aspect") return signedDraft.content;

    const exactStudio = resolveSkyAspectContentStudioExact({
      generatedContent,
      first,
      second,
      aspect: event.aspect,
      firstMotion: event.fromMotion, secondMotion: event.toMotion,
      firstSign: event.fromSign ?? "",
      secondSign: event.toSign ?? "",
      targetDate: event.dateKey || event.startsAt.slice(0, 10)
    });

    if (exactStudio) {
      return exactStudio.content;
    }

    return signedDraft?.content ?? null;
  }

  for (const contentKey of calendarEventGeneratedContentKeys(event)) {
    // Retain exact-event key precedence, with a published revision ahead of
    // the approved bundle for that same identity.
    for (const content of [generatedContent?.get(contentKey), fallbackArchitectureV3AuthoredContentForKey(contentKey)]) {
      if (content && contentMatchesCalendarEventFacts(event, content)) return content;
    }
  }

  return null;
}

function calendarEventContentLayer(content: LiveGeneratedContent): CalendarEventProseLayer {
  return content.contentKey.startsWith("fallback-hook/")
    || content.contentKey.startsWith("ms/")
    || content.eventType === "fallback-hook"
    ? "fallback"
    : "authored";
}

function calendarEventPackageFailure(event: LunarCalendarEvent, error: unknown) {
  if (!(error instanceof FallbackV3SourceGapError)) {
    console.warn("Calendar event package copy failed; keeping the calendar card visible.", {
      eventId: event.id,
      eventType: event.type,
      error
    });
  }

  return "";
}

function calendarStationDirectPackageDescription(event: LunarCalendarEvent, dateLine: string) {
  if (!event.planet) {
    return "";
  }

  const frame = fallbackV3HookBody("fallback-hook/sky-event/station-direct");
  const planetTopic = fallbackV3PlanetTopic(event.planet);

  if (!frame || !planetTopic) {
    return "";
  }

  const planetReference = `${event.planet}${event.sign ? ` in ${event.sign}` : ""}`;
  const body = frame
    .replaceAll("{{dateLine}}", dateLine)
    .replaceAll("{{aRef}}", planetReference)
    .replaceAll("{{aTopic}}", planetTopic)
    .replace(/\s{2,}/g, " ")
    .trim();

  return isReaderFacingCopy(body) ? body : "";
}

function calendarIngressPackageDescription(event: LunarCalendarEvent, dateLine: string) {
  const sign = event.toSign ?? event.sign;

  if (!event.planet || !sign) {
    return "";
  }

  const signPart = slugContentPart(sign);
  const planetPart = slugContentPart(event.planet);
  // The former generic ingress frame was explicitly rejected because it used
  // the same "tone shifts / takes on that flavor / sign trap" construction for
  // every planet. Fail closed until an exact reviewed planet-sign row exists.
  const frame = fallbackV3HookBody(`fallback-hook/sky-event/ingress/${planetPart}/${signPart}`);
  const planetTopic = fallbackV3PlanetTopic(event.planet);
  const signNeed = fallbackV3VocabularyBody(`fallback-vocab/sign-need/${signPart}`);
  const signTrap = fallbackV3HookBody(`fallback-hook/sky-sign-trap/${signPart}`);

  if (!frame || !planetTopic || !signNeed || !signTrap) {
    return "";
  }

  const body = frame
    .replaceAll("{{dateLine}}", dateLine)
    .replaceAll("{{dateLineLower}}", `${dateLine.charAt(0).toLowerCase()}${dateLine.slice(1)}`)
    .replaceAll("{{aRef}}", event.planet)
    .replaceAll("{{signTitle}}", sign)
    .replaceAll("{{signNeed}}", signNeed)
    .replaceAll("{{aTopic}}", planetTopic)
    .replaceAll("{{signTrap}}", signTrap)
    .replace(/\s{2,}/g, " ")
    .trim();

  return isReaderFacingCopy(body) ? body : "";
}

function isLilithStationEvent(event: LunarCalendarEvent) {
  return event.type === "station" && slugContentPart(event.planet ?? "") === "lilith"
    && event.phase !== "retrograde-passage" && !isActiveRetrogradeEvent(event);
}

function calendarEventPackageDescription(event: LunarCalendarEvent, dateLine = "Today", timeZone = "UTC") {
  if (event.type === "lunation" && event.sign) {
    try {
      const phase = calendarPhaseContentKey(lunationDisplayLabel(event));
      const rendered = calendarFallbackRendererV3.renderCalendarPhase({
        phase,
        sign: slugContentPart(event.sign)
      });

      return firstReaderFacingCopy(rendered.parts);
    } catch (error) {
      return calendarEventPackageFailure(event, error);
    }
  }

  if (event.type === "ingress" && event.planet && (event.toSign || event.sign)) {
    const sign = event.toSign ?? event.sign;

    try {
      const rendered = calendarFallbackRendererV3.renderSkyPlacement({
        planet: slugContentPart(event.planet),
        sign: slugContentPart(sign ?? ""),
        surface: "calendar"
      });

      return firstReaderFacingCopy(rendered.parts)
        || calendarIngressPackageDescription(event, dateLine);
    } catch (error) {
      calendarEventPackageFailure(event, error);
      return calendarIngressPackageDescription(event, dateLine);
    }
  }

  if (event.type === "station" && event.planet && event.direction === "retrograde") {
    try {
      const rendered = calendarFallbackRendererV3.renderTransitRetro({
        planet: slugContentPart(event.planet),
        sign: event.sign ? slugContentPart(event.sign) : undefined,
        window: event.retrogradeEnd ? `Until ${formatEventDate(event.retrogradeEnd, timeZone)}` : undefined,
        format: "card"
      });

      return firstReaderFacingCopy(rendered.parts);
    } catch (error) {
      return calendarEventPackageFailure(event, error);
    }
  }

  if (event.type === "station" && event.planet && event.direction === "direct") {
    return calendarStationDirectPackageDescription(event, dateLine);
  }

  if (event.type === "aspect" && event.planets && event.aspect) {
    const [first, second] = event.planets;

    try {
      const rendered = calendarFallbackRendererV3.renderSkyAspectCard({
        a: slugContentPart(first),
        b: slugContentPart(second),
        aspect: slugContentPart(event.aspect),
        aSign: event.fromSign ? slugContentPart(event.fromSign) : undefined,
        bSign: event.toSign ? slugContentPart(event.toSign) : undefined,
        dateLine
      });

      return firstReaderFacingCopy(rendered.parts);
    } catch (error) {
      return calendarEventPackageFailure(event, error);
    }
  }

  return "";
}

function weeklyLunationArticleOpening(event: LunarCalendarEvent) {
  if (event.type !== "lunation" || !event.sign) {
    return "";
  }

  const kind = weeklyLeadLunationKind(event.title);

  if (!kind) {
    return "";
  }

  try {
    const rendered = calendarFallbackRendererV3.renderLunationMacro({
      kind,
      sign: slugContentPart(event.sign)
    });

    return firstReaderFacingCopy([
      rendered.body.split(/\n{2,}/)[0],
      rendered.parts[0]
    ]);
  } catch (error) {
    return calendarEventPackageFailure(event, error);
  }
}

export function normalizeCalendarEventSurface(
  event: LunarCalendarEvent,
  content: LiveGeneratedContent | null,
  dateLine = "Today",
  knowledgeMatrixV9?: CalendarV9TransitResolver | null,
  approvedExactSkyAspectLookup?: ApprovedExactSkyAspectLookup | null,
  composedSkyCalendarCardLookup?: SkyCalendarComposedCardLookup | null,
  generatedContent?: Map<string, LiveGeneratedContent>,
  timeZone = "UTC"
): NormalizedCalendarEventSurface {
  if (event.type === 'lunation') {
    const selected=resolveLunationReaderSource(event,generatedContent,timeZone);
    if(selected)return selected.body ? {surface:'calendar-event',status:'servable',sections:[{slot:'description',required:false,layer:'authored',tier:'stored-source',sourceKeys:selected.sourceKeys,body:selected.body.split(/\n\s*\n/u)[0]}]} : {surface:'calendar-event',status:'not-servable',sections:[]};
  }
  if (event.type === "ingress" && event.planet === "Moon") {
    const transition = calendarMoonTransitionReading(event, generatedContent, undefined, content);
    // Keep the complete Calendar unit and its lifecycle identity. A source gap
    // must not fall through to the unrelated Sky placement article.
    return transition ? {
      surface: "calendar-event", status: "servable",
      sections: [{ slot: "description", required: false, layer: "authored",
        tier: "calendar-moon-transition", sourceKeys: [transition.key], body: transition.body }]
    } : { surface: "calendar-event", status: "not-servable", sections: [] };
  }

  if (event.type === "aspect" && event.planets && event.aspect && isSkyAspectRetired(event.planets[0], event.aspect, event.planets[1])) {
    return { surface: "calendar-event", status: "not-servable", sections: [] };
  }
  if (event.type === 'aspect') {
    const lunar = resolveCalendarLunationAspectReading(event, generatedContent ?? new Map());
    if (lunar) return { surface: 'calendar-event', status: lunar.body ? 'servable' : 'not-servable',
      sections: lunar.body ? [{ slot: 'description', required: false, layer: 'authored',
        tier: 'content-studio-lunation-aspect', sourceKeys: lunar.sourceKeys, body: lunar.body }] : [] };
  }
  // Manually authored Calendar entries are complete event write-ups. Preserve
  // every paragraph in the card and slide-out, as we do for exact aspects.
  const wholeEventWriteup = content?.eventType === "calendar_event"
    || !content?.summary?.trim() && calendarEventArticleSourceKeys(event).includes(content?.contentKey ?? "");
  const completeEventWriteup = event.type === "aspect" || wholeEventWriteup;
  const generatedDescription = (wholeEventWriteup ? fullDetailReaderFacingCopy : firstReaderFacingCopy)([
    ...(completeEventWriteup ? [] : [content?.summary]),
    ...(completeEventWriteup && content
      ? [generatedContentParagraphs(content).join("\n\n").trim()]
      : generatedContentParagraphs(content))
  ]);
  const generatedDescriptionFitsDateContext = wholeEventWriteup || dateLine === "Today"
    || weeklyEventDescriptionFitsDateContext(generatedDescription ?? "");

  if (event.type === "aspect" && event.planets && event.aspect) {
    const [first, second] = event.planets;
    const selected = resolveSkyAspectReading({
      generatedContent: generatedContent ?? (content ? new Map([[content.contentKey, content]]) : new Map()),
      first, second, aspect: event.aspect, dateLine,
      firstSign: event.fromSign ?? "", secondSign: event.toSign ?? "",
      firstMotion: event.fromMotion, secondMotion: event.toMotion,
      targetDate: event.dateKey || event.startsAt.slice(0, 10),
      exactLookup: approvedExactSkyAspectLookup, composedLookup: composedSkyCalendarCardLookup,
      ...skyAspectPackageCandidates({ first, second, aspect: event.aspect, firstSign: event.fromSign ?? "",
        secondSign: event.toSign ?? "", dateLine }, calendarFallbackRendererV3.renderSkyAspectCard, FallbackV3SourceGapError)
    });

    if (!selected) {
      return {
        surface: "calendar-event",
        status: "not-servable",
        sections: []
      };
    }

    return {
      surface: "calendar-event",
      status: selected.layer === "authored" ? "servable" : "partial",
      sections: [
        {
          slot: "description",
          required: false,
          layer: selected.layer,
          tier: selected.tier,
          sourceKeys: selected.sourceKeys,
          body: selected.body
        },
        // Details only exists on composed two-part cards. Older single-body
        // copy renders exactly as it does today.
        ...(selected.details
          ? [{
              slot: "details" as const,
              required: false,
              layer: selected.layer,
              tier: selected.tier,
              sourceKeys: selected.sourceKeys,
              body: selected.details
            }]
          : [])
      ]
    };
  }

  if (content && generatedDescription && generatedDescriptionFitsDateContext) {
    const layer = calendarEventContentLayer(content);

    return {
      surface: "calendar-event",
      status: layer === "authored" ? "servable" : "partial",
      sections: [{
        slot: "description",
        required: false,
        layer,
        tier: layer === "authored" ? "stored-source" : "v3-package",
        sourceKeys: [content.contentKey],
        body: generatedDescription
      }]
    };
  }

  if (isLilithStationEvent(event)) {
    // Use the same approved station unit and publication ledger as Sky detail.
    // A retired/unavailable station must not reveal older retrograde prose.
    try {
      const rendered = skyV4ReaderRenderer.renderRoute({
        route: "lilith-station", stationSupported: true
      }) as { contentKey?: string; readerParts?: string[] };
      const body = fullDetailReaderFacingCopy(rendered.readerParts ?? []);
      if (body && rendered.contentKey) {
        return {
          surface: "calendar-event", status: "servable",
          sections: [{ slot: "description", required: false, layer: "authored",
            tier: "sky-v4-canonical", sourceKeys: [rendered.contentKey], body }]
        };
      }
    } catch (error) {
      if (!(error instanceof Error) || !/^SKY_V4_(?:NOT_RELEASED|NOT_SERVABLE|SOURCE_GAP)/u.test(error.message)) throw error;
    }
    return { surface: "calendar-event", status: "not-servable", sections: [] };
  }

  const matrixResult = resolveCalendarV9Transit(event, knowledgeMatrixV9);

  if (matrixResult && isReaderFacingCopy(matrixResult.body)) {
    return {
      surface: "calendar-event",
      status: "partial",
      sections: [{
        slot: "description",
        required: false,
        layer: "fallback",
        tier: matrixResult.sourceVersion,
        sourceKeys: [matrixResult.contentKey],
        body: matrixResult.body
      }]
    };
  }

  const packageDescription = calendarEventPackageDescription(event, dateLine, timeZone);

  if (!isReaderFacingCopy(packageDescription)) {
    return {
      surface: "calendar-event",
      status: "not-servable",
      sections: []
    };
  }

  return {
    surface: "calendar-event",
    status: "partial",
    sections: [{
      slot: "description",
      required: false,
      layer: "fallback",
      tier: "v3-package",
      sourceKeys: [`fallbackArchitectureV3.calendarEvent.${event.type}`],
      body: packageDescription
    }]
  };
}

function calendarCanonicalEventDateLine(event: LunarCalendarEvent, timeZone: string) {
  return skyAspectReadingDateLine(event.startsAt, timeZone);
}

function calendarEventEditorialContent(
  event: LunarCalendarEvent,
  generatedContent: Map<string, LiveGeneratedContent> | undefined,
  timeZone: string,
  knowledgeMatrixV9?: CalendarV9TransitResolver | null,
  approvedExactSkyAspectLookup?: ApprovedExactSkyAspectLookup | null,
  composedSkyCalendarCardLookup?: SkyCalendarComposedCardLookup | null
): CalendarEditorialContent {
  const dateLine = calendarCanonicalEventDateLine(event, timeZone);
  const content = liveCalendarEventContent(generatedContent, event, timeZone);
  const normalized = normalizeCalendarEventSurface(
    event,
    content,
    dateLine,
    knowledgeMatrixV9,
    approvedExactSkyAspectLookup,
    composedSkyCalendarCardLookup,
    generatedContent,
    timeZone
  );
  const description = normalized.sections[0];
  const detailsSection = normalized.sections.find((section) => section.slot === "details");
  const isKnowledgeMatrixV9 = description?.tier === KNOWLEDGE_MATRIX_V9_VERSION;
  const isApprovedSpecificSkyAspect = event.type === "aspect"
    && [
      "composed-sky-calendar-card-v1",
      "approved-exact-sky-aspect-v1",
      "reviewed-sky-aspect-phrasebook-v1"
    ].includes(description?.tier ?? "");
  const headline = calendarEventTitleWithSign(event, calendarEventTitle(event, content));
  const fallbackContentKey = `generated/calendar-event/${event.type}/${event.id}`;

  return {
    contentKey: isKnowledgeMatrixV9 || isApprovedSpecificSkyAspect
      ? description.sourceKeys[0] ?? fallbackContentKey
      : description?.layer === "authored"
      ? description.sourceKeys[0] ?? `owner-approved/calendar-event/${event.id}`
      : description
        ? fallbackContentKey
        : `source-gap/calendar-event/${event.id}`,
    contentSource: description?.layer === "authored" || isKnowledgeMatrixV9 || isApprovedSpecificSkyAspect
      ? "owner_approved"
      : "generated_fallback",
    eventId: event.id,
    dateRange: {
      start: event.startsAt,
      end: event.endsAt ?? event.startsAt
    },
    headline,
    eventCopy: description?.body ?? "",
    eventDetailsCopy: detailsSection?.body ?? undefined,
    provenance: {
      sourceId: description?.sourceKeys[0],
      generatedBy: description?.tier,
      templateVersion: isKnowledgeMatrixV9
        ? KNOWLEDGE_MATRIX_V9_VERSION
        : description?.layer === "fallback"
          ? "calendar-event-fallback.v3"
          : undefined,
      reviewStatus: description?.layer === "authored" || isKnowledgeMatrixV9 || isApprovedSpecificSkyAspect
        ? "reader-eligible"
        : "assembled-fallback"
    }
  };
}

function calendarEventTitle(event: LunarCalendarEvent, content: LiveGeneratedContent | null) {
  if (event.type === "aspect") return calendarMotionTitle(event);
  if (event.type === "lunation") return event.title;
  return content?.headline?.trim() || event.title;
}

function calendarEventTitleWithSign(event: LunarCalendarEvent, title: string) {
  if (event.type !== "station" || !event.sign) {
    return title;
  }

  const normalizedTitle = title.toLowerCase();
  const normalizedSign = event.sign.toLowerCase();

  if (normalizedTitle.includes(` in ${normalizedSign}`) || normalizedTitle.includes(` enters ${normalizedSign}`)) {
    return title;
  }

  return `${title} in ${event.sign}`;
}

function textParagraphs(value?: string | null) {
  return value
    ? value.split(/\n{2,}/).map((paragraph) => paragraph.trim()).filter(Boolean)
    : [];
}

function formatEventCount(count: number) {
  return count === 1 ? "1 event" : `${count} events`;
}

const signElements: Record<string, string> = {
  Aries: "Fire",
  Taurus: "Earth",
  Gemini: "Air",
  Cancer: "Water",
  Leo: "Fire",
  Virgo: "Earth",
  Libra: "Air",
  Scorpio: "Water",
  Sagittarius: "Fire",
  Capricorn: "Earth",
  Aquarius: "Air",
  Pisces: "Water"
};

function elementClassForSign(sign: string) {
  return `is-${(signElements[sign] ?? "").toLowerCase() || "unknown"}`;
}

function monthNumberDiscClass(day: LunarCalendarDay, isToday: boolean, isSeasonStart: boolean) {
  if (isToday) return "is-today-disc";
  const event = primaryLunationForDay(day);
  if (event) return event.title.startsWith("New Moon") ? "is-new-disc" : "is-full-disc";
  if (isExactQuarterMoonDay(day)) return "is-quarter-disc";
  if (isSeasonStart) return "is-season-disc";
  return "";
}

function monthDiscClassName(
  day: LunarCalendarDay,
  isToday: boolean,
  isSeasonStart = false,
  isSelected = false,
  isEclipse = false
) {
  return [
    monthNumberDiscClass(day, isToday, isSeasonStart),
    isSelected ? "is-selected-ring" : "",
    isEclipse ? "is-eclipse-ring" : ""
  ].filter(Boolean).join(" ");
}

const signGlyphs: Record<string, string> = {
  Aries: "\u{2648}",
  Taurus: "\u{2649}",
  Gemini: "\u{264A}",
  Cancer: "\u{264B}",
  Leo: "\u{264C}",
  Virgo: "\u{264D}",
  Libra: "\u{264E}",
  Scorpio: "\u{264F}",
  Sagittarius: "\u{2650}",
  Capricorn: "\u{2651}",
  Aquarius: "\u{2652}",
  Pisces: "\u{2653}"
};

const retrogradeGlyph = "\u{211E}";
const moonGlyph = "\u{263E}";

function isWaxingPhase(phase: string) {
  return phase.includes("Waxing") || phase.includes("First Quarter") || phase.includes("New Moon");
}

function moonDiscClass(phase: string, illumination: number) {
  const normalizedPhase = phase.toLowerCase();
  const visible = Math.max(0, Math.min(100, illumination));

  if (normalizedPhase.includes("new moon") || visible <= 1) return "is-new";
  if (normalizedPhase.includes("full moon") || visible >= 99) return "is-full";

  const direction = isWaxingPhase(phase) ? "is-waxing" : "is-waning";
  const shape = visible < 49.5
    ? "is-crescent"
    : visible > 50.5
      ? "is-gibbous"
      : "is-quarter";

  return `${direction} ${shape}`;
}

function moonDiscStyle(day: LunarCalendarDay) {
  const visible = Math.max(0, Math.min(100, day.illumination));

  return {
    "--moon-phase-scale": Math.abs(visible - 50) / 50
  } as CSSProperties;
}

function buildCalendarDayGroupRows({
  day,
  previousDay,
  phase,
  zone,
  includeSurfaceEvents,
  showMoonRow,
  natalMoonSign,
  seasonExcerpt,
  generatedContent
}: {
  day: LunarCalendarDay;
  previousDay?: LunarCalendarDay | null;
  phase: string;
  zone: string;
  includeSurfaceEvents: boolean;
  showMoonRow: boolean;
  natalMoonSign?: string | null;
  seasonExcerpt?: string;
  generatedContent?: Map<string, LiveGeneratedContent> | null;
}): CalendarDayGroupRow[] {
  const rows: CalendarDayGroupRow[] = [];
  const seasonStart = daySeasonStart(day);
  if (seasonStart) {
    rows.push({
      id: seasonStart.id,
      kind: "season",
      glyph: `☉→${signGlyphs[seasonStart.toSign ?? seasonStart.sign ?? ""] ?? ""}`,
      title: `${seasonStart.toSign ?? seasonStart.sign} season begins`,
      meta: formatCompactEventTime(seasonStart.startsAt, zone),
      excerpt: seasonExcerpt,
      event: seasonStart
    });
  }

  if (includeSurfaceEvents) {
    const moonIngress = moonIngressEvent(day, previousDay);
    if (moonIngress) {
      rows.push({
        id: moonIngress.id,
        kind: "moon",
        glyph: `☽→${signGlyphs[moonIngress.toSign ?? ""] ?? ""}`,
        title: moonIngress.title,
        meta: formatCompactEventTime(moonIngress.startsAt, zone),
        event: moonIngress
      });
    }
  }

  if (isLunarReturnDay(day, previousDay, natalMoonSign)) {
    rows.push({
      id: `${day.dateKey}-lunar-return`,
      kind: "lunar-return",
      glyph: "☽",
      title: "Your lunar return",
      meta: natalMoonSign ?? undefined
    });
  }

  const vocLabel = formatVoidCourseGridWindow(day, zone);
  if (day.voidOfCourse && vocLabel) {
    rows.push({
      id: `${day.dateKey}-voc`,
      kind: "void",
      glyph: "VOC",
      title: vocLabel
    });
  }

  const events = includeSurfaceEvents
    ? weekAgendaEvents(day, previousDay).filter((event) => !(event.type === "ingress" && event.planet === "Moon"))
    : monthAgendaEvents(day);

  for (const event of events) {
    const journalType = journalTypeForEvent(event);
    const quarter = event.type === "lunation" && (journalType === "firstq" || journalType === "lastq");
    const quarterJournal = quarter ? resolveLunarJournal(event, generatedContent) : null;
    rows.push({
      id: event.id,
      kind: calendarKindFromEvent(event),
      glyph: eventGlyphText(event),
      title: calendarMotionTitle(event).replace(/ retrograde$/i, " Rx"),
      meta: formatCompactEventTime(event.startsAt, zone),
      // Keep the event's complete write-up alongside the day's Moon passage.
      paragraphs: quarterJournal ? lunarJournalSkyParagraphs(quarterJournal.blocks)
        : quarter && event.sign && event.sunSign ? [lunationAspectLabel(event)] : undefined,
      event
    });
  }

  if (showMoonRow) {
    const quarter = isQuarterMoonLabel(phase);
    rows.push({
      id: `${day.dateKey}-moon`,
      kind: "lunation",
      glyph: `${moonPhaseEmoji(phase)}${day.moonSignGlyph}`,
      title: quarter ? `${phase} in ${day.moonSign}` : `Moon in ${day.moonSign}`,
      meta: quarter && day.illumination != null ? `${day.illumination}% lit` : phase
    });
  }

  return rows;
}

function journalGroupCopy(
  journal: ReturnType<typeof resolveLunarJournal>,
  seasonJournal: ReturnType<typeof resolveLunarJournal>
) {
  const paragraphs = journal ? lunarJournalSkyBlurbs(journal.blocks) : [];
  const seasonExcerpt = seasonJournal ? lunarJournalSkyBlurbs(seasonJournal.blocks, 1)[0] : undefined;

  return {
    paragraphs: seasonExcerpt && paragraphs[0] === seasonExcerpt ? paragraphs.slice(1) : paragraphs,
    prompt: journal ? lunarJournalSkyPrompt(journal.blocks) || undefined : undefined,
    seasonExcerpt
  };
}


function weekDayGroupCopy(
  journal: ReturnType<typeof resolveLunarJournal>,
  seasonJournal: ReturnType<typeof resolveLunarJournal>,
  moonPieces: CalendarMoonWritingPiece[] = []
) {
  const copy = journalGroupCopy(journal, seasonJournal);
  const moonParagraphs = calendarMoonWritingParagraphs(moonPieces, 1);
  return {
    ...copy,
    paragraphs: moonParagraphs.length ? moonParagraphs : copy.paragraphs,
    prompt: moonParagraphs.length ? undefined : copy.prompt
  };
}

function calendarEventExcerpt(
  event: LunarCalendarEvent,
  generatedContent: Parameters<typeof resolveLunarJournal>[1],
  editorialCopy?: string | null
) {
  if (event.type === "lunation" && resolveLunationReaderSource(event, generatedContent)) {
    return editorialCopy?.trim() || "";
  }
  const journal = resolveLunarJournal(event, generatedContent);
  const fromJournal = journal ? lunarJournalSkyBlurbs(journal.blocks, 1)[0] : "";
  return fromJournal || editorialCopy?.trim() || "";
}

function lunationDiscClass(event: LunarCalendarEvent) {
  if (event.title.startsWith("New Moon")) return "is-new";
  if (event.title.startsWith("Full Moon")) return "is-full";
  if (event.title.startsWith("Last Quarter")) return "is-waning";

  return "is-waxing";
}

function seasonLunarArc(day: LunarCalendarDay, events: LunarCalendarEvent[], timeZone: string) {
  const window = sunIngressSeasonWindow(day.dateKey, events);
  if (!window) return null;
  const selectedTime = dayKeyToUtcTime(day.dateKey);
  const startTime = dayKeyToUtcTime(window.start);
  const endTime = dayKeyToUtcTime(window.end);
  const allLunations = events
    .filter((event) => event.type === "lunation")
    .sort((first, second) => new Date(first.startsAt).getTime() - new Date(second.startsAt).getTime());
  const seasonLunations = allLunations
    .filter((event) => {
      const eventTime = dayKeyToUtcTime(event.dateKey);

      return eventTime >= startTime && eventTime < endTime;
    });
  const hasNewMoon = seasonLunations.some((event) => event.title.startsWith("New Moon"));
  const previousNewMoon = hasNewMoon
    ? null
    : allLunations
        .filter((event) => event.title.startsWith("New Moon") && dayKeyToUtcTime(event.dateKey) < startTime)
        .at(-1) ?? null;
  const lunations = previousNewMoon ? [previousNewMoon, ...seasonLunations] : seasonLunations;

  return {
    ...window,
    currentMilestone: lunations.filter((event) => dayKeyToUtcTime(event.dateKey) <= selectedTime).at(-1) ?? lunations[0] ?? null,
    lunations
  };
}

function lunarArcMilestones(lunarDay: LunarDay | null) {
  const arc = lunarDay?.arc;

  if (!arc) {
    return [];
  }

  const selectedTime = dayKeyToUtcTime(lunarDay.date) + 86_400_000;
  const milestones: Array<{
    id: string;
    group: "twoWeek" | "sixMonth";
    label: string;
    point: LunarDayArcPoint;
    discClass: string;
    isCurrent: boolean;
  }> = [];

  const pushMilestone = (
    id: string,
    group: "twoWeek" | "sixMonth",
    label: string,
    point: LunarDayArcPoint | null,
    discClass: string
  ) => {
    if (!point) return;

    milestones.push({
      id,
      group,
      label: point.title?.replace(/ in .+$/, "") ?? label,
      point,
      discClass,
      isCurrent: false
    });
  };

  pushMilestone("two-week-origin", "twoWeek", "New Moon", arc.spans.twoWeek.origin, "is-new");
  pushMilestone("two-week-culmination", "twoWeek", "Full Moon", arc.spans.twoWeek.culmination, "is-full");
  pushMilestone("six-month-culmination", "sixMonth", "Same-sign Full Moon", arc.spans.sixMonth.culmination, "is-full");

  const uniqueMilestones = milestones
    .filter((milestone, index, allMilestones) => (
      allMilestones.findIndex((candidate) => candidate.group === milestone.group && candidate.point.datetime === milestone.point.datetime) === index
    ))
    .sort((first, second) => new Date(first.point.datetime).getTime() - new Date(second.point.datetime).getTime());
  const currentMilestone = [...uniqueMilestones]
    .filter((milestone) => new Date(milestone.point.datetime).getTime() <= selectedTime)
    .at(-1);

  return uniqueMilestones.map((milestone) => ({
    ...milestone,
    isCurrent: milestone.id === currentMilestone?.id
  }));
}

function isSeasonStart(day: LunarCalendarDay) {
  return day.events.some((event) => event.type === "ingress" && event.planet === "Sun");
}

function seasonEyebrowForDay(day: LunarCalendarDay, timeZone: string, events?: LunarCalendarEvent[]) {
  const seasonSign = sunIngressSeasonSign(day.dateKey, events ?? []);
  const dateLabel = new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric"
  }).format(new Date(day.date));

  return seasonSign ? `${dateLabel} · ${seasonSign} season${isSeasonStart(day) ? " begins" : ""}` : dateLabel;
}

function titleForDay(day: LunarCalendarDay) {
  const lunation = day.events.find((event) => event.type === "lunation");

  return lunation?.title ?? `Moon in ${day.moonSign}`;
}

function lunationAspectLabel(event: LunarCalendarEvent) {
  const aspect = event.title.startsWith("New Moon") ? "conjunct"
    : event.title.startsWith("Full Moon") ? "opposite" : "square";
  return `Moon in ${event.sign} ${aspect} Sun in ${event.sunSign}`;
}

function lunarReadingFacts(
  lunar: NonNullable<ReturnType<typeof lunarSnapshot>>, at: string, timeZone: string, event?: LunarCalendarEvent
) {
  const dateTime = new Intl.DateTimeFormat("en-US", {
    timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
  });
  return {
    exact: event?.sunSign && event.sign
      ? `${lunationAspectLabel(event)} · ${formatEventTime(event.startsAt, timeZone)}`
      : event ? `${event.title} · ${dateTime.format(new Date(event.startsAt))}` : undefined,
    snapshot: `${dateTime.format(new Date(at))} · Sun in ${lunar.sunSign} · Moon in ${lunar.moonSign} · ${lunar.angle.toFixed(1)}° into the lunar cycle`
  };
}

function calculatedPhaseTitle(phase: string, sign: string) {
  const phaseLabel = /\bmoon$/iu.test(phase) ? phase : `${phase} Moon`;
  return `${phaseLabel} in ${sign}`;
}

function titleGlyphForDay(day: LunarCalendarDay) {
  const lunation = day.events.find((event) => event.type === "lunation");

  return signGlyphs[lunation?.sign ?? day.moonSign] ?? day.moonSignGlyph;
}

function calendarPhaseContentKey(phase: string) {
  const normalized = phase.toLowerCase().replace(/\s+/g, " ").trim();

  if (normalized.includes("new")) return "new-moon";
  if (normalized.includes("waxing crescent")) return "waxing-crescent";
  if (normalized.includes("first quarter")) return "first-quarter";
  if (normalized.includes("waxing gibbous")) return "waxing-gibbous";
  if (normalized.includes("full")) return "full-moon";
  if (normalized.includes("disseminating") || normalized.includes("waning gibbous")) return "disseminating";
  if (normalized.includes("last quarter") || normalized.includes("third quarter")) return "last-quarter";
  if (normalized.includes("balsamic") || normalized.includes("waning crescent")) return "balsamic";

  return slugContentPart(phase);
}

function dayKeyToUtcTime(dateKey: string) {
  const [year = 0, month = 1, day = 1] = dateKey.split("-").map(Number);

  return Date.UTC(year, month - 1, day);
}

function dateKeyFromUtcTime(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

function dateKeyInSameWeek(dateKey: string, weekDateKey: string) {
  const weekTime = dayKeyToUtcTime(weekDateKey);
  const weekday = new Date(weekTime).getUTCDay();
  const daysSinceSunday = weekday;
  const weekStart = weekTime - daysSinceSunday * 86_400_000;
  const time = dayKeyToUtcTime(dateKey);

  return time >= weekStart && time < weekStart + 7 * 86_400_000;
}

function dateKeyInMonth(dateKey: string, month: Date) {
  const [year = 0, calendarMonth = 1] = dateKey.split("-").map(Number);

  return year === month.getFullYear() && calendarMonth === month.getMonth() + 1;
}

export function LunarCalendar({
  sky,
  location,
  generatedContent,
  generatedContentStatus = "idle",
  resolvedContentRequest,
  skyState = "ready",
  onRetrySky,
  skyPlacementContentStatus = "idle",
  contentVersion = 0,
  onGeneratedContentRequest,
  onOpenTransit,
  onSignIn,
  natalSunSign = null,
  natalMoonSign = null
}: LunarCalendarProps) {
  const initialRouteState = useMemo(
    () => calendarRouteStateFromUrl(todayKey(location.timeZone || "UTC")),
    [location.timeZone]
  );
  const initialDateKey = initialRouteState?.date ?? todayKey(location.timeZone || "UTC");
  const [tooltipAnchor, setTooltipAnchor] = useState<HTMLElement | null>(null);
  const [visibleMonth, setVisibleMonth] = useState(() => monthAnchorFromDateKey(
    initialDateKey,
    location.timeZone || "UTC"
  ));
  const [visibleWeekDateKey, setVisibleWeekDateKey] = useState(() => initialDateKey);
  const visibleMonthTimestamp = visibleMonth.getTime();
  const [viewMode, setViewMode] = useState<LunarCalendarViewMode>(initialRouteState?.view ?? "week");
  const [linkedReading, setLinkedReading] = useState(() => initialRouteState?.eventId ? initialRouteState : null);
  const [calendar, setCalendar] = useState<LunarCalendarMonthData | null>(null);
  const [selectedCalendar, setSelectedCalendar] = useState<LunarCalendarMonthData | null>(null);
  const [seasonEvents, setSeasonEvents] = useState<LunarCalendarEvent[]>([]);
  const [status, setStatus] = useState<LunarCalendarStatus>("loading");
  const holdingCalendar = useMinimumLoading(status === "loading");
  const calendarLoading = status !== "error" && holdingCalendar;
  const [hasCalendarFacts, setHasCalendarFacts] = useState(false);
  const [calendarDetailState, setCalendarDetailState] = useState<"loading" | "ready" | "error">("loading");
  const [moonContentState, setMoonContentState] = useState<"loading" | "ready" | "error">(() =>
    isCalendarFallbackArchitectureV3BundleLoaded() && isSkyPlacementFallbackArchitectureV3BundleLoaded(false) ? "ready" : "loading");
  const [moonContentRetry, setMoonContentRetry] = useState(0);
  const moonContentAssetFailed = useRef(false);
  const readingMeasurement = useRef<ReturnType<typeof startReaderMeasurement> | null>(null);
  const moonContentReady = moonContentState === "ready";
  const [selectedDateKey, setSelectedDateKey] = useState(initialDateKey);
  const [retryNonce, setRetryNonce] = useState(0);
  const [knowledgeMatrixV9, setKnowledgeMatrixV9] = useState<CalendarV9TransitResolver | null>(null);
  const [approvedExactSkyAspectLookup, setApprovedExactSkyAspectLookup] = useState<ApprovedExactSkyAspectLookup | null>(null);
  const [composedSkyCalendarCardLookup, setComposedSkyCalendarCardLookup] = useState<SkyCalendarComposedCardLookup | null>(null);
  const [daySlideoutOpen, setDaySlideoutOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [readingEvent, setReadingEvent] = useState<LunarCalendarEvent | null>(null);
  const [readingAsJournal, setReadingAsJournal] = useState(false);
  const loadCycleEvents = useCallback((start: Date, end: Date) => loadSeasonEvents(location, start, end), [location]);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [subscribed, setSubscribed] = useState(() => Boolean(loadCalendarSubscription()));
  const retryCalendarContent = () => {
    if (skyState === "error") onRetrySky?.();
    if (calendarDetailState === "error") setRetryNonce(value => value + 1);
    // Browsers cache failed module imports. An explicit retry may need fresh HTML;
    // a request deadline can retry the still-pending import without reloading.
    if (moonContentAssetFailed.current && !checkInOpen) window.location.reload();
    else setMoonContentRetry(value => value + 1);
  };
  const checkInData = useCalendarCheckIns({
    dateKey: selectedDateKey,
    fromDateKey: viewMode === "month" ? calendar?.days[0]?.dateKey : undefined,
    toDateKey: viewMode === "month" ? calendar?.days.at(-1)?.dateKey : undefined,
    editorOpen: checkInOpen,
    closeEditor: () => setCheckInOpen(false)
  });
  const { signedIn, loadState: checkInLoadState } = checkInData;
  const libraryTags = checkInData.library.tags;
  const knownPeople = checkInData.library.people;
  const [journalPrompt, setJournalPrompt] = useState<string | null>(null);
  const [checkInTarot, setCheckInTarot] = useState(false);

  useEffect(() => {
    const finish = startReaderMeasurement("calendar.reading", moonContentReady ? "hit" : "miss");
    readingMeasurement.current = finish;
    return () => finish("cancelled");
  }, [moonContentRetry]);

  useEffect(() => {
    // On a cold visit, reserve bandwidth for calculation assets before prose.
    // Once facts have loaded, subsequent navigation keeps the warmed bundles.
    if (!hasCalendarFacts) return;
    const controller = new AbortController();
    const finish = readingMeasurement.current!;
    setMoonContentState("loading");
    moonContentAssetFailed.current = false;
    void withRequestDeadline(() => Promise.all([
      loadCalendarFallbackArchitectureV3Bundle(), loadSkyPlacementFallbackArchitectureV3Bundle(false)
    ]).then(() => {
      // Dynamic imports cannot be cancelled by the request deadline. A slow
      // download may still complete after Retry appears; accept that success
      // while this Calendar instance is current instead of leaving it stuck.
      if (!controller.signal.aborted) setMoonContentState("ready");
    }), { signal: controller.signal }).catch(error => {
      finish(error?.name === "TimeoutError" ? "timeout" : controller.signal.aborted ? "cancelled" : "error");
      if (!controller.signal.aborted) {
        moonContentAssetFailed.current = error?.name !== "TimeoutError" && error?.name !== "AbortError";
        setMoonContentState("error");
      }
    });
    return () => { controller.abort(); finish("cancelled"); };
  }, [moonContentRetry, hasCalendarFacts]);

  useEffect(() => {
    let cancelled = false;
    const visibleAnchor = isWeekBasedView(viewMode)
      ? dateFromDateKey(visibleWeekDateKey, location.timeZone || "UTC")
      : visibleMonth;
    const storedCalendarKey = calendarStorageKey(location, viewMode, visibleAnchor);
    const storedCalendar = readStoredCalendar(storedCalendarKey);
    const finishControls = startReaderMeasurement("calendar.controls", storedCalendar ? "hit" : "miss");
    // Basic facts make dates usable while prose downloads overlap the detailed
    // calculation. Reading selection is gated separately on complete facts.
    setCalendarDetailState(storedCalendar ? "ready" : "loading");

    if (storedCalendar) {
      setHasCalendarFacts(true);
      setCalendar(storedCalendar);
      setSelectedDateKey((existingKey) => {
        if (existingKey) return existingKey;

        const currentKey = todayKey(storedCalendar.timeZone);
        const defaultDay = storedCalendar.days.find((day) => day.dateKey === currentKey)
          ?? storedCalendar.days.find((day) => day.inMonth)
          ?? storedCalendar.days[0];

        if (defaultDay) {
          setVisibleWeekDateKey(defaultDay.dateKey);
        }

        return defaultDay?.dateKey || "";
      });
      setStatus("ready");
      requestAnimationFrame(() => finishControls("ready"));
    } else {
      setCalendar(null);
      setSelectedCalendar(null);
      setSeasonEvents([]);
      setStatus("loading");
    }

    // Start both requests together so detailed facts enter the worker queue
    // before expensive Sky enrichment. Either successful response can paint
    // dates; a later basic response must never replace complete facts.
    const basicRequest = storedCalendar ? null
      : loadCalendarData(location, viewMode, visibleAnchor, "basic")
        .then(calendar => ({ calendar, detail: "basic" as const }));
    const fullRequest = loadCalendarData(location, viewMode, visibleAnchor, "full")
      .then(calendar => ({ calendar, detail: "full" as const }));
    const initialRequest = basicRequest ? Promise.any([basicRequest, fullRequest]) : fullRequest;
    initialRequest
      .then(({ calendar: nextCalendar, detail }) => {
        if (cancelled) return;

        const currentKey = todayKey(nextCalendar.timeZone);
        const defaultDay = nextCalendar.days.find((day) => day.dateKey === currentKey)
          ?? nextCalendar.days.find((day) => day.inMonth)
          ?? nextCalendar.days[0];

        setCalendar(nextCalendar);
        setHasCalendarFacts(true);
        setSelectedDateKey((existingKey) => {
          if (existingKey) return existingKey;

          if (defaultDay) {
            setVisibleWeekDateKey(defaultDay.dateKey);
          }

          return defaultDay?.dateKey || "";
        });
        setStatus("ready");
        requestAnimationFrame(() => finishControls("ready"));

        if (detail === "full") {
          setCalendarDetailState("ready");
          writeStoredCalendar(storedCalendarKey, nextCalendar);
          return;
        }

        void fullRequest
          .then(({ calendar: fullCalendar }) => {
            if (!cancelled) {
              setCalendar(fullCalendar);
              setCalendarDetailState("ready");
              writeStoredCalendar(storedCalendarKey, fullCalendar);
            }
          })
          .catch((error) => {
            console.warn("Full lunar calendar details failed to load.", error);
            if (!cancelled) {
              setCalendarDetailState("error");
              readingMeasurement.current?.("error");
            }
          });
      })
      .catch((error) => {
        finishControls("error");
        console.warn("Lunar calendar failed to load.", error);
        if (!cancelled) {
          setStatus("error");
          readingMeasurement.current?.("error");
        }
      });

    return () => {
      cancelled = true;
      finishControls("cancelled");
    };
  // URL/session restoration can recreate Date and location objects without
  // changing the selection. Reloading on object identity erased the open day
  // when browser storage was unavailable, replaying the loading skeletons.
  }, [location.latitude, location.longitude, location.timeZone, retryNonce, viewMode, visibleMonthTimestamp, visibleWeekDateKey]);

  useEffect(() => {
    function syncCalendarRoute() {
      const routeState = calendarRouteStateFromUrl(todayKey(location.timeZone || "UTC"));

      if (!routeState) return;
      setViewMode(routeState.view);
      setLinkedReading(routeState.eventId ? routeState : null);
      setSelectedDateKey(routeState.date);
      setVisibleWeekDateKey(routeState.date);
      setVisibleMonth(monthAnchorFromDateKey(routeState.date, location.timeZone || "UTC"));
    }

    window.addEventListener("popstate", syncCalendarRoute);
    window.addEventListener("hashchange", syncCalendarRoute);

    return () => {
      window.removeEventListener("popstate", syncCalendarRoute);
      window.removeEventListener("hashchange", syncCalendarRoute);
    };
  }, [location.timeZone]);

  useEffect(() => {
    if (!selectedDateKey) return;

    if (calendar?.days.some((day) => day.dateKey === selectedDateKey)) {
      setSelectedCalendar(calendar);
      return;
    }

    const selectedCalendarMatchesLocation = selectedCalendar
      && selectedCalendar.location.latitude === location.latitude
      && selectedCalendar.location.longitude === location.longitude
      && selectedCalendar.location.timeZone === location.timeZone;

    if (selectedCalendarMatchesLocation && selectedCalendar.days.some((day) => day.dateKey === selectedDateKey)) {
      return;
    }

    const selectedDateIsInVisibleRange = isWeekBasedView(viewMode)
      ? dateKeyInSameWeek(selectedDateKey, visibleWeekDateKey)
      : dateKeyInMonth(selectedDateKey, visibleMonth);

    if (selectedDateIsInVisibleRange) {
      return;
    }

    let cancelled = false;

    loadCalendarData(
      location,
      "month",
      monthAnchorFromDateKey(selectedDateKey, location.timeZone || "UTC"),
      "full"
    )
      .then((nextSelectedCalendar) => {
        if (!cancelled) {
          setSelectedCalendar(nextSelectedCalendar);
        }
      })
      .catch((error) => {
        console.warn("Selected lunar day failed to load.", error);
      });

    return () => {
      cancelled = true;
    };
  }, [calendar, location, selectedCalendar, selectedDateKey, viewMode, visibleMonth, visibleWeekDateKey]);

  const selectedSky = selectedDateKey ? calendarSkyForDay(sky, selectedDateKey, location) : null;
  const seasonReference = useMemo(() => selectedDateKey
    ? selectedSky?.generatedAt ?? skyDateTimeFromInput(selectedDateKey, location, true).toISOString()
    : undefined, [selectedDateKey, selectedSky?.generatedAt, location]);
  // Depend on the season boundaries, not each live clock tick, when fetching
  // its lunar milestones. Labels and prose still share the exact Sky instant.
  const selectedSeasonWindow = useMemo(() => sunIngressSeasonWindow(selectedDateKey ?? "", [
    ...(calendar?.events ?? []), ...(selectedCalendar?.events ?? [])
  ], seasonReference), [calendar, selectedCalendar, selectedDateKey, seasonReference]);
  const seasonStartsAt = selectedSeasonWindow?.startsAt;
  const seasonEndsAt = selectedSeasonWindow?.endsAt;

  useEffect(() => {
    if (!enableLunarArcContent || !seasonStartsAt || !seasonEndsAt) {
      setSeasonEvents([]);
      return;
    }

    let cancelled = false;

    // Clear the previous selection before loading; never carry a season across
    // location/date changes or substitute static dates while facts are absent.
    setSeasonEvents([]);

    // The day and week surfaces intentionally load a seven-day calendar for a
    // fast first paint. Fetch only the season's lunation/station feed so the
    // season chip can still name its New and Full Moon without calculating an
    // additional 42-day visual calendar.
    loadSeasonEvents(
      location,
      new Date(seasonStartsAt),
      new Date(seasonEndsAt)
    )
      .then((events) => {
        if (!cancelled) {
          setSeasonEvents(events.filter((event) => (
            event.type === "lunation"
            && event.startsAt >= seasonStartsAt
            && event.startsAt < seasonEndsAt
          )));
        }
      })
      .catch((error) => {
        console.warn("Zodiac season lunar milestones failed to load.", error);

        if (!cancelled) {
          setSeasonEvents([]);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [location, seasonStartsAt, seasonEndsAt]);

  const selectedDay = useMemo(() => (
    calendar?.days.find((day) => day.dateKey === selectedDateKey)
    ?? selectedCalendar?.days.find((day) => day.dateKey === selectedDateKey)
    ?? null
  ), [calendar, selectedCalendar, selectedDateKey]);

  const zone = calendar?.timeZone ?? location.timeZone ?? "UTC";
  const currentDateKey = todayKey(zone);
  const monthParts = formatMonthParts(visibleMonth);
  const visibleWeekAnchor = calendar?.days.find((day) => day.dateKey === visibleWeekDateKey)
    ?? calendar?.days.find((day) => day.inMonth)
    ?? calendar?.days[0]
    ?? null;
  const visibleWeekAnchorIndex = calendar?.days.findIndex((day) => day.dateKey === visibleWeekAnchor?.dateKey) ?? -1;
  const selectedWeekDays = visibleWeekAnchorIndex >= 0 && calendar
    ? calendar.days.slice(visibleWeekAnchorIndex - (visibleWeekAnchorIndex % 7), visibleWeekAnchorIndex - (visibleWeekAnchorIndex % 7) + 7)
    : [];
  const generatedContentRequest = useMemo(() => {
    if (!calendar) {
      return null;
    }

    const visibleDays = viewMode === "month"
      ? calendar.days.filter((day) => day.inMonth)
      : selectedWeekDays;
    const visibleEvents = viewMode === "weekly"
      ? selectedWeekDays.flatMap((day, index) => weeklyWriteupEvents(day, selectedWeekDays[index - 1] ?? null))
      : viewMode === "month"
        ? monthTransitCardEvents(calendar.days)
        : [
            ...weekTransitCardEvents(selectedWeekDays),
            ...(selectedDay
              ? daySurfaceEvents(
                selectedDay,
                selectedWeekDays[selectedWeekDays.findIndex((day) => day.dateKey === selectedDay.dateKey) - 1] ?? null
              )
              : [])
          ];
    const selectedEvents = selectedDay?.events ?? [];
    const editorialEvents = Array.from(new Map([
      ...calendar.events,
      ...(selectedCalendar?.events ?? [])
    ].map((event) => [event.id, event])).values());
    const contentKeys = [
      ...calendarPassageRequestKeys(visibleDays.map(day => day.dateKey), zone),
      ...calendarTransitionPhraseKeys,
      ...visibleEvents.flatMap(calendarEventGeneratedContentKeys),
      ...selectedEvents.flatMap(calendarEventGeneratedContentKeys),
      ...skyDailySummaryFields.map(field => field.key),
      ...editorialEvents.flatMap(event => event.type === 'ingress' && event.planet === 'Sun' && event.fromSign && (event.toSign || event.sign)
        ? [calendarSeasonTransitionSummaryKey(event.fromSign, (event.toSign || event.sign)!)] : []),
      ...(selectedDay ? lunarDayGeneratedContentKeys(selectedDay, editorialEvents) : []),
      ...["new-moon", "waxing-crescent", "first-quarter", "waxing-gibbous", "full-moon", "disseminating", "last-quarter", "balsamic"]
        .map((phase) => `fallback-hook/moon-phase/${phase}`),
      ...visibleDays.flatMap((day) => {
        const snapshot = day.dateKey === selectedDateKey && selectedSky ? lunarSnapshot(selectedSky) : null;
        const exact = day.events.find(item => item.type === "lunation");
        const phaseKey = calendarPhaseContentKey(exact ? lunationDisplayLabel(exact)
          : snapshot?.name ?? calendarPhaseLabelForDay(day, calendar.days));
        const phaseSign = exact?.sign ?? snapshot?.moonSign ?? day.moonSign;
        const seasonSignForDay = sunIngressSeasonSign(day.dateKey, calendar.events);
        return [
          ...cmsSurfaceKeys.calendarDay("moon", snapshot?.moonSign ?? day.moonSign),
          ...cmsSurfaceKeys.calendarDay("phase", phaseKey),
          ...cmsSurfaceKeys.calendarDay("continuation", day.moonSign),
          moonContinuationSummaryKey(day.moonSign),
          moonSignTransitionKey(day.moonSign, nextZodiacSignName(day.moonSign)),
          ...(seasonSignForDay
            ? calendarSeasonTransitionKeys(seasonSignForDay, nextZodiacSignName(seasonSignForDay))
            : []),
          `fallback-hook/moon-phase/${phaseKey}`,
          `fallback-hook/moon-phase/${phaseKey}/${slugContentPart(phaseSign)}`,
          ...(viewMode === "weekly" ? [
            `authored/calendar-weekly-moon/${slugContentPart(day.moonSign)}`,
            ...[2, 3, 4].map((variant) => `authored/calendar-weekly-moon/${slugContentPart(day.moonSign)}/variant-${variant}`)
          ] : []),
          ...(seasonSignForDay ? [`fallback-hook/zodiac-season/${slugContentPart(seasonSignForDay)}`] : []),
          ...day.events.flatMap((event) => {
            if (event.type !== "lunation" || !event.sign || !/^(New|Full) Moon\b/i.test(event.title)) return [];
            const phase = event.eclipseType === "lunar" || /full moon/i.test(event.title) ? "full-moon" : "new-moon";
            return [`authored/sky-lunation-macro/${phase}/${slugContentPart(event.sign)}`];
          })
        ];
      })
    ].filter((contentKey) => (
      // Signed-off Studio exact revisions can supersede their bundled baseline.
      // Keep requesting these keys even when local approved prose is available.
      /^sky\.(aspect|station|retrograde)\./u.test(contentKey) || contentKey.startsWith("authored/sky-lunation-macro/") || contentKey.startsWith("authored/station/") || !fallbackArchitectureV3AuthoredContentForKey(contentKey)
    ));
    const firstDate = visibleDays[0]?.dateKey ?? selectedDateKey;
    const lastDate = visibleDays.at(-1)?.dateKey ?? selectedDateKey;
    const locationKey = `${location.latitude.toFixed(3)},${location.longitude.toFixed(3)},${calendar.timeZone}`;

    return {
      cacheKey: `${locationKey}:${viewMode}:${firstDate}:${lastDate}`,
      contentKeys: Array.from(new Set(contentKeys.filter(Boolean))).sort()
    };
  }, [calendar, location.latitude, location.longitude, selectedCalendar, selectedDateKey, selectedDay, selectedSky, selectedWeekDays, viewMode]);
  const generatedContentRequestSignature = generatedContentRequest
    ? `${generatedContentRequest.cacheKey}:${generatedContentRequest.contentKeys.join("|")}`
    : "";

  useEffect(() => {
    if (generatedContentRequest && calendarDetailState === "ready") {
      onGeneratedContentRequest?.(generatedContentRequest);
    }
  }, [generatedContentRequestSignature, calendarDetailState, onGeneratedContentRequest]);

  // Basic facts can paint the date controls. Reveal writing only after the
  // full event set and its Studio request have resolved, including on navigation.
  // A revalidation of that same request keeps the already loaded reading visible.
  const contentResolved = !onGeneratedContentRequest
    || calendarContentRequestResolved(generatedContentRequest, resolvedContentRequest);
  const readingState: "loading" | "ready" | "error" = moonContentState === "error" || calendarDetailState === "error" ? "error"
    : moonContentReady && calendarDetailState === "ready" && contentResolved ? "ready" : "loading";
  const readingReady = readingState === "ready";
  const dayReadingState: "loading" | "ready" | "error" = readingState === "error" || skyState === "error" ? "error"
    : readingReady && selectedSky && skyState === "ready" ? "ready" : "loading";

  useEffect(() => {
    if (status === "ready" && (viewMode === "week" ? dayReadingState === "ready" : readingReady)) {
      const frame = requestAnimationFrame(() => readingMeasurement.current?.("ready"));
      return () => cancelAnimationFrame(frame);
    }
  }, [status, viewMode, dayReadingState, readingReady]);

  const moonCycleFacts = useMemo(() => {
    if (!calendar) return new Map<string, CalendarMoonCycleFacts>();
    return calendarMoonCycleFactsForDays(
      calendar.days,
      [...(calendar.cycleEvents ?? []), ...calendar.events],
      zone
    );
  }, [calendar, zone]);

  const moonResolvedByDate = useMemo(() => {
    if (!calendar || calendarDetailState !== "ready" || !moonContentReady) return new Map();
    return calendarMoonResolvedByDate(calendar.days, moonCycleFacts, generatedContent);
  }, [calendar, calendarDetailState, generatedContent, moonCycleFacts, moonContentReady, contentVersion]);

  const weeklyRangeLabel = formatWeeklyRange(selectedWeekDays, calendar?.timeZone ?? location.timeZone ?? "UTC");
  const arcEvents = useMemo(() => {
    const eventsById = new Map<string, LunarCalendarEvent>();

    for (const event of [
      ...(calendar?.events ?? []),
      ...(selectedCalendar?.events ?? []),
      ...seasonEvents
    ]) {
      eventsById.set(event.id, event);
    }

    return [...eventsById.values()];
  }, [calendar, seasonEvents, selectedCalendar]);
  const lunar = selectedSky && lunarSnapshot(selectedSky);
  // The date strip, accessible labels and card must describe one snapshot.
  // An ingress later in the day is an event, not the current position.
  const atSelectedTime = (day: LunarCalendarDay) => day.dateKey === selectedDateKey && lunar
    ? { ...day, moonSign: lunar.moonSign, moonSignGlyph: signGlyphs[lunar.moonSign] ?? day.moonSignGlyph,
        moonPhase: lunar.name, illumination: lunar.illumination }
    : day;
  const readingDay = selectedDay && atSelectedTime(selectedDay);
  const sunSummary = calendarSunSummary(selectedSky, generatedContent, selectedDay?.events);
  const previousSelectedDay = selectedCalendar && selectedDay
    ? selectedCalendar.days[selectedCalendar.days.findIndex((day) => day.dateKey === selectedDay.dateKey) - 1] ?? null
    : null;
  const selectedDaySurfaceEvents = selectedDay
    ? daySurfaceEvents(selectedDay, previousSelectedDay)
    : [];
  const editorialEvents = readingEvent ? [...selectedDaySurfaceEvents, readingEvent] : selectedDaySurfaceEvents;
  // Moon ingresses and Lilith stations use their dedicated writing before the transit fallback.
  const needsTransitMatrix = moonContentReady && editorialEvents.some(event =>
    !(event.type === "ingress" && event.planet === "Moon") && !isLilithStationEvent(event) && calendarV9TransitFacts(event));
  const needsAspectRegistry = moonContentReady && editorialEvents.some(event =>
    event.type === "aspect" && event.planets && event.aspect);

  useEffect(() => {
    if (!needsTransitMatrix || knowledgeMatrixV9) return;
    let active = true;

    void loadKnowledgeMatrixV9Runtime()
      .then((resolver) => {
        if (active) setKnowledgeMatrixV9(resolver);
      })
      .catch((error) => {
        console.warn("Calendar V9 transit copy could not load; keeping the existing package fallback.", error);
      });

    return () => {
      active = false;
    };
  }, [needsTransitMatrix, knowledgeMatrixV9]);

  useEffect(() => {
    if (!needsAspectRegistry || approvedExactSkyAspectLookup) return;
    let active = true;

    void import("../../content/skyRegistry")
      .then((registry) => {
        if (active) {
          setApprovedExactSkyAspectLookup(() => registry.approvedExactSkyAspectCopy);
          setComposedSkyCalendarCardLookup(() => registry.skyCalendarComposedCard);
        }
      })
      .catch((error) => {
        console.warn("Calendar exact Sky aspect registry could not load; keeping the approved fallback tiers.", error);
      });

    return () => {
      active = false;
    };
  }, [needsAspectRegistry, approvedExactSkyAspectLookup]);

  const selectedDayEventCards = selectedDaySurfaceEvents.map<CalendarDayEventCard>((event) => {
    const editorial = calendarEventEditorialContent(
      event,
      generatedContent,
      zone,
      knowledgeMatrixV9,
      approvedExactSkyAspectLookup,
      composedSkyCalendarCardLookup
    );
    const kind = calendarKindFromEvent(event);
    return {
      event,
      kind,
      isKey: kind === "key",
      contentKey: editorial.contentKey,
      title: editorial.headline ?? event.title,
      excerpt: calendarEventExcerpt(event, generatedContent, editorial.eventCopy),
      meta: formatCompactEventTime(event.startsAt, zone)
    };
  }).filter((card) => card.kind !== "moon" || Boolean(card.excerpt));
  for (const period of selectedDay ? calendarVoidPeriods(selectedDay) : []) {
    if (!selectedDay || !period.startsAt) continue;
    selectedDayEventCards.push({
      event: {
        id: period.eventId ?? `void-${period.startsAt}`,
        type: "void",
        title: "Moon void of course",
        startsAt: period.startsAt,
        endsAt: period.until,
        dateKey: selectedDay.dateKey,
        glyph: "VOC",
        primary: false,
        planet: "Moon",
        sign: period.sign,
        fromSign: period.sign,
        toSign: period.nextSign
      },
      kind: "void" as const,
      isKey: false,
      title: "Moon void of course",
      excerpt: voidCourseDescription(selectedDay, period, zone),
      meta: formatVoidCourseDetailWindow(period, zone) || "All day"
    });
  }
  const selectedSeasonTransits = selectedDay
    ? seasonLongTransits({
      dateKey: selectedDay.dateKey,
      dayEvents: selectedDay.events,
      rangeEvents: arcEvents,
      skyPositions: selectedSky?.positions
    }).map((row) => ({
      id: row.id,
      glyph: row.glyph,
      title: row.title,
      meta: row.endsAt
        ? `${row.retrograde ? "Rx" : "direct"} ${formatEventDateMonthDay(row.endsAt, zone)}`
        : row.retrograde
          ? "Rx"
          : "direct",
      retrograde: row.retrograde,
      event: row.event
    }))
    : [];
  const selectedDayJournalEvent = selectedDay
    ? ([...selectedDaySurfaceEvents, ...selectedDay.events].find((event) => journalTypeForEvent(event)
      && (event.type !== "ingress" || event.planet !== "Sun"
        || (seasonReference !== undefined && Date.parse(event.startsAt) <= Date.parse(seasonReference))))
      ?? null)
    : null;
  const selectedPrimaryLunation = selectedDay ? primaryLunationForDay(selectedDay) : undefined;
  const phaseEvent = selectedPrimaryLunation ?? selectedDay?.events.find(event => event.type === "lunation");
  // A dated article belongs on its event card. Keep the overview available
  // when that card is absent or the reading is a reusable phase passage.
  const phaseSource = phaseEvent ? resolveLunationReaderSource(phaseEvent, generatedContent, zone) : null;
  const datedCardKey = phaseEvent && phaseSource?.body
    && phaseSource.contentKey === datedLunationContentKey(phaseEvent)
    && selectedDayEventCards.some(card => card.event.id === phaseEvent.id && card.excerpt)
    ? phaseSource.contentKey : undefined;
  const phaseJournal = phaseEvent ? resolveLunarJournal(phaseEvent, generatedContent) : null;
  const selectedDayPhase = phaseEvent ? lunationDisplayLabel(phaseEvent)
    : lunar?.name ?? (selectedDay && calendar ? calendarPhaseLabelForDay(selectedDay, calendar.days) : null);
  const selectedDayPhaseSign = phaseEvent?.sign ?? lunar?.moonSign ?? readingDay?.moonSign ?? "";
  const selectedMoonWriting = readingDay && calendarDetailState === "ready" && moonContentReady
    ? moonWritingForDay(readingDay, generatedContent,
        calendarMoonCycleFallbackPiece(readingDay, moonCycleFacts.get(readingDay.dateKey), generatedContent), zone)
        .filter(piece => piece.contentKey !== datedCardKey)
    : [];
  const selectedDayBodyPresentation = {
    main: calendarMoonWritingParagraphs(selectedMoonWriting),
    prompt: null
  };
  const readingVoidPeriod = readingEvent?.type === "void" && selectedDay
    ? calendarVoidPeriods(selectedDay).find(period => period.startsAt === readingEvent.startsAt)
    : undefined;
  const readingJournal = readingEvent
    && (readingAsJournal || !(readingEvent.type === "lunation" && resolveLunationReaderSource(readingEvent, generatedContent)))
    ? resolveLunarJournal(readingEvent, generatedContent, readingAsJournal) : null;
  const readingEditorial = readingEvent
    ? calendarEventEditorialContent(
      readingEvent,
      generatedContent,
      zone,
      knowledgeMatrixV9,
      approvedExactSkyAspectLookup,
      composedSkyCalendarCardLookup
    )
    : null;
  const selectedPackagePhase = selectedDay && selectedDayPhase
    ? (() => {
        try {
          const rendered = calendarFallbackRendererV3.renderCalendarPhase({
            phase: calendarPhaseContentKey(selectedDayPhase),
            sign: slugContentPart(selectedDayPhaseSign)
          });

          return {
            headline: rendered.headline,
            body: rendered.phaseSignSpecificity === "exact-reviewed" ? rendered.body.trim() : ""
          };
        } catch (error) {
          if (error instanceof FallbackV3SourceGapError) return null;
          throw error;
        }
      })()
    : null;
  const handleViewModeChange = (nextMode: LunarCalendarViewMode) => {
    if (nextMode === viewMode) return;
    setViewMode(nextMode);
    updateCalendarRouteUrl(nextMode, selectedDateKey || visibleWeekDateKey);
  };
  function handleSelectDate(dateKey: string, options?: { openSlideout?: boolean }) {
    setSelectedDateKey(dateKey);
    setVisibleWeekDateKey(dateKey);
    if (!dateKeyInMonth(dateKey, visibleMonth)) {
      setVisibleMonth(monthAnchorFromDateKey(dateKey, location.timeZone || "UTC"));
    }
    updateCalendarRouteUrl(viewMode, dateKey);
    const openSlideout = options?.openSlideout ?? (viewMode === "month" || viewMode === "weekly");
    if (openSlideout) {
      setReadingEvent(null);
      setDaySlideoutOpen(true);
    }
  }
  function handleDayKeyDown(event: KeyboardEvent<HTMLButtonElement>, dateKey: string) {
    const offset = event.key === "ArrowLeft"
      ? -1
      : event.key === "ArrowRight"
        ? 1
        : event.key === "ArrowUp"
          ? -7
          : event.key === "ArrowDown"
            ? 7
            : 0;

    if (!offset) return;

    event.preventDefault();
    const nextDateKey = dateKeyFromUtcTime(dayKeyToUtcTime(dateKey) + offset * 86_400_000);
    handleSelectDate(nextDateKey, { openSlideout: daySlideoutOpen });
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>(`[data-calendar-date="${nextDateKey}"]`)?.focus();
    });
  }
  const handleToday = () => {
    const nextDateKey = todayKey(location.timeZone || "UTC");

    setSelectedDateKey(nextDateKey);
    setVisibleWeekDateKey(nextDateKey);
    setVisibleMonth(monthAnchorFromDateKey(nextDateKey, location.timeZone || "UTC"));
    updateCalendarRouteUrl(viewMode, nextDateKey);
  };
  const handleCalendarNavigation = (direction: -1 | 1) => {
    if (viewMode === "week") {
      const nextDateKey = dateKeyFromUtcTime(dayKeyToUtcTime(selectedDateKey || visibleWeekDateKey) + direction * 86_400_000);

      setSelectedDateKey(nextDateKey);
      setVisibleWeekDateKey(nextDateKey);
      setVisibleMonth(monthAnchorFromDateKey(nextDateKey, location.timeZone || "UTC"));
      updateCalendarRouteUrl(viewMode, nextDateKey);
      return;
    }

    if (viewMode === "weekly") {
      const nextWeekDateKey = dateKeyFromUtcTime(dayKeyToUtcTime(visibleWeekDateKey) + direction * 7 * 86_400_000);

      setVisibleWeekDateKey(nextWeekDateKey);
      setVisibleMonth(monthAnchorFromDateKey(nextWeekDateKey, location.timeZone || "UTC"));
      const nextDateKey = selectedDateKey
        ? dateKeyFromUtcTime(dayKeyToUtcTime(selectedDateKey) + direction * 7 * 86_400_000)
        : nextWeekDateKey;
      setSelectedDateKey(nextDateKey);
      updateCalendarRouteUrl(viewMode, nextDateKey);
      return;
    }

    const nextMonth = addMonths(visibleMonth, direction);

    setVisibleMonth(nextMonth);
    const nextDateKey = `${nextMonth.toISOString().slice(0, 7)}-01`;
    setVisibleWeekDateKey(nextDateKey);
    setSelectedDateKey(nextDateKey);
    updateCalendarRouteUrl(viewMode, nextDateKey);

  };
  const seasonDateKey = selectedDateKey || currentDateKey;
  const seasonSign = sunIngressSeasonSign(seasonDateKey, arcEvents, seasonReference);
  const seasonWindow = selectedSeasonWindow;
  const seasonDaysAway = seasonWindow
    ? calendarDateKeyDistance(seasonDateKey, seasonWindow.end)
    : null;
  const seasonDaysLeft = seasonDaysAway == null ? null : Math.max(0, seasonDaysAway);
  const openEventReading = (event: LunarCalendarEvent) => {
    setReadingAsJournal(false);
    // A void period belongs to the selected Calendar day, even when it began the night before.
    if (onOpenTransit && event.type !== "void" && (event.type === "aspect" || calendarSkyEventRoute(event))) {
      setReadingEvent(null);
      setDaySlideoutOpen(false);
      onOpenTransit(event);
      return;
    }
    setReadingEvent(event);
    setDaySlideoutOpen(false);
  };
  const openDayGroupEvent = (event: LunarCalendarEvent, dateKey: string) => {
    handleSelectDate(dateKey);
    if (onOpenTransit) openEventReading(event);
  };
  const activeSeasonEvent = arcEvents.find((event) => (
    event.type === "ingress" && event.planet === "Sun" && (event.toSign ?? event.sign) === seasonSign
  ));
  const openSeasonReading = () => {
    if (activeSeasonEvent) openEventReading(activeSeasonEvent);
  };
  const journalFor = (event: LunarCalendarEvent | null | undefined) => {
    if (!event) return null;
    const journal = resolveLunarJournal(event, generatedContent, true);
    if (!journal) return null;
    const seen = new Set<string>();
    const blocks = journal.blocks.filter(block => {
      if (block.type !== "prompt" && block.type !== "tarot") return true;
      const text = block.text?.trim();
      if (!text) return false;
      const key = `${block.type}:${text}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return blocks.length ? { event, blocks } : null;
  };
  const checkInJournal = checkInOpen
    ? journalFor(selectedDayJournalEvent ?? selectedPrimaryLunation) ?? journalFor(activeSeasonEvent)
    : null;
  const journalAction = (event: LunarCalendarEvent | null, dateKey: string) => {
    if (!event || !journalFor(event)) return null;
    return <CalendarEntryButton label={`${event.title} journal`} onClick={() => {
      if (dateKey !== selectedDateKey) handleSelectDate(dateKey);
      setReadingAsJournal(true);
      setReadingEvent(event);
      setDaySlideoutOpen(false);
    }} />;
  };
  const selectedDaySkyParagraphs = selectedDayBodyPresentation.main;
  const phaseKey = selectedDayPhase && calendarPhaseContentKey(selectedDayPhase);
  // A generic sign passage is not a Moon phase reading. Only use a dedicated
  // phase entry when the date has no corresponding journal or lunation article.
  const phaseEntry = phaseKey && !phaseSource && !phaseJournal
    ? resolveCmsSurfaceOverride(generatedContent, [cmsSurfaceKeys.calendarDay("phase", phaseKey)[0]]) : null;
  const phaseSignEntry = phaseKey && !phaseSource && !phaseJournal
    ? resolveCmsSurfaceOverride(generatedContent, [
      `fallback-hook/moon-phase/${phaseKey}/${slugContentPart(selectedDayPhaseSign)}`
    ]) : null;
  const phaseFacts = selectedSky && lunar
    ? lunarReadingFacts(lunar, selectedSky.generatedAt, zone, phaseEvent) : null;
  const phaseText = phaseSource ? phaseSource.body : phaseJournal
    ? lunarJournalSkyBlurbs(phaseJournal.blocks, 2).join(" ")
    : [phaseEntry?.body, phaseSignEntry?.body, selectedPackagePhase?.body,
      phaseKey && !phaseEntry?.unavailable && !isEclipseLunation(phaseEvent) ? calendarPhaseReadings[phaseKey] : undefined
    ].find(body => body?.trim() && (phaseEvent || !/\b(?:arrives|occurs|is exact|takes place) today\b/i.test(body)));
  const phaseDetail = [phaseText?.trim(), phaseFacts?.exact].filter(Boolean).join("\n\n");
  const selectedDaySkyTitle = phaseEvent?.title
    ?? (selectedPackagePhase?.body ? selectedPackagePhase?.headline : undefined)
    ?? (selectedDayPhase
      ? calculatedPhaseTitle(selectedDayPhase, selectedDayPhaseSign)
      : selectedDay
        ? titleForDay(selectedDay)
        : "");
  // An exact phase may have occurred in the previous sign earlier today.
  // Read the sign at the selected instant, independently of the phase event.
  const selectedMoonSign = lunar?.moonSign ?? readingDay?.moonSign ?? "";
  const signEntry = selectedMoonSign
    ? resolveCmsSurfaceOverride(generatedContent, [cmsSurfaceKeys.calendarDay("moon", selectedMoonSign)[0]]) : null;
  const signText = signEntry ? signEntry.body.trim() : selectedMoonSign
    ? skyDailySummaryParts({ moon: { sign: selectedMoonSign }, moonIsVoid: false }, generatedContent, { openingOnly: true })
        .map(part => part.text).join("").trim()
    : "";
  const selectedLunarDayNumber = selectedDay && calendar
    ? calendarLunarDayNumber(selectedDay, [...(calendar.cycleEvents ?? []), ...calendar.events])
    : null;
  const assembledPassages = useCalendarPassages(calendar, (viewMode === "month" ? calendar?.days ?? [] : selectedWeekDays).map(day => day.dateKey), selectedDateKey || currentDateKey, location, generatedContent, moonContentRetry);
  const weeklyDayParagraphs = calendarWeeklyDayParagraphs(assembledPassages.weekly?.body, selectedWeekDays, zone);
  const selectedAssembledPassage = selectedDay ? assembledPassages.daily.get(selectedDay.dateKey) : undefined;
  const seasonGlyph = seasonSign ? signGlyphs[seasonSign] : undefined;
  const dayPanelProps = selectedDay ? {
    editHref: studioPassageEditHref({ surface: 'calendar', date: selectedDay.dateKey, timeZone: zone,
      sourceKey: calendarPassageKey('daily', selectedDay.dateKey, zone) }),
    checkInEntry: checkInData.value,
    contentState: assembledPassages.error ? "error" as const : assembledPassages.loading ? "loading" as const : dayReadingState,
    onRetryContent: retryCalendarContent,
    dateKey: selectedDay.dateKey,
    dateLine: formatSlideoutDate(selectedDay, zone),
    elementClass: elementClassForSign(selectedMoonSign),
    elementTag: signElements[selectedMoonSign],
    events: selectedDayEventCards,
    phaseLabel: selectedDayPhase?.replace(/^(?!New Moon$|Full Moon$)(.+) Moon$/i, "$1"),
    moonSignReading: selectedMoonSign ? {
      sign: selectedMoonSign, glyph: signGlyphs[selectedMoonSign], body: signText === phaseText?.trim() ? "" : signText
    } : undefined,
    phaseReading: phaseDetail ? {
      body: phaseDetail,
      preview: datedCardKey ? "" : phaseText ? calendarReadingPreview(phaseText) : phaseFacts?.exact,
      snapshot: phaseFacts?.snapshot,
      onOpen: phaseEvent && (phaseSource || phaseJournal) ? () => {
        // The Calendar journal has its own text and prompts. The Sky event
        // route may instead open a general quarter-Moon article.
        if (phaseSource) return openEventReading(phaseEvent);
        setReadingAsJournal(false);
        setReadingEvent(phaseEvent);
      } : undefined
    } : undefined,
    isToday: selectedDay.dateKey === currentDateKey,
    seasonLabel: seasonSign ? `${seasonGlyph ? `${seasonGlyph}\uFE0E ` : ""}${seasonSign} season` : undefined,
    metaLine: [
      `${lunar?.illumination ?? selectedDay.illumination}% lit`,
      selectedLunarDayNumber ? `Lunar day ${selectedLunarDayNumber}` : null,
      phaseEvent ? `Exact${phaseEvent.sign && phaseEvent.sign !== selectedMoonSign ? ` in ${phaseEvent.sign}` : ""} at ${formatEventTime(phaseEvent.startsAt, zone)}` : null,
      phaseEvent && lunar && calendarPhaseContentKey(lunar.name) !== phaseKey
        ? `${calculatedPhaseTitle(lunar.name, lunar.moonSign)} at ${formatEventTime(selectedSky!.generatedAt, zone)}` : null
    ].filter(Boolean).join(" · "),
    onCheckIn: () => setCheckInOpen(true),
    onOpenEvent: openEventReading,
    planningTimeZone: linkedReading ? undefined : zone,
    planningLocation: location,
    paragraphs: selectedAssembledPassage?.paragraphs ?? selectedDaySkyParagraphs,
    moonPassages: selectedAssembledPassage ? [] : selectedMoonWriting.map((piece) => ({
      contentKey: piece.contentKey,
      paragraphs: textParagraphs(piece.body),
      role: piece.role
    })),
    phaseEmoji: selectedDayPhase ? moonPhaseEmoji(selectedDayPhase) : undefined,
    prompt: selectedDayBodyPresentation.prompt ?? undefined,
    seasonTransits: selectedSeasonTransits,
    sky: selectedSky,
    sunSummary: selectedAssembledPassage ? [] : sunSummary,
    title: selectedDaySkyTitle
  } : null;
  const monthLegendNew = calendar?.days.find((day) => (
    day.inMonth && day.events.some((event) => event.type === "lunation" && /new moon/i.test(event.title))
  ));
  const monthLegendFull = calendar?.days.find((day) => (
    day.inMonth && day.events.some((event) => event.type === "lunation" && /full moon/i.test(event.title))
  ));
  const monthLegendQuarter = calendar?.days.find((day) => (
    day.inMonth && isExactQuarterMoonDay(day)
  ));
  const seasonProps = seasonSign ? {
    daysLeft: seasonDaysLeft,
    glyph: signGlyphs[seasonSign] ?? "",
    onClick: openSeasonReading,
    sign: seasonSign
  } : null;
  const seasonPill = seasonProps && <CalendarSeasonPill {...seasonProps} />;

  return (
    <section className={`lunar-calendar-view is-${viewMode}`} aria-label="Lunar calendar">
      <header className="lunar-calendar-header">
        <div className="lunar-calendar-title-row">
          <h1>
            {viewMode === "weekly" && selectedWeekDays.length > 0 ? (
              <span>{formatCalendarWeekHead(selectedWeekDays, zone)}</span>
            ) : viewMode === "week" && selectedDay ? (
              <span>{formatCalendarDayHead(selectedDay, zone)}</span>
            ) : (
              <>
                <span>{abbreviateMonthName(monthParts.month)}</span>
                {" "}<em>{monthParts.year}</em>
              </>
            )}
          </h1>
          <div className="lunar-calendar-controls" aria-label={`Calendar ${calendarNavUnit(viewMode)} controls`}>
            <button type="button" aria-label={`Previous ${calendarNavUnit(viewMode)}`} onClick={() => handleCalendarNavigation(-1)}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            {selectedDateKey !== currentDateKey && (
              <button type="button" aria-label="Today" className="lunar-calendar-controls__today" onClick={handleToday}>
                <RotateCcw size={16} aria-hidden="true" />
              </button>
            )}
            <button type="button" aria-label={`Next ${calendarNavUnit(viewMode)}`} onClick={() => handleCalendarNavigation(1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
          {viewMode !== "week" && seasonProps && <CalendarSeasonPill {...seasonProps} inHeader />}
        </div>
        <div className="lunar-calendar-header-actions">
          <SegmentedControl
            ariaLabel="Calendar view"
            className="lunar-calendar-segmented"
            id="lunar-calendar-view"
            options={viewModeOptions}
            panelId="lunar-calendar-view-panel"
            value={viewMode}
            onChange={handleViewModeChange}
          />
          <button
            aria-label={subscribed ? "Calendar subscription link" : "Add to your calendar"}
            className="lunar-calendar-subscribe"
            onClick={() => setSubscribeOpen(true)}
            type="button"
          >
            {subscribed ? <CalendarCheck size={18} aria-hidden="true" /> : <CalendarPlus size={18} aria-hidden="true" />}
          </button>
        </div>
      </header>

      <PageLoadState scope="page" what={viewMode === "month" ? "This month" : viewMode === "weekly" ? "This week" : "This day"}
        failed={status === "error"} pending={calendarLoading} onRetry={() => setRetryNonce(value => value + 1)}>
        {calendarLoading && <CalendarLoading month={visibleMonth} dateKey={viewMode === "month" ? selectedDateKey : visibleWeekDateKey} view={viewMode} />}
      </PageLoadState>

      {calendar && status === "ready" && !calendarLoading && (
        <div
          className={`lunar-calendar-body is-${viewMode}`}
          id="lunar-calendar-view-panel"
          role="tabpanel"
          aria-labelledby={`lunar-calendar-view-${viewMode}-tab`}
        >
      {viewMode === "week" && selectedDay && (
        <div className="lunar-calendar-week-view">
          <CalendarWeekStrip
            calendarDays={calendar.days}
            currentDateKey={currentDateKey}
            days={selectedWeekDays.map(atSelectedTime)}
            onKeyDown={handleDayKeyDown}
            onSelect={handleSelectDate}
            selectedDateKey={selectedDateKey}
            zone={zone}
          />

          {!dayPanelProps && seasonPill}
          {dayPanelProps && (
            <CalendarDayPanel
              {...dayPanelProps}
              season={seasonProps && <CalendarSeasonPill {...seasonProps}
                ingress={seasonWindow?.sign === seasonProps.sign ? { startsAt: seasonWindow.startsAt, timeZone: zone }
                  : activeSeasonEvent ? { startsAt: activeSeasonEvent.startsAt, timeZone: zone } : undefined} />}
              embedded
            />
          )}
        </div>
      )}

      {viewMode === "weekly" && (
        <div className="lunar-weekly-view">
          <CalendarWeekStrip
            calendarDays={calendar.days}
            currentDateKey={currentDateKey}
            days={selectedWeekDays.map(atSelectedTime)}
            onKeyDown={handleDayKeyDown}
            onSelect={handleSelectDate}
            selectedDateKey={selectedDateKey}
            zone={zone}
          />
          {seasonPill}
          {!readingReady && (readingState === "loading"
            ? <PageLoading compact message="Loading this week’s readings…" />
            : <PageLoadError message="This week’s readings could not load." onRetry={retryCalendarContent} />)}
          {readingReady && assembledPassages.weekly && !weeklyDayParagraphs && <section className="calendar-day-group" aria-label="Weekly overview"><div className="calendar-day-group__blurb"><CalendarPassageProse text={assembledPassages.weekly.body} /></div></section>}
          {assembledPassages.loading && <PageLoading compact message="Loading published passages…" />}
          {assembledPassages.error && <PageLoadError message="Published passages could not load." onRetry={retryCalendarContent} />}
          {readingReady && !assembledPassages.loading && !assembledPassages.error && <CalendarDayGroupList label={`Day-by-day astrology for ${weeklyRangeLabel}`}>
            {calendarMoonWritingSequenceWithoutRepeat(selectedWeekDays, (day) => {
              return moonWritingForDay(
                day,
                generatedContent,
                packagedWeeklyMoon(day, moonCycleFacts.get(day.dateKey), generatedContent, moonResolvedByDate),
                zone
              );
            }, (day) => calendarMoonCycleFallbackPiece(day, moonCycleFacts.get(day.dateKey), generatedContent)).map((moonPieces, index) => {
              const day = selectedWeekDays[index];
              const phase = calendarPhaseLabelForDay(day, calendar.days);
              const previousDay = index > 0 ? selectedWeekDays[index - 1] : null;
              const hasLunation = day.events.some((event) => event.type === "lunation" && event.dateKey === day.dateKey);
              const journalEvent = day.events.find((event) => journalTypeForEvent(event)) ?? null;
              const journal = journalEvent ? resolveLunarJournal(journalEvent, generatedContent) : null;
              const seasonJournal = (() => {
                const seasonStart = daySeasonStart(day);
                return seasonStart ? resolveLunarJournal(seasonStart, generatedContent) : null;
              })();
              const copy = weekDayGroupCopy(journal, seasonJournal, moonPieces);

              return (
                <CalendarDayGroup
                  dateKey={day.dateKey}
                  guidanceKey={weeklyDayParagraphs?.has(day.dateKey) ? assembledPassages.weekly?.contentKey : moonPieces[0]?.contentKey}
                  isSelected={day.dateKey === selectedDateKey}
                  isToday={day.dateKey === currentDateKey}
                  key={day.dateKey}
                  number={formatDayNumber(day, zone)}
                  numberClass={monthDiscClassName(day, day.dateKey === currentDateKey, false, day.dateKey === selectedDateKey, isEclipseDay(day))}
                  onOpenEvent={(event) => openDayGroupEvent(event, day.dateKey)}
                  onSelectDay={() => handleSelectDate(day.dateKey)}
                  journalAction={journalAction(journalEvent, day.dateKey)}
                  paragraphs={weeklyDayParagraphs?.get(day.dateKey) ?? assembledPassages.daily.get(day.dateKey)?.paragraphs ?? copy.paragraphs}
                  prompt={weeklyDayParagraphs?.has(day.dateKey) || assembledPassages.daily.has(day.dateKey) ? undefined : copy.prompt}
                  rows={buildCalendarDayGroupRows({
                    day,
                    previousDay,
                    phase,
                    zone,
                    includeSurfaceEvents: true,
                    showMoonRow: !hasLunation,
                    natalMoonSign,
                    seasonExcerpt: copy.seasonExcerpt,
                    generatedContent
                  })}
                  weekday={formatWeekdayLong(day, zone)}
                />
              );
            })}
          </CalendarDayGroupList>}
        </div>
      )}

      {viewMode === "month" && (
        <div className="lunar-calendar-layout">
          <div className="lunar-calendar-month-primary">
            <section className="lunar-calendar-grid-panel" aria-label={`${formatMonthLabel(visibleMonth)} lunar grid`}>
            <div className="lunar-calendar-weekdays" aria-hidden="true">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((weekday) => (
                <span key={weekday}>{weekday}</span>
              ))}
            </div>
            <div className="lunar-calendar-grid">
              {calendar.days.map((day, index) => {
                const weekStart = index - (index % 7);
                if (!calendar.days.slice(weekStart, weekStart + 7).some((weekDay) => weekDay.inMonth)) {
                  return null;
                }

                const isSelected = selectedDateKey === day.dateKey;
                const isToday = day.dateKey === currentDateKey;
                const cellDay = atSelectedTime(day);
                const dayPhase = calendarPhaseLabelForDay(cellDay, calendar.days);
                const previousDay = index > 0 ? calendar.days[index - 1] : null;
                const tooltipEvents = calendarDayTooltipEvents(day, previousDay);
                const tooltipLines = calendarDayTooltipLines(cellDay, tooltipEvents, zone, calendar.days);
                const mood = calendarMoodOf(checkInData.summaries[day.dateKey]);
                const moodIndex = checkInData.summaries[day.dateKey]?.mood;
                const dayLabel = [
                  ...tooltipLines,
                  ...(mood ? [`Check-in ${mood.label}`] : [])
                ].join(". ");
                const voidLabel = formatVoidCourseMonthChip(day, zone);
                const voidTooltipLabel = formatVoidCourseTooltip(day, zone);
                const display = monthCellDisplay(day.events);
                const seasonStart = daySeasonStart(day);
                const moonEnter = moonIngressEvent(day, previousDay);
                const journaled = Boolean(checkInData.summaries[day.dateKey]);
                const lunarReturn = isLunarReturnDay(day, previousDay, natalMoonSign);
                const eclipse = isEclipseDay(day);

                return (
                  <button
                    className={`lunar-calendar-day ${day.inMonth ? "" : "is-outside"} ${isSelected ? "is-selected" : ""} ${isToday ? "is-today" : ""} ${seasonStart ? "is-season-start" : ""}`}
                    key={day.dateKey}
                    type="button"
                    onClick={() => handleSelectDate(day.dateKey)}
                    onPointerEnter={(event) => setTooltipAnchor(event.currentTarget)}
                    onPointerLeave={(event) => { if (document.activeElement !== event.currentTarget) setTooltipAnchor(null); }}
                    onFocus={(event) => setTooltipAnchor(event.currentTarget)}
                    onBlur={() => setTooltipAnchor(null)}
                    onKeyDown={(event) => handleDayKeyDown(event, day.dateKey)}
                    data-calendar-date={day.dateKey}
                    aria-pressed={isSelected}
                    aria-current={isToday ? "date" : undefined}
                    aria-label={dayLabel}
                  >
                    <span className="lunar-calendar-day__top">
                      <span className={`lunar-calendar-day__number ${monthDiscClassName(day, isToday, Boolean(seasonStart), isSelected, eclipse)}`}>
                        {formatDayNumber(day, zone)}
                      </span>
                      <span className="lunar-calendar-day__lunar">
                        <span className={`lunar-calendar-day__moon lunar-moon-sign-glyph${moonEnter ? " is-enter" : ""}`}>
                          <AstroGlyph text={cellDay.moonSignGlyph} />
                        </span>
                        <span className={`lunar-moon-emoji${eclipse ? " is-eclipse" : ""}`} aria-hidden="true">{moonPhaseEmoji(dayPhase)}</span>
                      </span>
                    </span>
                    <span className="lunar-calendar-day__events">
                      {typeof moodIndex === "number" && (
                        <CalendarMoodChip mood={moodIndex} />
                      )}
                      {seasonStart && (
                        <span className="calendar-month-chip calendar-kind calendar-kind--season is-inverted" aria-hidden="true">
                          <AstroGlyph text={`☉→${signGlyphs[seasonStart.toSign ?? seasonStart.sign ?? ""] ?? ""}`} />
                          <span className="calendar-month-chip__text">{seasonStart.toSign ?? seasonStart.sign} season</span>
                        </span>
                      )}
                      {lunarReturn && (
                        <span className="calendar-month-chip calendar-kind calendar-kind--lunar-return" aria-hidden="true">☽</span>
                      )}
                      {journaled && (
                        <span className="calendar-month-chip calendar-month-journal" aria-hidden="true" title="Journal entry">
                          <span className="calendar-month-journal__mark" />
                        </span>
                      )}
                      {day.voidOfCourse && (
                        <span className="calendar-month-chip calendar-month-voc calendar-kind calendar-kind--void" title="Moon void of course" aria-hidden="true">
                          <span className="calendar-month-chip__voc">VOC</span>
                          {voidLabel ? <span className="calendar-month-chip__text">{voidLabel}</span> : null}
                        </span>
                      )}
                      {display.chips.map((event) => (
                        <CalendarMonthChip event={event} key={event.id} />
                      ))}
                      {display.dots.length > 0 && (
                        <span className="lunar-calendar-event-dots" aria-hidden="true">
                          {display.dots.map((event) => (
                            <span className={`lunar-calendar-aspect-dot is-${calendarMarkTone(event)}`} key={event.id} />
                          ))}
                        </span>
                      )}
                      {display.overflow > 0 && (
                        <span className="lunar-calendar-event-more" aria-hidden="true">+{display.overflow}</span>
                      )}
                    </span>
                    {!isSelected && tooltipAnchor?.isConnected && tooltipAnchor.dataset.calendarDate === day.dateKey && (
                      <FloatingTooltipPortal anchor={tooltipAnchor} className="lunar-calendar-day-tooltip" open content={(<>
                        <span className="lunar-calendar-day-tooltip__phase">{dayPhase}</span>
                        <span className="lunar-calendar-day-tooltip__sign">Moon in {day.moonSign}</span>
                        {tooltipEvents.length > 0 && (
                          <span className="lunar-calendar-day-tooltip__events">
                            {tooltipEvents.map((event) => (
                              <span className="lunar-calendar-day-tooltip__event" key={event.id}>{calendarMotionTitle(event)}</span>
                            ))}
                          </span>
                        )}
                        {voidTooltipLabel && (
                          <span className="lunar-calendar-day-tooltip__void">Void of course · {voidTooltipLabel}</span>
                        )}
                     </>)} />
                    )}
                  </button>
                );
              })}
            </div>
            <div className="lunar-calendar-legend">
              <div className="lunar-calendar-legend-bar">
                <button
                  aria-expanded={legendOpen}
                  className="lunar-calendar-legend__toggle"
                  onClick={() => setLegendOpen((open) => !open)}
                  type="button"
                >
                  Legend
                  <ChevronDown size={10} aria-hidden="true" />
                </button>
                <button
                  aria-label={subscribed ? "Calendar subscription link" : "Add to your calendar"}
                  className="lunar-calendar-subscribe lunar-calendar-subscribe--inline"
                  onClick={() => setSubscribeOpen(true)}
                  type="button"
                >
                  {subscribed ? <CalendarCheck size={15} aria-hidden="true" /> : <CalendarPlus size={15} aria-hidden="true" />}
                  {subscribed ? "Calendar link" : "Subscribe"}
                </button>
              </div>
              {legendOpen && (
                <div className="lunar-calendar-legend__panel">
                  <span>
                    <span className="lunar-calendar-day__number is-today-disc">{String(Number(currentDateKey.slice(8, 10)))}</span>
                    Today
                  </span>
                  <span>
                    <span className="lunar-calendar-day__number is-new-disc">{monthLegendNew ? formatDayNumber(monthLegendNew, zone) : "●"}</span>
                    New Moon
                  </span>
                  <span>
                    <span className="lunar-calendar-day__number is-full-disc">{monthLegendFull ? formatDayNumber(monthLegendFull, zone) : "○"}</span>
                    Full Moon
                  </span>
                  <span>
                    <span className="lunar-calendar-day__number is-quarter-disc">{monthLegendQuarter ? formatDayNumber(monthLegendQuarter, zone) : "◐"}</span>
                    Quarter Moon
                  </span>
                  <span>
                    <span className="calendar-month-chip calendar-kind calendar-kind--season is-inverted" aria-hidden="true">
                      <AstroGlyph text="☉→♎" />
                    </span>
                    Season change
                  </span>
                  <span>
                    <span className="calendar-month-chip calendar-kind calendar-kind--lunar-return" aria-hidden="true">☽</span>
                    Your lunar return
                  </span>
                  <span>
                    <span className="calendar-month-chip calendar-kind calendar-kind--ingress" aria-hidden="true">
                      <AstroGlyph text="♀→♎" />
                    </span>
                    Planet enters sign
                  </span>
                  <span>
                    <span className="calendar-month-chip calendar-kind calendar-kind--station" aria-hidden="true">
                      <AstroGlyph text="♄Rx" />
                    </span>
                    Retrograde station
                  </span>
                  <span>
                    <span className="calendar-month-chip calendar-month-journal" aria-hidden="true">
                      <span className="calendar-month-journal__mark" />
                    </span>
                    Journal entry
                  </span>
                  <span>
                    <span className="calendar-month-chip calendar-kind calendar-kind--key" aria-hidden="true">⭐</span>
                    Key event
                  </span>
                  <span>
                    <span className="lunar-calendar-event-dots" aria-hidden="true">
                      <span className="lunar-calendar-aspect-dot event-aspect" />
                      <span className="lunar-calendar-aspect-dot event-aspect" />
                    </span>
                    Aspect
                  </span>
                </div>
              )}
            </div>
            </section>
            <PublishedMonthlyOverview month={calendar.month} timeZone={calendar.timeZone}/>
            {selectedDay && !daySlideoutOpen && !linkedReading && <CalendarActivityGuidance date={selectedDay.dateKey} timeZone={zone} location={location} surface="month" />}
            {seasonPill}
          </div>
          <section className="lunar-month-agenda" aria-label="Major events this month">
            <span className="lunar-calendar-upcoming__label">Major events this month</span>
            <CalendarDayGroupList label="Major events this month">
              {(() => {
                const agendaDays = calendar.days
                  .map((day, index) => ({ day, index, phase: calendarPhaseLabelForDay(day, calendar.days) }))
                  .filter(({ day }) => isMonthAgendaDay(day));
                return calendarMoonWritingSequenceWithoutRepeat(agendaDays, ({ day }) => (
                  moonWritingForDay(day, generatedContent, calendarMoonCycleFallbackPiece(day, moonCycleFacts.get(day.dateKey), generatedContent), zone)
                ), ({ day }) => calendarMoonCycleFallbackPiece(day, moonCycleFacts.get(day.dateKey), generatedContent)).flatMap((moonPieces, agendaIndex) => {
                const { day, index, phase } = agendaDays[agendaIndex];
                const previousDay = index > 0 ? calendar.days[index - 1] : null;
                const journalEvent = day.events.find((event) => journalTypeForEvent(event)) ?? null;
                const journal = journalEvent ? resolveLunarJournal(journalEvent, generatedContent) : null;
                const seasonJournal = (() => {
                  const seasonStart = daySeasonStart(day);
                  return seasonStart ? resolveLunarJournal(seasonStart, generatedContent) : null;
                })();
                const copy = weekDayGroupCopy(journal, seasonJournal, moonPieces);

                return [
                  <CalendarDayGroup
                    dateKey={day.dateKey}
                    guidanceKey={moonPieces[0]?.contentKey}
                    isSelected={day.dateKey === selectedDateKey}
                    isToday={day.dateKey === currentDateKey}
                    key={day.dateKey}
                    number={formatDayNumber(day, zone)}
                    numberClass={monthDiscClassName(day, day.dateKey === currentDateKey, false, day.dateKey === selectedDateKey, isEclipseDay(day))}
                    onOpenEvent={(event) => openDayGroupEvent(event, day.dateKey)}
                    onSelectDay={() => handleSelectDate(day.dateKey)}
                    paragraphs={assembledPassages.daily.get(day.dateKey)?.paragraphs ?? copy.paragraphs}
                    prompt={assembledPassages.daily.has(day.dateKey) ? undefined : copy.prompt}
                  rows={buildCalendarDayGroupRows({
                    day,
                    previousDay,
                    phase,
                    zone,
                    includeSurfaceEvents: false,
                    showMoonRow: false,
                    natalMoonSign,
                    seasonExcerpt: copy.seasonExcerpt,
                    generatedContent
                  })}
                    weekday={formatWeekdayLong(day, zone)}
                  />
                ];
                });
              })()}
            </CalendarDayGroupList>
          </section>
        </div>
      )}
        </div>
      )}
      {daySlideoutOpen && selectedDay && dayPanelProps && (
        <CalendarDayPanel
          {...dayPanelProps}
          title={selectedDayJournalEvent?.type === "ingress"
            ? resolveLunarJournal(selectedDayJournalEvent, generatedContent)?.headline ?? dayPanelProps.title
            : dayPanelProps.title}
          onClose={() => setDaySlideoutOpen(false)}
        />
      )}
      {linkedReading?.eventId && <CalendarLinkedReading
        key={`${linkedReading.eventId}:${linkedReading.date}:${linkedReading.eventTimeZone}`}
        id={linkedReading.eventId} date={linkedReading.date} timeZone={linkedReading.eventTimeZone ?? zone}
        location={linkedReading.eventLocation}
        onClose={() => { setLinkedReading(null); updateCalendarRouteUrl(viewMode, selectedDateKey, "replace"); }}
      />}
      {readingEvent && !readingReady && (
        <CalendarSlideout label="Event reading" onClose={() => setReadingEvent(null)}>
          {readingState === "loading" ? <PageLoading compact message="Loading this reading…" /> : (
            <PageLoadError message="This reading could not load." onRetry={retryCalendarContent} />
          )}
        </CalendarSlideout>
      )}
      {readingEvent && readingReady && (
        <CalendarEventReading
          editHref={readingEvent.type === 'ingress' && readingEvent.planet === 'Moon' ? (() => {
            const source = calendarMoonTransitionReading(readingEvent, generatedContent);
            return source ? studioPassageEditHref({ surface: 'calendar', date: selectedDay?.dateKey ?? readingEvent.dateKey,
              timeZone: zone, sourceKey: source.key }) : null;
          })() : undefined}
          backLabel={selectedDay ? formatCheckInDate(selectedDay, zone) : undefined}
          dateLine={readingVoidPeriod ? formatVoidCourseDetailWindow(readingVoidPeriod, zone)
            : `${formatEventDate(readingEvent.startsAt, zone)} · ${formatEventTime(readingEvent.startsAt, zone)}`}
          element={signElements[readingEvent.sign ?? readingEvent.toSign ?? ""]}
          event={readingEvent}
          journalBlocks={readingAsJournal ? readingJournal?.blocks.filter(block => (
            block.type === "prompt" || block.type === "tarot" || block.type === "cycle"
          )) : readingJournal?.blocks}
          kind={calendarKindFromEvent(readingEvent)}
          loadCycleEvents={loadCycleEvents}
          onOpenCycleEvent={openEventReading}
          onBack={selectedDay && !(viewMode === "week" && readingEvent.type === "lunation") ? () => {
            setReadingEvent(null);
            setDaySlideoutOpen(true);
          } : undefined}
          onClose={() => setReadingEvent(null)}
          natalSun={natalSunSign}
          timeCity={location.label.split(",")[0]?.trim() || location.label}
          timeZone={zone}
          onJournalPrompt={(text, options) => {
            setJournalPrompt(text);
            setCheckInTarot(Boolean(options?.tarot));
            setDaySlideoutOpen(false);
            setReadingEvent(null);
            setCheckInOpen(true);
          }}
          onReadArticle={onOpenTransit && !(viewMode === "week" && readingJournal && readingEvent.type === "lunation")
            ? () => onOpenTransit(readingEvent) : undefined}
          paragraphs={
            readingJournal
              ? []
              : calendarKindFromEvent(readingEvent) === "void" && selectedDay
                ? [voidCourseDescription(selectedDay, readingVoidPeriod, zone)].filter(Boolean)
                : (readingEditorial?.eventCopy ?? "").split("\n").filter(Boolean)
          }
          title={readingJournal?.headline ?? readingEditorial?.headline ?? readingEvent.title}
        />
      )}
      {checkInOpen && selectedDay && checkInLoadState !== "ready" && (
        <CalendarSlideout label="Check-in" onClose={() => {
          setCheckInOpen(false);
          setJournalPrompt(null);
          setCheckInTarot(false);
        }} variant="checkin">
          {checkInLoadState === "loading" ? (
            <PageLoading compact message="Loading your check-in…" />
          ) : (
            <PageLoadError
              message="Your saved check-in could not load. Try again before editing."
              onRetry={() => {
                checkInData.retry();
              }}
            />
          )}
        </CalendarSlideout>
      )}
      {checkInOpen && selectedDay && checkInLoadState === "ready" && (
        <CalendarCheckIn
          dateKey={selectedDay.dateKey}
          dateLine={formatCheckInDate(selectedDay, zone)}
          journal={checkInJournal ? {
            label: `${checkInJournal.event.title} journal`,
            render: onJournalPrompt => <CalendarJournalBlocks event={checkInJournal.event}
              journalBlocks={checkInJournal.blocks} dateLine={formatCheckInDate(selectedDay, zone)}
              timeZone={zone} loadCycleEvents={loadCycleEvents} onOpenCycleEvent={openEventReading}
              onJournalPrompt={onJournalPrompt} />
          } : undefined}
          key={`${checkInData.accountId ?? "guest"}:${selectedDay.dateKey}`}
          libraryLoadState={checkInData.libraryState}
          onRetryLibrary={checkInData.retryLibrary}
          knownPeople={knownPeople}
          libraryTags={libraryTags}
          onClose={() => {
            setCheckInOpen(false);
            setJournalPrompt(null);
            setCheckInTarot(false);
          }}
          onLibraryPersonAdd={async (name) => {
            if (signedIn) await addCalendarCheckInLibraryItem("person", name, { expectedUserId: checkInData.accountId ?? undefined });
            checkInData.updateLibrary(current => ({ ...current, people: current.people.includes(name) ? current.people : [...current.people, name] }));
          }}
          onLibraryTagAdd={async (tag) => {
            if (signedIn) await addCalendarCheckInLibraryItem("tag", tag, { expectedUserId: checkInData.accountId ?? undefined });
            checkInData.updateLibrary(current => ({ ...current, tags: current.tags.includes(tag) ? current.tags : [...current.tags, tag] }));
          }}
          onLibraryTagRemove={async (tag) => {
            if (signedIn) await removeCalendarCheckInLibraryItem("tag", tag, { expectedUserId: checkInData.accountId ?? undefined });
            checkInData.updateLibrary(current => ({ ...current, tags: current.tags.filter(item => item !== tag) }));
          }}
          onSave={async (entry) => {
            const saved = await upsertCalendarCheckIn(selectedDay.dateKey, entry, { expectedUserId: checkInData.accountId ?? undefined });
            checkInData.saved(saved);
          }}
          onSignIn={onSignIn}
          openTagSheet={checkInTarot}
          prompt={journalPrompt ?? selectedDayBodyPresentation.prompt ?? undefined}
          signedIn={signedIn}
          startStep={journalPrompt ? 4 : 0}
          tarotMode={checkInTarot}
          value={checkInData.value}
        />
      )}
      {subscribeOpen && (
        <CalendarSubscribeSheet
          onClose={() => setSubscribeOpen(false)}
          onLinkReady={() => {
            setSubscribed(true);
          }}
          location={location}
        />
      )}
    </section>
  );
}

function CalendarWeekStrip({
  days,
  selectedDateKey,
  currentDateKey,
  calendarDays,
  zone,
  onSelect,
  onKeyDown
}: {
  days: LunarCalendarDay[];
  selectedDateKey: string;
  currentDateKey: string;
  calendarDays: LunarCalendarDay[];
  zone: string;
  onSelect: (dateKey: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, dateKey: string) => void;
}) {
  const [tooltipAnchor, setTooltipAnchor] = useState<HTMLElement | null>(null);
  return (
    <section className="lunar-week-strip" aria-label="Selected week">
      {days.map((day, index) => {
        const isSelected = selectedDateKey === day.dateKey;
        const isToday = day.dateKey === currentDateKey;
        const dayPhase = calendarPhaseLabelForDay(day, calendarDays);
        const previousDay = index > 0 ? days[index - 1] : null;
        const tooltipEvents = calendarDayTooltipEvents(day, previousDay);
        const tooltipLines = calendarDayTooltipLines(day, tooltipEvents, zone, calendarDays);
        const dayLabel = tooltipLines.join(". ");
        const voidTooltipLabel = formatVoidCourseTooltip(day, zone);
        const stripDots = weekStripDots(day.events);
        const seasonStart = daySeasonStart(day);
        const moonEnter = moonIngressEvent(day, previousDay);

        return (
          <button
            className={`lunar-week-day ${isSelected ? "is-selected" : ""} ${isToday ? "is-today" : ""} ${seasonStart ? "is-season-start" : ""}`}
            key={day.dateKey}
            type="button"
            onClick={() => onSelect(day.dateKey)}
            onPointerEnter={(event) => setTooltipAnchor(event.currentTarget)}
            onPointerLeave={(event) => { if (document.activeElement !== event.currentTarget) setTooltipAnchor(null); }}
            onFocus={(event) => setTooltipAnchor(event.currentTarget)}
            onBlur={() => setTooltipAnchor(null)}
            onKeyDown={(event) => onKeyDown(event, day.dateKey)}
            data-calendar-date={day.dateKey}
            aria-label={dayLabel}
            aria-pressed={isSelected}
            aria-current={isToday ? "date" : undefined}
          >
            <span className="lunar-week-day__weekday">{formatWeekday(day, zone)}</span>
            <span className={`lunar-week-day__date ${monthDiscClassName(day, isToday, Boolean(seasonStart), isSelected, isEclipseDay(day))}`}>{formatDayNumber(day, zone)}</span>
            <span className={`lunar-moon-emoji${isEclipseDay(day) ? " is-eclipse" : ""}`} aria-hidden="true">{moonPhaseEmoji(dayPhase)}</span>
            <span className={`lunar-week-day__sign lunar-moon-sign-glyph${moonEnter ? " is-enter" : ""}`}>
              <AstroGlyph text={day.moonSignGlyph} />
            </span>
            {seasonStart && (
              <span className="lunar-week-day__season" aria-hidden="true">
                <AstroGlyph text={`☉→${signGlyphs[seasonStart.toSign ?? seasonStart.sign ?? ""] ?? ""}`} />
              </span>
            )}
              {/* Reserve the event marker row while full week facts hydrate. */}
              <span className="lunar-week-day__events" aria-hidden="true">
                <span className="lunar-calendar-event-dots">
                  {stripDots.map((event) => event.type === "aspect" && event.aspect ? (
                    <span key={event.id}>{aspectGlyph(event.aspect)}</span>
                  ) : (
                    <span className={`lunar-calendar-aspect-dot is-${calendarMarkTone(event)}`} key={event.id} />
                  ))}
                </span>
              </span>
            {!isSelected && tooltipAnchor?.isConnected && tooltipAnchor.dataset.calendarDate === day.dateKey && (
              <FloatingTooltipPortal anchor={tooltipAnchor} className="lunar-calendar-day-tooltip" open content={(<>
                <span className="lunar-calendar-day-tooltip__phase">{dayPhase}</span>
                <span className="lunar-calendar-day-tooltip__sign">Moon in {day.moonSign}</span>
                {tooltipEvents.length > 0 && (
                  <span className="lunar-calendar-day-tooltip__events">
                    {tooltipEvents.map((event) => (
                      <span className="lunar-calendar-day-tooltip__event" key={event.id}>{calendarMotionTitle(event)}</span>
                    ))}
                  </span>
                )}
                {voidTooltipLabel && (
                  <span className="lunar-calendar-day-tooltip__void">Void of course · {voidTooltipLabel}</span>
                )}
              </>)} />
            )}
          </button>
        );
      })}
    </section>
  );
}

function TransitCardSkeleton({ interactive, eventType }: { interactive: boolean; eventType: string }) {
  const content = <>
    <span className="tx-glyphs"><span className="card-skeleton-disc" /></span>
    <h3 className="tx-title"><SkeletonBar title /></h3>
    <div className="tx-foot"><span className="tx-tag"><SkeletonBar short /></span><span className="tx-date"><SkeletonBar /></span></div>
    <p className="tx-body"><SkeletonBar /></p>
    {interactive ? <span className="card-read-more"><SkeletonBar short /></span> : null}
  </>;
  const className = `aspect-card tx-card lunar-month-transit-card card-skeleton event-${eventType}`;
  return interactive
    ? <button className={`${className} lunar-month-transit-card--button`} type="button" disabled tabIndex={-1} aria-hidden="true">{content}</button>
    : <article className={className} aria-hidden="true">{content}</article>;
}

function TransitCard({
  approvedExactSkyAspectLookup,
  composedSkyCalendarCardLookup,
  contentStatus,
  event,
  generatedContent,
  knowledgeMatrixV9,
  onOpenTransit,
  timeZone
}: {
  approvedExactSkyAspectLookup?: ApprovedExactSkyAspectLookup | null;
  composedSkyCalendarCardLookup?: SkyCalendarComposedCardLookup | null;
  contentStatus: "idle" | "loading" | "ready";
  event: LunarCalendarEvent;
  generatedContent?: Map<string, LiveGeneratedContent>;
  knowledgeMatrixV9?: CalendarV9TransitResolver | null;
  onOpenTransit?: (event: LunarCalendarEvent, description?: string) => void;
  timeZone: string;
}) {
  const glyphParts = transitCardGlyphParts(event);
  const editorial = calendarEventEditorialContent(
    event,
    generatedContent,
    timeZone,
    knowledgeMatrixV9,
    approvedExactSkyAspectLookup,
    composedSkyCalendarCardLookup
  );
  const title = editorial.headline ?? event.title;
  const description = editorial.eventCopy ?? "";
  const isContentLoading = useMinimumLoading(contentStatus === "loading" && !description);
  if (isContentLoading) return <><LoadingStatus>Loading interpretation</LoadingStatus><TransitCardSkeleton interactive={Boolean(onOpenTransit)} eventType={event.type} /></>;
  const cardContent = (
    <>
      {event.type === "aspect" && event.aspect ? <AspectBadge aspect={event.aspect} /> : <span className="tx-glyphs" aria-hidden="true">
        {glyphParts.map((part, index) => (
          <span className={part.className} key={`${part.value}-${index}`}>{part.value}</span>
        ))}
      </span>}
      <h3 className="tx-title">{title}</h3>
      <div className="tx-foot">
        <span className="tx-tag">{transitCardStatusTag(event)}</span>
        <span className="tx-date">{formatEventDate(event.startsAt, timeZone)} · {formatEventTime(event.startsAt, timeZone)}</span>
      </div>
      {description ? <FormattedProse className="tx-body" text={description} /> : null}
      {onOpenTransit && !isContentLoading ? <CardReadMore /> : null}
    </>
  );

  if (onOpenTransit) {
    return (
      <button
        aria-busy={isContentLoading}
        className={`aspect-card tx-card is-revealing lunar-month-transit-card lunar-month-transit-card--button event-${event.type}`}
        data-content-key={editorial.contentKey}
        onClick={() => onOpenTransit(event, description)}
        type="button"
      >
        {cardContent}
      </button>
    );
  }

  return (
    <article
      aria-busy={isContentLoading}
      className={`aspect-card tx-card is-revealing lunar-month-transit-card event-${event.type}`}
      data-content-key={editorial.contentKey}
    >
      {cardContent}
    </article>
  );
}
