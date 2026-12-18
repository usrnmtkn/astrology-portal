#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRows = JSON.parse(fs.readFileSync(path.join(
  repoRoot,
  "apps/web/src/content/fallbackArchitectureV3/source-rows/transit-synastry-rows-v1.json"
), "utf8")).authoredCards;
const serviceSource = fs.readFileSync(path.join(
  repoRoot,
  "apps/web/src/services/weeklyHoroscope.ts"
), "utf8");
const calendarSource = fs.readFileSync(path.join(
  repoRoot,
  "apps/web/src/features/calendar/LunarCalendar.tsx"
), "utf8");
const phaseLabelSource = fs.readFileSync(path.join(
  repoRoot,
  "src/shared/features/calendar/calendarPhaseLabel.ts"
), "utf8");
const ephemerisSource = fs.readFileSync(path.join(
  repoRoot,
  "apps/web/src/services/ephemeris.ts"
), "utf8");
const resolverSource = fs.readFileSync(path.join(
  repoRoot,
  "apps/web/src/content/fallbackArchitectureV3/resolver/renderTransitSynastry.browser.ts"
), "utf8");
const ownerReviewCandidate = JSON.parse(fs.readFileSync(path.join(
  repoRoot,
  "packages/astro-knowledge/review/calendar-weekly-overview-2026-08-03-owner-review-candidate.json"
), "utf8"));

const signs = [
  "aries",
  "taurus",
  "gemini",
  "cancer",
  "leo",
  "virgo",
  "libra",
  "scorpio",
  "sagittarius",
  "capricorn",
  "aquarius",
  "pisces"
];

for (const sign of signs) {
  const row = sourceRows.find((candidate) => (
    candidate.contentKey === `authored/calendar-weekly-moon/${sign}`
  ));

  assert.ok(row, `Missing owner-authored weekly Moon row for ${sign}.`);
  assert.equal(row.review_status, "approved_reuse");
  assert.match(row.notes ?? "", /Owner-authored weekly Moon-sign tone/u);
  assert.ok((row.body ?? "").trim().split(/\s+/u).length >= 45);
}

assert.match(
  ephemerisSource,
  /const daysSinceSunday = Math\.max\(0, weekdayIndex\);/u,
  "The seven-day Calendar range must begin on Sunday."
);
assert.match(
  calendarSource,
  /const daysSinceSunday = weekday;/u,
  "Calendar cache and same-week navigation must use the Sunday boundary."
);

