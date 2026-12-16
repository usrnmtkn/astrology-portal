import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { hourContact, timingForContact, type HourFact } from "../../api/_lib/calendar-hour-timing.js";
import { planetaryHourContacts, planetaryHourReadings as copy } from "../../src/shared/features/calendar/calendarPlanetaryHourReadings.js";
import type { CalendarPlanetaryHour, HourRuler } from "../../src/shared/features/calendar/calendarPlanetaryHours.js";

export async function verifyHourReadings() {
  // The complete 16 December edition including paragraph boundaries, headings,
  // typographic punctuation and order. No second editable copy in the test.
  const symbols = { Sun: "☉", Moon: "☽", Mars: "♂", Mercury: "☿", Jupiter: "♃", Venus: "♀", Saturn: "♄" };
  const blocks = ["# Planetary Hours", copy.introduction];
  for (const ruler of Object.keys(symbols) as HourRuler[]) {
    const base = copy.rulers[ruler];
    blocks.push("---", "# " + symbols[ruler] + " " + ruler + " Hour", "### " + copy.scheduleTitle, base.schedule,
      "### " + copy.ritualTitle, base.ritual, "### " + copy.timingTitle);
    const hour: CalendarPlanetaryHour = { ruler, planetaryDate: "2026-12-15", period: "night",
      start: "2026-12-16T04:30:00.000Z", end: "2026-12-16T05:30:00.000Z" };
    assert.equal(planetaryHourContacts[ruler].length, 2);
    for (const reading of planetaryHourContacts[ruler]) {
      blocks.push("#### " + reading.heading, reading.body);
      const { other, aspect } = reading;
      const event: HourFact = { type: "aspect", startsAt: hour.start, title: "Unrelated label", aspect,
        planets: [ruler, other], fromSign: reading.signs?.[ruler], toSign: reading.signs?.[other] };
      assert.equal(hourContact(hour, event), reading);
      assert.equal(hourContact(hour, { ...event, planets: [other, ruler], fromSign: event.toSign, toSign: event.fromSign }), reading);
      assert.equal(hourContact(hour, { ...event, startsAt: hour.end }), undefined);
      assert.equal(hourContact(hour, { ...event, startsAt: "2026-12-16T04:29:59.999Z" }), undefined);
      assert.equal(hourContact(hour, { ...event, planets: [ruler, "Neptune"] }), undefined);
      assert.equal(hourContact(hour, { ...event, planets: undefined, title: reading.heading }), undefined);
      assert.equal(hourContact(hour, { ...event, aspect: "conjunction" }), undefined);
      assert.equal(hourContact(hour, { ...event, type: "ingress" }), undefined);
      if (reading.signs) {
        assert.equal(hourContact(hour, { ...event, fromSign: "Leo" }), undefined);
        assert.equal(hourContact(hour, { ...event, toSign: undefined }), undefined);
      }
      if (aspect === "trine" || aspect === "sextile") {
        const conflict: HourFact = { type: "aspect", startsAt: "2026-12-16T05:12:00Z", planets: ["Moon", "Mars"], aspect: "square", title: "" };
        assert.equal(await timingForContact(hour, event, [conflict]), undefined);
        assert.equal(await timingForContact(hour, event, [{ ...conflict, type: "void",
          startsAt: "2026-12-15T23:30:00Z", endsAt: "2026-12-16T04:31:00Z" }]), undefined);
      }
    }
  }
  const source = blocks.join("\n\n");
  assert.equal(source.split(/\s+/u).length, 2540);
  assert.equal(createHash("sha256").update(source).digest("hex"), "852e22628c2475a6afc4f7e5fb50c818893a3279cd808a1d35a069cd54e27c8f");
}
