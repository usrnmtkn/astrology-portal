import { getAstrodienstSky, type LunarCalendarEvent } from "../../apps/web/src/services/ephemeris.js";
import { planetSignDebilities } from "../../apps/web/src/services/planetSignDignity.mjs";
import { chaldeanOrder, type CalendarPlanetaryHour, type HourRuler } from "../../src/shared/features/calendar/calendarPlanetaryHours.js";
import { planetaryHourContacts, type HourContactReading } from "./calendar-planetary-hour-readings.js";

export type HourFact = Pick<LunarCalendarEvent, "type" | "startsAt" | "endsAt" | "title" | "aspect" | "planets" | "fromSign" | "toSign">;
type Sky = Record<HourRuler, { sign: string; longitude: number; speed: number }>;

// Only geocentric positions are needed here. The selected location already
// determines the UTC sunrise/sunset boundaries. Use the existing core Swiss
// snapshot, without the transit-window or daily-event scans.
async function calendarHourSky(instant: string): Promise<Sky> {
  const { positions } = await getAstrodienstSky(undefined, new Date(instant), {
    includeTransitWindows: false, includeAspectTiming: false, includeDailyEvents: false
  });
  const sky = {} as Sky;
  for (const planet of chaldeanOrder) {
    const point = positions.find(p => p.planet === planet);
    if (!point?.sign || point.longitude == null || point.speed == null) throw new Error("Missing planetary hour position");
    sky[planet] = { sign: point.sign, longitude: point.longitude, speed: point.speed };
  }
  return sky;
}

export async function calendarHourPlacements<T extends Pick<CalendarPlanetaryHour, "ruler" | "start">>(hours: T[]) {
  return Promise.all(hours.map(async hour => {
    const sky = await calendarHourSky(hour.start);
    return { ...hour, startSign: sky[hour.ruler].sign };
  }));
}

// A contact belongs to just one sunrise-based interval. Local clock strings
// can repeat, or round across a boundary, and are for display only.
export function hourContact(hour: CalendarPlanetaryHour, event: HourFact) {
  const at = Date.parse(event.startsAt);
  if (event.type !== "aspect" || !event.planets || event.planets.length !== 2 ||
      !(Date.parse(hour.start) <= at && at < Date.parse(hour.end))) return;
  const [a, b] = event.planets;
  const other = a === hour.ruler ? b : b === hour.ruler ? a : undefined;
  const reading = planetaryHourContacts[hour.ruler].find(row => row.other === other && row.aspect === event.aspect);
  if (!reading) return;
  const signs = { [a]: event.fromSign, [b]: event.toSign };
  if (Object.entries(reading.signs ?? {}).some(([body, sign]) => signs[body] !== sign)) return;
  return reading;
}

// Warnock, Astrological Magic Course, lessons 5–6. These are exclusions
// for recommending an hour, not a full election for a particular ritual.
const orbs: Record<HourRuler, number> = { Sun: 17, Moon: 12.5, Mercury: 7, Venus: 8, Mars: 7.5, Jupiter: 12, Saturn: 10 };

export function clearForTiming(sky: Sky, ruler: HourRuler, reading: HourContactReading) {
  if (Object.entries(reading.signs ?? {}).some(([name, sign]) => sky[name as HourRuler].sign !== sign)) return false;
  for (const name of new Set<HourRuler>([ruler, "Moon"])) {
    const body = sky[name];
    if (!(body.speed > 0) || planetSignDebilities(name, body.sign).length) return false;
    for (const other of chaldeanOrder) {
      if (other === name) continue;
      const peer = sky[other];
      const arc = (body.longitude - peer.longitude + 540) % 360 - 180;
      const distance = Math.abs(arc);
      if (other === "Sun" && distance < 8.5) return false;
      const rate = Math.sign(arc) * (body.speed - peer.speed);
      const limit = (orbs[name] + orbs[other]) / 2;
      const close = (angle: number) =>
        Math.abs(distance - angle) < 1 || (Math.abs(distance - angle) <= limit && (distance - angle) * rate < 0);
      if (close(90) || close(180) || ((other === "Mars" || other === "Saturn") && close(0))) return false;
    }
  }
  return true;
}

export async function timingForContact(hour: CalendarPlanetaryHour, event: HourFact, facts: readonly HourFact[]) {
  const reading = hourContact(hour, event);
  if (!reading) return;
  if (reading.aspect === "trine" || reading.aspect === "sextile") {
    // A supportive peak does not trump a competing contact or a void Moon.
    // Check the full interval (including a void that began the previous day).
    const start = Date.parse(hour.start), end = Date.parse(hour.end);
    if (facts.some(fact => {
      const at = Date.parse(fact.startsAt);
      if (at >= end) return false;
      if (fact.type === "void") return fact.endsAt && Date.parse(fact.endsAt) > start;
      return at >= start && fact.type === "aspect" && (fact.aspect === "square" || fact.aspect === "opposition")
        && fact.planets?.some(p => p === hour.ruler || p === "Moon");
    })) return;
    // Include applying contacts even if they perfect outside the hour.
    for (const instant of [hour.start, event.startsAt]) {
      const sky = await calendarHourSky(instant);
      if (!clearForTiming(sky, hour.ruler, reading)) return;
    }
  }
  return { heading: reading.heading, body: reading.body };
}
