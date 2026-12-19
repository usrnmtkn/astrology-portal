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

console.log("Calendar phase labels passed: exact quarters, principal lunations, month boundary, and timezone boundary.");

const { lunarPhaseAt, lunarSnapshot } = await import("../src/shared/lunarPhase.ts");
const { matchLunarJournalIndex, lunarJournalContentKeyForEvent } = await import("../src/shared/features/calendar/lunarJournalKeys.ts");
const { calendarMoonPhaseCopy } = await import("../src/shared/features/calendar/calendarMoonPhaseCopy.ts");
const { moonPhaseFromSeparation } = (await import("../packages/astro-knowledge/engine/timing/moon.js")).default;
const names = ["New Moon", "Waxing Crescent", "First Quarter", "Waxing Gibbous",
  "Full Moon", "Waning Gibbous", "Last Quarter", "Waning Crescent"];
for (const [i, name] of names.entries()) {
  const start = i * 45;
  assert.equal(lunarPhaseAt(314, (314 + start) % 360).name, name);
  assert.equal(lunarPhaseAt(0, start + 44.99999).name, name);
  assert.equal(moonPhaseFromSeparation(start + 44.99999), moonPhaseFromSeparation(start));
  assert.equal(lunarPhaseAt(0, start - 0.00001).name, names[(i + 7) % 8]);
}
assert.equal(lunarSnapshot({ positions: [] }), null);
assert.equal(calendarPhaseLabelForDay({ ...day("2026-12-18", 65), moonPhase: "First Quarter" }, []), "First Quarter");
assert.equal(calendarMoonPhaseCopy({ moonPhase: "First Quarter", moonSign: "Aries", exactFirstQuarter: false }, () => null), null);
const quarter = { type: "lunation", title: "First Quarter Moon in Pisces", sign: "Pisces", startsAt: "2026-12-17T05:42:40Z" };
assert.equal(matchLunarJournalIndex(quarter), null);
assert.equal(lunarJournalContentKeyForEvent(quarter), "authored/lunar-journal/firstq/pisces/20261217t054240z");
assert.equal(matchLunarJournalIndex({ ...quarter, startsAt: "2025-11-28T06:59:00Z" })?.sign, "Pisces");
assert.equal(matchLunarJournalIndex({ ...quarter, startsAt: "2025-11-28T06:59:00Z", sign: "Aries" }), null);
assert.equal(matchLunarJournalIndex({ ...quarter, startsAt: "invalid" }), null);
