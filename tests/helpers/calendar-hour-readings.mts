import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { hourContact, timingForContact, type HourFact } from "../../api/_lib/calendar-hour-timing.js";
import { planetaryHourContacts, planetaryHourReadings as copy } from "../../api/_lib/calendar-planetary-hour-readings.js";
import type { CalendarPlanetaryHour, HourRuler } from "../../src/shared/features/calendar/calendarPlanetaryHours.js";

export async function verifyHourReadings() {
  // The December edition with the approved December 20 nighttime Moon wording. Pin paragraph boundaries, headings,
  // typographic punctuation and order. No second editable copy in the test.
  const symbols = { Sun: "☉", Moon: "☽", Mars: "♂", Mercury: "☿", Jupiter: "♃", Venus: "♀", Saturn: "♄" };
  // Check the Moon variants separately so the discontinued prompt cannot return on weekdays or with an aspect.
  const moon = copy.rulers.Moon;
  assert.match(moon.daytime.preview, /glamour magick/u);
  assert.match(moon.daytime.ritual, /protection and glamour magick/u);
  assert.doesNotMatch(JSON.stringify(moon.daytime), /dream/iu);
  assert.match(moon.ritual, /Ask Luna for guidance through your dreams\./u);
  assert.doesNotMatch(JSON.stringify([moon, planetaryHourContacts.Moon]), /intentions?/iu);
  const previews = (Object.keys(symbols) as HourRuler[]).map(ruler => copy.rulers[ruler].preview);
  assert.equal(createHash("sha256").update(previews.join("\n")).digest("hex"), "6d31849a1d24da127d3f3e2652235dca1615037f733fbbad37a1151d89914c4d");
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
  assert.equal(source.split(/\s+/u).length, 2441);
  assert.equal(createHash("sha256").update(source).digest("hex"), "72ffea7c3232271058574cb10ed7c35e1d3e12e729ac89dc658fc1abc4036e24");
}
