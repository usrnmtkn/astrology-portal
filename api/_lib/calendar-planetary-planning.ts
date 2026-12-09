import { getSolarDaylight } from "../../apps/web/src/services/ephemeris.js";
import { zonedDateTimeToUtc } from "../../apps/web/src/services/timezones.js";
import type { CalendarLocation } from "../../src/shared/features/calendar/calendarSubscription.js";
import { planetaryHourCycle, planetaryHoursInCivilDay } from "../../src/shared/features/calendar/calendarPlanetaryHours.js";

export function shiftCalendarDate(date: string, days: number) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export async function calendarPlanetaryDay(date: string, timeZone: string, location: CalendarLocation) {
  const previousDate = shiftCalendarDate(date, -1);
  const nextDate = shiftCalendarDate(date, 1);
  const place = { ...location, timeZone };
  const [previous, current, next] = await Promise.all([previousDate, date, nextDate].map(day =>
    getSolarDaylight(place, zonedDateTimeToUtc(day, "12:00 PM", timeZone))
  ));
  const cycles = [
    ...planetaryHourCycle(previousDate, previous.sunrise, previous.sunset, current.sunrise),
    ...planetaryHourCycle(date, current.sunrise, current.sunset, next.sunrise)
  ];
  const start = zonedDateTimeToUtc(date, "12:00 AM", timeZone);
  const end = zonedDateTimeToUtc(nextDate, "12:00 AM", timeZone);
  return { locationLabel: location.label, hours: planetaryHoursInCivilDay(cycles, start, end) };
}
