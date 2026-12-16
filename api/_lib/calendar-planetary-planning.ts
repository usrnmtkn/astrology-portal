import { getSolarDaylight, type LunarCalendarEvent } from "../../apps/web/src/services/ephemeris.js";
import { zonedDateTimeToUtc } from "../../apps/web/src/services/timezones.js";
import type { CalendarLocation } from "../../src/shared/features/calendar/calendarSubscription.js";
import { calendarActivityHourRules } from "../../src/shared/features/calendar/calendarActivityGuidance.js";
import { chaldeanOrder, type CalendarPlanetaryHour, planetaryHourCycle, planetaryHoursInCivilDay } from "../../src/shared/features/calendar/calendarPlanetaryHours.js";

// Only interactive daily readings include the full sunrise-to-sunrise cycle.
export type PlanetarySchedule = {
  cycles: (CalendarPlanetaryHour & { time: string; range: string; zone: string })[];
  activities: Record<string, string[]>;
  aspects: { startsAt: string; aspect: string; title: string }[];
};

const activities = Object.fromEntries(chaldeanOrder.map(ruler => [
  ruler, calendarActivityHourRules.filter(rule => rule.ruler === ruler).map(rule => rule.focus)
]));
const aspectVerbs: Record<string, string> = {
  conjunction: "conjoins", opposition: "opposes", square: "squares", trine: "trines", sextile: "sextiles"
};

export function planetarySchedule(date: string, timeZone: string, cycles: CalendarPlanetaryHour[],
  facts: Pick<LunarCalendarEvent, "type" | "startsAt" | "aspect" | "title">[]): PlanetarySchedule {
  // Format the schedule in the selected location. Include both zone
  // names when the clocks change during a planetary hour.
  const clock = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  const zoned = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" });
  const time = (at: string) => clock.format(Date.parse(at));
  const zone = (at: string) => zoned.formatToParts(Date.parse(at)).find(part => part.type === "timeZoneName")?.value ?? timeZone;
  const displayHours = cycles.map(hour => {
    const start = time(hour.start), end = time(hour.end);
    const fromZone = zone(hour.start), toZone = zone(hour.end);
    const from = start.slice(-2) === end.slice(-2) ? start.slice(0, -3) : start;
    const range = fromZone === toZone ? `${from} – ${end}` : `${start} ${fromZone} – ${end} ${toZone}`;
    return { ...hour, time: start, range, zone: fromZone };
  });
  const nightEnd = cycles.filter(hour => hour.planetaryDate === date).at(-1)?.end;
  const aspects = nightEnd ? facts.flatMap(({ type, startsAt, aspect, title }) => {
    if (type !== "aspect" || !aspect || startsAt < cycles[0].start || startsAt >= nightEnd) return [];
    const label = title.replace(` ${aspect} `, ` ${aspectVerbs[aspect] ?? aspect} `);
    return [{ startsAt, aspect, title: `${label} · ${time(startsAt)}` }];
  }) : [];
  return { cycles: displayHours, activities, aspects };
}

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
