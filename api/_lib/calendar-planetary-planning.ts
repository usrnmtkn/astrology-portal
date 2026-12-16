import { getSolarDaylight } from "../../apps/web/src/services/ephemeris.js";
import { zonedDateTimeToUtc } from "../../apps/web/src/services/timezones.js";
import type { CalendarLocation } from "../../src/shared/features/calendar/calendarSubscription.js";
import { type CalendarPlanetaryHour, planetaryHourCycle, planetaryHoursInCivilDay } from "../../src/shared/features/calendar/calendarPlanetaryHours.js";

// Only interactive daily readings include the full sunrise-to-sunrise cycle.
export type PlanetarySchedule = {
  cycles: CalendarPlanetaryHour[];
  aspects: { startsAt: string; aspect: string; title: string }[];
};

export function shiftCalendarDate(date: string, days: number) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export async function calendarPlanetaryDay(date: string, timeZone: string, location: CalendarLocation, includeNextHours = false) {
  const previousDate = shiftCalendarDate(date, -1);
  const nextDate = shiftCalendarDate(date, 1);
  const place = { ...location, timeZone };
  const dates = [previousDate, date, nextDate];
  if (includeNextHours) dates.push(shiftCalendarDate(date, 2));
  const [previous, current, next, following] = await Promise.all(dates.map(day =>
    getSolarDaylight(place, zonedDateTimeToUtc(day, "12:00 PM", timeZone))
  ));
  const cycles = [
    ...planetaryHourCycle(previousDate, previous.sunrise, previous.sunset, current.sunrise),
    ...planetaryHourCycle(date, current.sunrise, current.sunset, next.sunrise)
  ];
  // The last seven night hours repeat after the next sunrise. Only the
  // interactive schedule needs those subsequent start times.
  if (following) cycles.push(...planetaryHourCycle(nextDate, next.sunrise, next.sunset, following.sunrise).slice(0, 7));
  const start = zonedDateTimeToUtc(date, "12:00 AM", timeZone);
  const end = zonedDateTimeToUtc(nextDate, "12:00 AM", timeZone);
  return { locationLabel: location.label, hours: planetaryHoursInCivilDay(cycles, start, end), cycles };
}
