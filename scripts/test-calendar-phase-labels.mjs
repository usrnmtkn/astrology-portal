#!/usr/bin/env node
import assert from "node:assert/strict";

const { calendarLocalDateKey, calendarMoonContinuationText, calendarPhaseLabelForDay } = await import(
  "../apps/web/src/features/calendar/calendarPhaseLabel.ts"
);

function day(dateKey, illumination, events = []) {
  return { dateKey, illumination, events };
}

const waningQuarterWeek = [
  day("2026-08-03", 76),
  day("2026-08-04", 66),
  day("2026-08-05", 55, [{
    id: "last-quarter",
    type: "lunation",
    title: "Last Quarter Moon in Taurus",
    startsAt: "2026-08-06T02:21:00.000Z"
  }]),
  day("2026-08-06", 44),
  day("2026-08-07", 32)
];

assert.equal(
  calendarPhaseLabelForDay(waningQuarterWeek[1], waningQuarterWeek),
  "Waning Gibbous",
  "The broad phase before an exact Last Quarter must remain Waning Gibbous."
);
assert.equal(
  calendarPhaseLabelForDay(waningQuarterWeek[2], waningQuarterWeek),
  "Waning Gibbous",
  "The exact Last Quarter stays an event card instead of replacing the broad daily phase."
);
assert.equal(
  calendarPhaseLabelForDay(waningQuarterWeek[3], waningQuarterWeek),
  "Waning Crescent",
  "The broad phase after an exact Last Quarter must become Waning Crescent."
);

const newMoonDay = day("2026-08-12", 0, [{
  id: "new-moon",
  type: "lunation",
  title: "New Moon Solar Eclipse in Leo",
  startsAt: "2026-08-12T17:36:00.000Z"
}]);
assert.equal(
  calendarPhaseLabelForDay(newMoonDay, [newMoonDay]),
  "New Moon Solar Eclipse",
  "An exact principal lunation must retain its exact event label."
);

const monthBoundary = [
  day("2026-08-31", 70),
  day("2026-09-01", 61),
  day("2026-09-02", 50),
  day("2026-09-03", 39)
];
assert.equal(calendarPhaseLabelForDay(monthBoundary[1], monthBoundary), "Waning Gibbous");
assert.equal(calendarPhaseLabelForDay(monthBoundary[3], monthBoundary), "Waning Crescent");

const boundaryInstant = "2026-08-06T04:30:00.000Z";
assert.equal(calendarLocalDateKey(boundaryInstant, "America/New_York"), "2026-08-06");
assert.equal(calendarLocalDateKey(boundaryInstant, "America/Los_Angeles"), "2026-08-05");

assert.equal(
  calendarMoonContinuationText({
    date: "2026-08-04T16:00:00.000Z",
    timeZone: "America/New_York",
    moonSign: "Aries",
    phase: "Waning Gibbous",
    previousMoonSign: "Aries"
  }),
  "The Moon remains in Aries on Tuesday, continuing the waning gibbous phase.",
  "Repeated-sign days must receive a factual continuation rather than an empty card."
);

assert.equal(
  calendarMoonContinuationText({
    date: "2026-08-05T16:00:00.000Z",
    timeZone: "America/New_York",
    moonSign: "Taurus",
    phase: "Waning Gibbous",
    previousMoonSign: "Aries"
  }),
  "",
  "A continuation must not cross a Moon-sign boundary."
);

const { lunarPhaseAt, lunarSnapshot } = await import("../src/shared/lunarPhase.ts");
const { matchLunarJournalIndex, lunarJournalContentKeyForEvent } = await import("../src/shared/features/calendar/lunarJournalKeys.ts");
const { calendarMoonPhaseCopy } = await import("../src/shared/features/calendar/calendarMoonPhaseCopy.ts");
const { moonPhaseFromSeparation } = (await import("../packages/astro-knowledge/engine/timing/moon.js")).default;
// The display describes the illuminated disk. A separate 45° editorial
// cycle still controls ritual timing and must not select the display label.
for (const [angle, illumination, name] of [
  [359.99, 0, "Waning Crescent"], [89.99, 50, "Waxing Crescent"],
  [179.99, 100, "Waxing Gibbous"], [269.99, 50, "Waning Gibbous"],
  [0, 0, "New Moon"], [10, 1, "Waxing Crescent"], [89, 49, "Waxing Crescent"],
  [90, 50, "First Quarter"], [91, 51, "Waxing Gibbous"], [123.59, 78, "Waxing Gibbous"],
  [170, 99, "Waxing Gibbous"], [180, 100, "Full Moon"], [190, 99, "Waning Gibbous"],
  [236.41, 78, "Waning Gibbous"], [269, 51, "Waning Gibbous"], [270, 50, "Last Quarter"],
  [271, 49, "Waning Crescent"], [350, 1, "Waning Crescent"], [360, 0, "New Moon"]
]) {
  const phase = lunarPhaseAt(314, (314 + angle) % 360);
  assert.equal(phase.name, name, String(angle));
  assert.equal(phase.illumination, illumination, String(angle));
  assert.equal(lunarPhaseAt(0, angle - 360).name, name, "Longitude wrap");
}
for (let start = 0; start < 360; start += 45) {
  assert.equal(moonPhaseFromSeparation(start + 44.99999), moonPhaseFromSeparation(start));
}
assert.equal(moonPhaseFromSeparation(123.59), "first_quarter");
assert.equal(lunarSnapshot({ positions: [] }), null);
assert.equal(lunarSnapshot({ positions: [
  { planet: "Sun", sign: "Sagittarius", longitude: 267 },
  { planet: "Moon", sign: "Taurus", longitude: 30.59 }
], lunarPhaseAngle: 123.59, moonPhase: "First Quarter" }).name, "Waxing Gibbous");
for (const [old, percent, label] of [
  ["First Quarter", 65, "Waxing Gibbous"], ["Last Quarter", 44, "Waning Crescent"],
  ["New Moon", 6, "Waxing Crescent"], ["Full Moon", 97, "Waning Gibbous"]
]) {
  assert.equal(calendarPhaseLabelForDay({ ...day("2026-12-18", percent), moonPhase: old }, []), label);
}
assert.equal(calendarPhaseLabelForDay(monthBoundary[2], monthBoundary), "Last Quarter");
assert.equal(calendarPhaseLabelForDay(day("2026-01-01", 0), []), "New Moon");
assert.equal(calendarPhaseLabelForDay(day("2026-01-01", 100), []), "Full Moon");
assert.equal(calendarMoonPhaseCopy({ moonPhase: "First Quarter", moonSign: "Aries", exactFirstQuarter: false }, () => null), null);
const quarter = { type: "lunation", title: "First Quarter Moon in Pisces", sign: "Pisces", startsAt: "2026-12-17T05:42:40Z" };
assert.equal(matchLunarJournalIndex(quarter), null);
assert.equal(lunarJournalContentKeyForEvent(quarter), "authored/lunar-journal/firstq/pisces/20261217t054240z");
assert.equal(matchLunarJournalIndex({ ...quarter, startsAt: "2025-11-28T06:59:00Z" })?.sign, "Pisces");
assert.equal(matchLunarJournalIndex({ ...quarter, startsAt: "2025-11-28T06:59:00Z", sign: "Aries" }), null);
assert.equal(matchLunarJournalIndex({ ...quarter, startsAt: "invalid" }), null);
console.log("Calendar phase labels passed for all eight phases, exact events, saved data and time zones.");