assert.match(
  serviceSource,
  /date\.getUTCDay\(\) !== 1/u,
  "The Calendar weekly tone resolver must fail closed for dates that are not Monday."
);
assert.match(
  serviceSource,
  /renderWeeklyMoon\(\{[\s\S]*?sign: normalizedSign,[\s\S]*?variant/u,
  "The Monday Moon resolver must use the approved weekly Moon renderer."
);
assert.doesNotMatch(
  calendarSource,
  /className="lunar-weekly-hero"|Weekly forecast|resolveCalendarWeeklyOverview/u,
  "Week view must not render a summary card that repeats the day-by-day content."
);
assert.match(
  calendarSource,
  /calendarMoonCycleFallbackPiece|resolveCalendarMoonFallback/u,
  "A repeated-sign day must render cycle-context fallback copy instead of an empty card."
);
assert.match(
  serviceSource,
  /weeklyHeadline: authored\.weeklyHeadline!/u,
  "An approved authored weekly headline must render verbatim instead of being replaced by an event label."
);
assert.match(
  calendarSource,
  /<CalendarDayGroupList label=\{`Day-by-day astrology for \$\{weeklyRangeLabel\}`\}>/u,
  "Week view must lead directly with the day navigation and daily astrology."
);
assert.match(
  calendarSource,
  /params\.set\("view", view === "week" \? "day" : view\)/u,
  "The reader-facing URL must say day when the Day view is selected."
);
assert.match(
  calendarSource,
  /className="calendar-month-chip calendar-month-voc calendar-kind calendar-kind--void"[\s\S]*?\{voidLabel \? <span className="calendar-month-chip__text">\{voidLabel\}<\/span> : null\}/u,
  "Month cells must show the operative Void-of-Course time instead of an unexplained label."
);
assert.match(
  phaseLabelSource,
  /if \(day\.illumination >= 50\)[\s\S]*?Waning Gibbous[\s\S]*?Waning Crescent/u,
  "Daily phase labels must distinguish broad waning phases from the exact quarter event."
);
assert.match(
  calendarSource,
  /function calendarEventEditorialContent\(/u,
  "Day, Week, Weekly, and Month event copy must resolve through one canonical editorial-content adapter."
);
// Week and Month share a row builder and the same event-opening callback.
assert.match(calendarSource, /const selectedDayEventCards = [\s\S]*?const editorial = calendarEventEditorialContent\([\s\S]*?contentKey: editorial.contentKey/u);
assert.match(calendarSource, /function TransitCard\([\s\S]*?const editorial = calendarEventEditorialContent\(/u);
assert.equal((calendarSource.match(/onOpenEvent=\{\(event\) => openDayGroupEvent\(event, day.dateKey\)\}/gu) ?? []).length, 2);
assert.match(calendarSource, /const openDayGroupEvent = [\s\S]*?openEventReading\(event\)/u);
assert.match(
  calendarSource,
  /data-content-key=\{editorial\.contentKey\}/u,
  "Rendered event cards must expose their canonical content key for cross-view QA."
);
assert.match(calendarSource, /function calendarCanonicalEventDateLine\([\s\S]*?return skyAspectReadingDateLine\(event\.startsAt, timeZone\)/u);
const dateSource = fs.readFileSync(path.join(repoRoot, "apps/web/src/services/skyAspectReaderFacts.ts"), "utf8");
assert.match(dateSource, /function skyAspectReadingDateLine\([\s\S]*?timeZone, weekday: "long", month: "long", day: "numeric"/u,
  "Every view must assemble event copy with the same absolute local date line.");
assert.match(
  calendarSource,
  /generated\/calendar-event\/\$\{event\.type\}\/\$\{event\.id\}/u,
  "Generated event content keys must be event-specific rather than shared by an entire event type."
);
assert.doesNotMatch(
  calendarSource,
  /calendarAdjacentCopyIsDistinct\(candidate\.body, previousGuidanceBody\)/u,
  "Approved daily Moon variants must not be hidden by a broad writing-formula similarity guard."
);
assert.match(
  calendarSource,
  /const selectedMoonWriting = readingDay[\s\S]*?calendarMoonCycleFallbackPiece\(readingDay/u,
  "Day must use its daily Moon cycle directly, without the weekly source."
);
assert.match(
  resolverSource,
  /"authored\/calendar-weekly-moon\/cancer"/u,
  "The owner-rejected Cancer base card must be reader-excluded."
);
assert.match(
  resolverSource,
  /rejectedOwnerFeedbackKeys\.has\(key\)/u,
  "Weekly Moon resolution must skip content keys rejected by explicit owner feedback."
);

assert.equal(ownerReviewCandidate.reviewStatus, "approved");
assert.equal(ownerReviewCandidate.ownerApproved, true);
assert.equal(ownerReviewCandidate.promotionAuthorized, true);
assert.equal(ownerReviewCandidate.serving, true);
assert.equal(ownerReviewCandidate.weekStart, "2026-08-03");
assert.equal(ownerReviewCandidate.weekEnd, "2026-08-09");
assert.equal(ownerReviewCandidate.headline, "Speed gets an answer. Fairness decides whether it holds.");
assert.equal(ownerReviewCandidate.keyShifts[0], "Last Quarter Moon in Taurus");
assert.equal(ownerReviewCandidate.keyShifts.at(-1), "Mercury enters Leo");
assert.doesNotMatch(
  ownerReviewCandidate.body,
  /Chiron/u,
  "The owner-review candidate must not pull the preceding Sunday station into the Monday-Sunday week."
);

console.log("Calendar Week view contract passed (no duplicate summary card, Monday-Sunday chronology, phase precision). ");
