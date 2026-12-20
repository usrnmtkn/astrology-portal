import { visibleMoonPhase } from "../../lunarPhase.js";
import type { LunarCalendarDay, LunarCalendarEvent } from "../../../../apps/web/src/services/ephemeris";

function exactPrincipalLunation(day: LunarCalendarDay) {
  return day.events.find((event) => (
    event.type === "lunation"
    && (event.title.startsWith("New Moon") || event.title.startsWith("Full Moon"))
  ));
}

function principalLunationLabel(event: LunarCalendarEvent) {
  return event.title.replace(/ in .+$/, "");
}

export function formatEventTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit"
  }).format(new Date(value));
}

export function calendarLocalDateKey(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(value));
}

export function calendarPhaseLabelForDay(
  day: LunarCalendarDay,
  calendarDays: LunarCalendarDay[]
) {
  const lunation = exactPrincipalLunation(day);

  if (lunation) {
    return principalLunationLabel(lunation);
  }

  // Calendar markers belong to the local event date, even when noon falls
  // before or after the actual quarter.
  if (day.moonPhase) {
    const quarter = day.events.find(event => event.type === "lunation" && /^(First|Last|Third) Quarter/.test(event.title));
    return quarter ? principalLunationLabel(quarter).replace(/ Moon$/, "")
      : visibleMoonPhase(day.moonPhase, day.illumination);
  }

  // Percentage-only imports need a neighbouring day to tell which side is lit.
  const index = calendarDays.findIndex(item => item.dateKey === day.dateKey);
  const next = index >= 0 ? calendarDays[index + 1] : undefined;
  const previous = calendarDays[index - 1];
  const waxing = next && next.illumination !== day.illumination
    ? next.illumination > day.illumination
    : !previous || day.illumination >= previous.illumination;
  if (day.illumination === 0) return "New Moon";
  if (day.illumination === 100) return "Full Moon";
  if (day.illumination === 50) return waxing ? "First Quarter" : "Last Quarter";
  if (day.illumination > 50) return waxing ? "Waxing Gibbous" : "Waning Gibbous";
  return waxing ? "Waxing Crescent" : "Waning Crescent";
}

export function calendarMoonContinuationText({
  date,
  timeZone,
  moonSign,
  phase,
  previousMoonSign
}: {
  date: string;
  timeZone: string;
  moonSign: string;
  phase: string;
  previousMoonSign?: string | null;
}) {
  if (!previousMoonSign || previousMoonSign !== moonSign) return "";

  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long"
  }).format(new Date(date));

  return `The Moon remains in ${moonSign} on ${weekday}, continuing the ${phase.toLowerCase()} phase.`;
}
