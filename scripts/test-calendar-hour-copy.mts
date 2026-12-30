import { verifyHourReadings } from "../tests/helpers/calendar-hour-readings.mts";
import assert from "node:assert/strict";
import { calendarSubscriptionFixture } from "../tests/helpers/calendar-subscription-fixture.js";
import { calendarLocationParams } from "../apps/web/src/features/calendar/calendarSubscription.js";
import { calendarPlanetaryDay, shiftCalendarDate } from "../api/_lib/calendar-planetary-planning.js";
import { planetaryHourCycle } from "../src/shared/features/calendar/calendarPlanetaryHours.js";
import { calendarLocalDateKey } from "../apps/web/src/features/calendar/calendarPhaseLabel.js";
import { planetaryHourReadings } from "../api/_lib/calendar-planetary-hour-readings.js";

await verifyHourReadings();
const fixture = await calendarSubscriptionFixture();
const options = { include: ["key"], reminder: "At the time", timeZone: "America/New_York" };
try {
  const readingPath = (id: string, date = "2026-09-21", timeZone = "America/New_York") => `/api/calendar-reading?${new URLSearchParams({ id, date, timeZone })}`;
  const city = { latitude: 40.7128, longitude: -74.006, label: "New York" };
  // Gadbury's Diary for 1694 and Simotta's Theater of the Planetary Houres
  // give the weekday rulers and continue the sequence through sunset.
  const bookTable = [
    ["Sun", "Jupiter"], ["Moon", "Venus"], ["Mars", "Saturn"], ["Mercury", "Sun"],
    ["Jupiter", "Moon"], ["Venus", "Mars"], ["Saturn", "Mercury"]
  ];
  for (const [index, [firstDay, firstNight]] of bookTable.entries()) {
    const date = shiftCalendarDate("2026-10-25", index);
    const cycle = planetaryHourCycle(date, `${date}T08:02:00Z`, `${date}T16:02:00Z`, `${shiftCalendarDate(date, 1)}T08:02:00Z`);
    assert.equal(cycle[0].ruler, firstDay);
    assert.equal(cycle[12].ruler, firstNight);
    assert.equal(Date.parse(cycle[0].end) - Date.parse(cycle[0].start), 40 * 60_000);
    assert.equal(Date.parse(cycle[12].end) - Date.parse(cycle[12].start), 80 * 60_000);
  }
  const references = [
    ["2026-03-08", 23, "11:19", "22:55"], ["2026-11-01", 25, "11:26", "21:52"]
  ] as const;
  for (const [date, hours, rise, set] of references) {
    const planning = await calendarPlanetaryDay(date, options.timeZone, city);
    assert.equal(planning.hours[0].planetaryDate, shiftCalendarDate(date, -1), "Predawn slots follow yesterday's planetary cycle");
    assert.equal(planning.hours.find(hour => hour.period === "day")?.ruler, "Sun");
    assert(planning.hours.every((hour, index) => !index || hour.start === planning.hours[index - 1].end));
    assert.equal(Date.parse(planning.hours.at(-1)!.end) - Date.parse(planning.hours[0].start), hours * 3_600_000);
    assert.equal(planning.hours.filter(hour => hour.period === "day").length, 12);
    const sunrise = planning.hours.find(hour => hour.period === "day")!.start;
    const sunset = planning.hours.find(hour => hour.planetaryDate === date && hour.period === "night")!.start;
    assert(Math.abs(Date.parse(sunrise) - Date.parse(`${date}T${rise}:00Z`)) <= 60_000);
    assert(Math.abs(Date.parse(sunset) - Date.parse(`${date}T${set}:00Z`)) <= 60_000);
  }
  const polar = await calendarPlanetaryDay("2026-06-21", "Europe/Oslo", { latitude: 69.6492, longitude: 18.9553, label: "Tromsø" });
  assert.deepEqual(polar.hours, [], "Missing sunrise or sunset does not create artificial hour windows");
  const date = "2026-11-01";
  const id = `daily-${date}`;
  const params = new URLSearchParams(calendarLocationParams(city));
  const dailyPath = readingPath(id, date);
  const dailyReading = await fixture.invoke(`${dailyPath}&${params}`);
  assert.equal(dailyReading.status, 200);
  const reading = dailyReading.json().reading;
  const storage = globalThis.fetch;
  let ledgerReads = 0;
  let timeouts = 0;
  try {
    globalThis.fetch = async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/content_publications")) ledgerReads++;
      if (path.endsWith("/generated_interpretations") && timeouts++ === 0) {
        throw new DOMException("", "AbortError");
      }
      return storage(input, init);
    };
    const recovered = await fixture.invoke(`${dailyPath}&${params}`);
    assert.equal(recovered.status, 200);
    assert.equal(ledgerReads, 2);
    assert.deepEqual(recovered.json().reading, reading);
    ledgerReads = 0;
    fixture.setStorageFailure(true);
    const unavailable = await fixture.invoke(`${dailyPath}&${params}`);
    assert.equal(unavailable.status, 503);
    assert.equal(ledgerReads, 2);
    assert.equal(unavailable.json().reading, undefined);
  } finally {
    globalThis.fetch = storage;
    fixture.setStorageFailure(false);
  }
  assert.equal(reading.start, date);
  const schedule = reading.planetarySchedule;
  assert.deepEqual(schedule.readings, planetaryHourReadings, "The endpoint serves the complete recurring copy for all seven rulers");
  const expected = await calendarPlanetaryDay(date, options.timeZone, city, true);
  assert.deepEqual(schedule.cycles.map(({ time, range, zone, weekday, display, ...hour }) => hour), expected.cycles);
  assert(schedule.cycles.every(hour => hour.startSign && hour.weekday));
  const firstHour = schedule.cycles.find(hour => hour.planetaryDate === date)!;
  assert.equal(firstHour.display.day, "Sunday, Sun day");
  assert.equal(firstHour.display.position, "Sun in Scorpio at " + firstHour.time);
  assert.match(firstHour.display.duration, /^Day hour 1 of 12 · [0-9]+ min$/u);
  assert.match(firstHour.display.following!, /^Venus hour follows · /u);
  assert.match(firstHour.display.next!, /^Next Sun hour · /u);
  assert(schedule.cycles.some(hour => hour.ruler === "Sun" && hour.startSign === "Scorpio" && hour.weekday === "Sun"));
  assert(schedule.cycles.some(hour => /EDT – .* EST$/u.test(hour.range)), "fall-back range labels both offsets");
  assert(schedule.cycles.every(hour => hour.time && hour.zone && hour.range));
  assert.equal(Object.keys(schedule.readings.rulers).length, 7);
  assert.deepEqual(schedule.activities.Mercury, ["Writing and trade", "Writing"]);
  assert.deepEqual(schedule.activities.Venus, ["Courtship", "Art and music", "Leisure"]);
  assert.deepEqual(schedule.activities.Moon, []);
  const cycle = expected.cycles.filter(hour => hour.planetaryDate === date);
  assert.equal(cycle.length, 24);
  assert.equal(calendarLocalDateKey(cycle[23].end, options.timeZone), "2026-11-02");
  assert.equal(expected.cycles.at(-1)?.ruler, cycle[23].ruler);
  assert(schedule.aspects.length > 0);
  for (const aspect of schedule.aspects) {
    const { body, timing, involvesRuler, ...contact } = aspect;
    if (involvesRuler !== undefined) assert.equal(involvesRuler, true);
    if (timing) assert.equal(involvesRuler, true, "An unrelated contact must never supply timing guidance");
    if (timing) assert(timing.heading && timing.body && !timing.body.includes("{{"));
    assert.deepEqual(Object.keys(contact).sort(), ["aspect", "startsAt", "title"]);
    if (body !== undefined) assert(body.trim() && !body.includes("{{"));
    assert(aspect.startsAt >= schedule.cycles[0].start && aspect.startsAt < cycle[23].end);
  }
  assert.match(reading.body, /Courtship · Venus hours/u);
  assert.match(reading.body, /Leisure · Venus hours/u);
  assert(!/\b(?:Moon|Mars|Sun|Neptune) hours|\{\{/u.test(reading.body));
  // The actual handler, local solar hours and Swiss event feed, not a
  // title-only fixture. A real aspect can have no matching hour passage.
  for (const [day, instant, ruler, heading] of [
    ["2027-01-16", "2027-01-16T21:37", "Venus", "🟠 Challenging · Venus square Mars"],
    ["2027-01-18", "2027-01-19T00:38", "Moon", undefined],
    ["2027-01-18", "2027-01-19T01:01", "Moon", "🟠 Challenging · Moon square Mars"],
    ["2027-05-08", "2027-05-08T17:04", "Moon", "🟢 Harmonious · Moon sextile Jupiter"],
    ["2027-05-08", "2027-05-08T19:37", "Jupiter", undefined],
    ["2027-09-19", "2027-09-20T00:28", "Mars", "🟢 Harmonious · Mars sextile Jupiter"],
    ["2026-08-17", "2026-08-17T16:15", "Venus", undefined], // Void Moon and approaching Saturn opposition
    ["2027-02-19", "2027-02-19T14:56", "Saturn", undefined] // Saturn in fall
  ] as const) {
    const result = await fixture.invoke(readingPath("daily-" + day, day) + "&" + params);
    assert.equal(result.status, 200);
    const plan = result.json().reading.planetarySchedule as typeof schedule;
    const hit = plan.aspects.find(a => a.startsAt.startsWith(instant));
    assert(hit, instant);
    assert.equal(plan.cycles.find(h => h.start <= hit.startsAt && h.end > hit.startsAt)?.ruler, ruler);
    assert.equal(hit.timing?.heading, heading, instant);
  }
  console.log("PASS planetary hour readings, solar boundaries, daily endpoint and aspect timing");
} finally {
  await fixture.close();
}
