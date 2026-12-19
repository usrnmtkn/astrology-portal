import { verifyHourReadings } from "../tests/helpers/calendar-hour-readings.mts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calendarSubscriptionFixture } from "../tests/helpers/calendar-subscription-fixture.js";
import { escapeCalendarText, foldCalendarLine, serializeCalendarFeed, selectCalendarFeedCopy } from "../api/_lib/calendar-feed.js";
import { getCalendarSubscriptionEvents, getLunarCalendarMonth } from "../apps/web/src/services/ephemeris.js";
import { calendarSubscriptionUrls, calendarFeedCategories, calendarLocationParams } from "../apps/web/src/features/calendar/calendarSubscription.js";
import { calendarPlanetaryDay, shiftCalendarDate } from "../api/_lib/calendar-planetary-planning.js";
import { planetaryHourCycle } from "../src/shared/features/calendar/calendarPlanetaryHours.js";
import { calendarLocalDateKey } from "../apps/web/src/features/calendar/calendarPhaseLabel.js";
import { calendarSkyV4LunationContentKey, calendarEventGeneratedContentKeys } from "../apps/web/src/features/calendar/calendarContentKeys.js";
import { verifyCalendarFeedRuntimeImports } from "../tests/helpers/calendar-feed-runtime.mts";
import { calendarFeedDescription, calendarReadingUrl } from "../apps/web/src/features/calendar/calendarFeedPreview.js";
import { calendarFeedCopyReader } from "../api/_lib/calendar-feed-copy.js";
import { skyPlacementSourceRecords } from "../api/_lib/sky-placement-sources.js";
import { verifyCalendar2027Coverage } from "../tests/helpers/calendar-2027-coverage.mts";
import { isHandoffKeyEvent } from "../apps/web/src/features/calendar/calendarHandoff.js";
import { verifyCalendar2027ApprovedReadings } from "../tests/helpers/calendar-2027-approved-copy.js";

verifyCalendarFeedRuntimeImports();
await verifyHourReadings();
const fixture = await calendarSubscriptionFixture();
const options = { include: ["key"], reminder: "At the time", timeZone: "America/New_York" };
const owner = { authorization: "Bearer fixture-owner" };
try {
  const previewBody = "First sentence.\n\nThe second includes 12.5 degrees. Third sentence! Fourth sentence stays in the app.";
  assert.equal(calendarFeedDescription(previewBody, ""), previewBody);
  assert.equal(calendarFeedDescription("# Event title\n\n**First sentence.** Complete final sentence.", ""), "# Event title\n\n**First sentence.** Complete final sentence.");
  const readingPath = (id: string, date = "2026-09-21", timeZone = "America/New_York") => `/api/calendar-reading?${new URLSearchParams({ id, date, timeZone })}`;
  assert.equal((await fixture.invoke(readingPath("week-2026-09-21"), "POST")).status, 405);
  assert.equal((await fixture.invoke(readingPath("week-2026-09-21", "2026-02-30"))).status, 400);
  assert.equal((await fixture.invoke(readingPath("week-2026-09-21", "2026-09-21", "invalid"))).status, 400);
  assert.equal((await fixture.invoke(readingPath("../secrets"))).status, 400);
  assert.equal((await fixture.invoke(readingPath("week-2026-09-22"))).status, 404, "A fabricated weekly identity cannot produce a reading");
  const deployment = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const patterns = Object.keys(deployment.functions);
  assert(patterns.indexOf("api/calendar-feed.ts") < patterns.indexOf("api/**/*.ts"), "Vercel must match the feed's explicit configuration before the catch-all");
  assert.equal(deployment.functions["api/calendar-feed.ts"].includeFiles, "packages/swisseph-wasm/wasm/*");
  await fixture.db.exec("set role anon");
  await assert.rejects(fixture.db.query("select * from calendar_subscriptions"), /permission denied/);
  await assert.rejects(fixture.db.query("insert into calendar_feed_events(draft) values ('{}')"), /permission denied/);
  await fixture.db.exec("set role authenticated");
  await assert.rejects(fixture.db.query("select * from calendar_feed_events"), /permission denied/);
  await fixture.db.exec("reset role");
  assert.equal((await fixture.invoke("/api/admin/calendar-feed-events")).status, 401);
  const created = await fixture.invoke("/api/calendar-subscriptions", "POST", options);
  assert.equal(created.status, 201); const subscription = created.json().subscription;
  assert.equal((await fixture.invoke("/api/calendar-subscriptions", "POST", { ...options, include: [] })).status, 400);
  assert.equal((await fixture.invoke("/api/calendar-subscriptions", "POST", { ...options, timeZone: "bad-zone" })).status, 400);
  const second = (await fixture.invoke("/api/calendar-subscriptions", "POST", options)).json().subscription;
  assert.notEqual(subscription.token, second.token);
  const rows = (await fixture.db.query("select token_hash, manage_token_hash from calendar_subscriptions")).rows;
  assert(!JSON.stringify(rows).includes(subscription.token));
  const path = `/feed/${subscription.token}.ics`;
  assert.equal((await fixture.invoke("/feed/not-a-token.ics")).status, 404);
  assert.equal((await fixture.invoke(`/feed/${"Z".repeat(43)}.ics`)).status, 404);
  assert.equal((await fixture.invoke("/api/calendar-subscriptions", "PATCH", { ...options, ...subscription, manageToken: second.manageToken, expectedUpdatedAt: subscription.updatedAt })).status, 409);
  const event = { title: "Community calendar session", description: "Synthetic Tarot opening.\n\nEditor notes: deliberate owner prose — heaven, 2025, and whether. Complete final sentence 🌙.", start: "2026-10-04T18:00:00.000Z", end: "2026-10-04T19:00:00.000Z", allDay: false, category: "key", url: "https://example.com/event" };
  let saved = (await fixture.invoke("/api/admin/calendar-feed-events", "POST", { action: "draft", event }, owner)).json().event;
  assert.equal((await fixture.invoke(readingPath(`event-${saved.id}`, "2026-10-04"))).status, 404, "Drafts cannot be opened through public links");
  const draftFeed = await fixture.invoke(path); assert.equal(draftFeed.status, 200); assert(!draftFeed.body.includes(event.title));
  let published = await fixture.invoke("/api/admin/calendar-feed-events", "PATCH", { action: "publish", event, id: saved.id, expectedUpdatedAt: saved.updated_at }, owner);
  assert.equal(published.status, 200); saved = published.json().event;
  const first = await fixture.invoke(path); assert.equal(first.status, 200); assert.match(first.headers["content-type"], /text\/calendar/); assert(first.body.includes(event.title));
  const uid = `event-${saved.id}@tldrastro`; assert(first.body.includes(`UID:${uid}`)); assert(first.body.includes("TRIGGER:PT0S"));
  assert(first.body.replace(/\r\n /gu, "").includes(`DESCRIPTION:${escapeCalendarText(event.description)}`));
  const linked = await fixture.invoke(readingPath(`event-${saved.id}`, "2026-10-04"));
  assert.equal(linked.status, 200);
  assert.equal(linked.json().reading.body, event.description);
  assert.equal(linked.json().reading.sourceUrl, event.url);
  assert(!linked.body.includes("draft") && !linked.body.includes(subscription.token));
  const eventLink = linked.json().reading.url;
  assert(first.body.replace(/\r\n /gu, "").includes(`Read more: ${eventLink}`), "Calendar clients display a link even if they hide the ICS URL field");
  assert.equal((await fixture.invoke(path, "HEAD")).body, "");
  assert.equal((await fixture.invoke(path, "GET", undefined, { "if-none-match": first.headers.etag })).status, 304);
  const changed = { ...event, title: "Updated community session", description: previewBody };
  const beforeDraft = saved.updated_at;
  saved = (await fixture.invoke("/api/admin/calendar-feed-events", "PATCH", { action: "draft", event: changed, id: saved.id, expectedUpdatedAt: saved.updated_at }, owner)).json().event;
  assert.equal((await fixture.invoke(path)).headers.etag, first.headers.etag, "Drafts do not change published feed or ETag");
  assert.equal((await fixture.invoke("/api/admin/calendar-feed-events", "PATCH", { action: "publish", event: changed, id: saved.id, expectedUpdatedAt: beforeDraft }, owner)).status, 409);
  saved = (await fixture.invoke("/api/admin/calendar-feed-events", "PATCH", { action: "publish", event: changed, id: saved.id, expectedUpdatedAt: saved.updated_at }, owner)).json().event;
  const updated = await fixture.invoke(path, "GET", undefined, { "if-none-match": first.headers.etag });
  assert.equal(updated.status, 200); assert.notEqual(updated.headers.etag, first.headers.etag); assert(updated.body.includes(changed.title)); assert.equal(updated.body.split(`UID:${uid}`).length, 2); assert(updated.body.includes("SEQUENCE:3"));
  assert((await fixture.invoke(`/feed/${second.token}.ics`)).body.includes(changed.title), "Existing subscriptions receive additions and edits");
  assert(updated.body.replace(/\r\n /gu, "").includes(escapeCalendarText(previewBody)), "Subscriptions preserve the complete published reading");
  const revisedReading = (await fixture.invoke(readingPath(`event-${saved.id}`, "2026-10-04"))).json().reading;
  assert.equal(revisedReading.body, previewBody, "The same event link retains the complete published body after edits");
  assert.equal(revisedReading.url, eventLink);
  const changedOptions = await fixture.invoke("/api/calendar-subscriptions", "PATCH", { ...options, reminder: "Day before", ...subscription, expectedUpdatedAt: subscription.updatedAt });
  assert.equal(changedOptions.status, 200);
  const preferred = (await fixture.invoke(path)).body.split("BEGIN:VEVENT").find(part => part.includes(`UID:${uid}`))!;
  assert(preferred.includes("TRIGGER:-P1D")); assert(preferred.includes("SEQUENCE:4"), "Preference changes advance the event version");
  saved = (await fixture.invoke("/api/admin/calendar-feed-events", "PATCH", { action: "cancel", id: saved.id, expectedUpdatedAt: saved.updated_at }, owner)).json().event;
  const cancelled = (await fixture.invoke(path)).body.split("BEGIN:VEVENT").find(part => part.includes(`UID:${uid}`))!;
  assert(cancelled.includes("STATUS:CANCELLED")); assert(cancelled.includes("SEQUENCE:5")); assert(!cancelled.includes("BEGIN:VALARM"));
  assert.equal((await fixture.invoke("/api/admin/calendar-feed-events", "POST", { action: "draft", event: { ...event, start: "2026-02-30T18:00:00.000Z" } }, owner)).status, 400);
  assert.equal((await fixture.invoke("/api/admin/calendar-feed-events", "POST", { action: "publish", event: { ...event, url: "javascript:alert(1)" } }, owner)).status, 400);
  assert.equal((await fixture.invoke("/api/admin/calendar-feed-events", "POST", { action: "publish", event: { ...event, description: "{{unresolved}}" } }, owner)).status, 422);
  fixture.setStorageFailure(true); assert.equal((await fixture.invoke(path)).status, 503); fixture.setStorageFailure(false);
  const folded = foldCalendarLine("DESCRIPTION:" + "🌙 naïve, ".repeat(40));
  for (const line of folded.split("\r\n")) assert(Buffer.byteLength(line) <= 75);
  assert.equal(folded.replace(/\r\n /gu, ""), "DESCRIPTION:" + "🌙 naïve, ".repeat(40));
  const allDay = serializeCalendarFeed([{ ...event, readingId: "day", uid: "day@tldrastro", start: "2026-10-04", end: "2026-10-05", allDay: true, modified: "2026-09-22T00:00:00Z", sequence: 1 }], options as any);
  assert(allDay.includes("DTSTART;VALUE=DATE:20261004\r\nDTEND;VALUE=DATE:20261005"));
  const links = calendarSubscriptionUrls(subscription.token, "https://calendar.example"); assert(links.https.startsWith("https://calendar.example/feed/")); assert(links.webcal.startsWith("webcal://")); assert.equal(new URL(links.google).searchParams.get("cid"), links.webcal);
  // Request-scoped publication selection cannot leak drafts, retired rows or stale versions.
  const key = "sky.test.calendar", source = { id: "source", content_key: key, status: "LIVE", lane: "serving", body: "Exact published first and last sentence.", updated_at: "2026-09-22T00:00:00Z", source_snapshot: { review_status: "approved" } };
  const ledger = new Map([[key, { content_key: key, state: "live", revision: 1, row_id: source.id, row_updated_at: source.updated_at, updated_at: source.updated_at } as any]]);
  assert.equal(selectCalendarFeedCopy([key], "2026-10-04", [source], ledger)?.body, source.body);
  assert.equal(selectCalendarFeedCopy([key], "2026-10-04", [{ ...source, updated_at: "2026-09-23T00:00:00Z" }], ledger), null);
  assert.equal(selectCalendarFeedCopy([key], "2026-10-04", [{ ...source, sections: { packageDraft: { Body: "private" } } }], ledger), null);
  ledger.get(key).state = "retired"; assert.equal(selectCalendarFeedCopy([key], "2026-10-04", [source], ledger), null);
  // Compare two separate dates with the actual Calendar calculation, never catalog dates.
  const calculated = await getCalendarSubscriptionEvents(2026);
  const sun = calculated.find(event => event.type === "ingress" && event.planet === "Sun" && event.toSign === "Libra")!;
  assert(sun);
  const sunKey = "sky-placement/article/sun/libra", sunRecord = skyPlacementSourceRecords.get(sunKey)!;
  const sunRow = { ...source, id: "published-sun", content_key: sunKey, body: "", event_type: "sky-writeup-variable-import", sections: { packageRecord: sunRecord } };
  const sunLedger = new Map([[sunKey, { ...ledger.get(key), content_key: sunKey, state: "live", row_id: sunRow.id } as any]]);
  const sunBody = calendarFeedCopyReader(sunLedger, [sunRow]).eventBody(sun, options.timeZone, calculated);
  assert(sunBody.includes(sunRecord.placementArticle), "Variable-only Studio imports retain the approved canonical article");
  const sunRevision = { ...sunRow, sections: { packageRecord: { ...sunRecord, studio_version_status: "approved-serving-revision", placementArticle: "Published article opening. Published article ending." } } };
  assert(calendarFeedCopyReader(sunLedger, [sunRevision]).eventBody(sun, options.timeZone, calculated).includes("Published article opening. Published article ending."));
  assert.equal(calendarFeedCopyReader(sunLedger, [{ ...sunRevision, updated_at: "2026-09-23T00:00:00Z" }]).eventBody(sun, options.timeZone, calculated), "", "Stale canonical revisions cannot resurrect bundled or legacy copy");
  assert.equal(calendarFeedCopyReader(sunLedger, [{ ...sunRevision, review_state: "needs_review" }]).eventBody(sun, options.timeZone, calculated), "", "Held canonical revisions cannot resurrect bundled copy");
  sunLedger.get(sunKey).state = "retired";
  assert.equal(calendarFeedCopyReader(sunLedger, [sunRow]).eventBody(sun, options.timeZone, calculated), "", "Retired canonical articles cannot fall through to a legacy renderer");
  const sunRowId = "af2f1000-0000-4000-8000-000000000003";
  await fixture.db.query("insert into generated_interpretations(id,content_key,status,lane,body,updated_at,source_snapshot,sections) values($1,$2,'LIVE','serving','','2026-09-23T00:00:00Z',$3,$4)", [sunRowId, sunKey, JSON.stringify({ review_status: "approved" }), JSON.stringify(sunRevision.sections)]);
  await fixture.db.query("insert into content_publications(content_key,state,revision,row_id,row_updated_at,updated_at) select content_key,'live',1,id,updated_at,updated_at from generated_interpretations where id=$1", [sunRowId]);
  const sunSub = (await fixture.invoke("/api/calendar-subscriptions", "POST", { ...options, include: ["seasons"] })).json().subscription;
  // Publication edits must be later than the real subscription creation time;
  // a fixed September timestamp becomes stale as the test clock advances.
  const revisedSunAt = new Date(Date.parse(sunSub.updatedAt) + 86_400_000).toISOString();
  const sunEntry = async () => (await fixture.invoke(`/feed/${sunSub.token}.ics`)).body.replace(/\r\n /gu, "").split("BEGIN:VEVENT").find(part => part.includes(`event=${encodeURIComponent(sun.id)}`))!;
  const beforeSun = await sunEntry();
  assert((await fixture.invoke(readingPath(sun.id, calendarLocalDateKey(sun.startsAt, options.timeZone)))).json().reading.body.includes("Published article opening. Published article ending."));
  const revisedSun = { packageRecord: { ...sunRevision.sections.packageRecord, placementArticle: "Updated article opening. Updated article ending." } };
  await fixture.db.query("update generated_interpretations set sections=$2,updated_at=$3 where id=$1", [sunRowId, JSON.stringify(revisedSun), revisedSunAt]);
  await fixture.db.query("update content_publications set revision=2,row_updated_at=$2,updated_at=$2 where row_id=$1", [sunRowId, revisedSunAt]);
  const afterSun = await sunEntry();
  assert((await fixture.invoke(readingPath(sun.id, calendarLocalDateKey(sun.startsAt, options.timeZone)))).json().reading.body.includes("Updated article opening. Updated article ending."));
  assert.equal(afterSun.match(/UID:([^\r]+)/)![1], beforeSun.match(/UID:([^\r]+)/)![1]);
  assert(Number(afterSun.match(/SEQUENCE:(\d+)/)![1]) > Number(beforeSun.match(/SEQUENCE:(\d+)/)![1]), "Published package edits advance the same event's calendar version");
  assert(afterSun.includes(`LAST-MODIFIED:${revisedSunAt.replace(/[-:]/gu, "").replace(/\.\d{3}Z$/u, "Z")}`));
  const moon = calculated.find(event => event.type === "lunation" && event.primary && event.dateKey !== calendarLocalDateKey(event.startsAt, "America/New_York"))!;
  assert(moon, "Exercise an event that occurs on different local and UTC dates");
  const localDate = calendarLocalDateKey(moon.startsAt, "America/New_York");
  const moonKey = calendarSkyV4LunationContentKey({ ...moon, dateKey: localDate })!;
  const rowId = "af2f1000-0000-4000-8000-000000000001";
  await fixture.db.query("insert into generated_interpretations(id,content_key,target_date,status,lane,body,updated_at,source_snapshot) values($1,$2,$3,'LIVE','serving',$4,now(),$5)", [rowId, moonKey, localDate, "Published opening. Complete published ending.", JSON.stringify({ review_status: "approved" })]);
  await fixture.db.query("insert into content_publications(content_key,state,revision,row_id,row_updated_at,updated_at) select content_key,'live',1,id,updated_at,updated_at from generated_interpretations where id=$1", [rowId]);
  const moonSub = (await fixture.invoke("/api/calendar-subscriptions", "POST", { ...options, include: ["lunations"] })).json().subscription;
  const moonPath = `/feed/${moonSub.token}.ics`;
  const moonFeed = (await fixture.invoke(moonPath)).body.replace(/\r\n /gu, "");
  assert(moonFeed.includes("DESCRIPTION:Published opening. Complete published ending."), "Published Calendar copy uses the subscriber's local event date");
  assert(moonFeed.includes("First Quarter Moon") && moonFeed.includes("Last Quarter Moon"));
  assert(moonFeed.includes(`?date=${localDate}#calendar?view=day&date=${localDate}&event=${encodeURIComponent(moon.id)}`));
  const exactMoonReading = await fixture.invoke(readingPath(moon.id, localDate));
  assert.equal(exactMoonReading.status, 200); assert.equal(exactMoonReading.json().reading.id, moon.id);
  assert.equal(exactMoonReading.json().reading.body, "Published opening. Complete published ending.");
  const weekSub = (await fixture.invoke("/api/calendar-subscriptions", "POST", { ...options, include: ["weekly"] })).json().subscription;
  const weekFeed = (await fixture.invoke(`/feed/${weekSub.token}.ics`)).body.replace(/\r\n /gu, "");
  const week = await fixture.invoke(readingPath("week-2026-09-21"));
  assert.equal(week.status, 200);
  assert(week.json().reading.body.startsWith("A Full Moon in Aries arrives this week,"));
  assert(week.json().reading.body.endsWith("before turning one intense moment into a final verdict."));
  assert(weekFeed.includes(`DESCRIPTION:${escapeCalendarText(calendarFeedDescription(week.json().reading.body, week.json().reading.url))}`));
  const weeklyRecord = JSON.parse(readFileSync(new URL("../apps/web/src/content/fallbackArchitectureV3/bundled-initial-reader-rows-v3.json", import.meta.url), "utf8")).authoredCards.find((row: any) => row.contentKey === "authored/week-opener/full-moon");
  const weekRowId = "af2f1000-0000-4000-8000-000000000002";
  await fixture.db.query("insert into generated_interpretations(id,content_key,status,lane,body,updated_at,source_snapshot,sections) values($1,$2,'LIVE','serving',$3,now(),$4,$5)", [weekRowId, weeklyRecord.contentKey, weeklyRecord.body, JSON.stringify({ review_status: "approved" }), JSON.stringify({ packageRecord: weeklyRecord })]);
  await fixture.db.query("insert into content_publications(content_key,state,revision,row_id,row_updated_at,updated_at) select content_key,'live',1,id,updated_at,updated_at from generated_interpretations where id=$1", [weekRowId]);
  assert.equal((await fixture.invoke(readingPath("week-2026-09-21"))).json().reading.body, week.json().reading.body, "Published Studio package templates use the calculated sign and preserve the full approved body");
  const publishedWeekFeed = (await fixture.invoke(`/feed/${weekSub.token}.ics`)).body.replace(/\r\n /gu, "");
  assert(publishedWeekFeed.includes(`DESCRIPTION:${escapeCalendarText("A Full Moon in Aries arrives this week,")}`));
  assert(!publishedWeekFeed.includes("{{signTitle}}"));
  const weekRow = { ...source, content_key: weeklyRecord.contentKey, sections: { packageRecord: weeklyRecord } };
  const weekLedger = new Map([[weeklyRecord.contentKey, { ...ledger.get(key), content_key: weeklyRecord.contentKey, state: "live" } as any]]);
  assert.equal(selectCalendarFeedCopy([weeklyRecord.contentKey], "2026-09-21", [{ ...weekRow, sections: { packageRecord: { ...weeklyRecord, review_status: "needs_review" } } }], weekLedger, "Aries"), null);
  assert.equal(selectCalendarFeedCopy([weeklyRecord.contentKey], "2026-09-21", [{ ...weekRow, sections: { packageRecord: { ...weeklyRecord, body: "{{unknownSlot}}" } } }], weekLedger, "Aries"), null);
  await fixture.db.query("update content_publications set state='retired',revision=2 where content_key='authored/week-opener/full-moon'");
  assert.equal((await fixture.invoke(readingPath("week-2026-09-21"))).json().reading.body, "", "Retired bundled copy cannot reappear in the app link");
  const linkedUrl = new URL(calendarReadingUrl("https://example.com", localDate, moon.id, options.timeZone));
  assert.equal(new URLSearchParams(linkedUrl.hash.split("?")[1]).get("event"), moon.id);
  assert.equal(new URLSearchParams(linkedUrl.hash.split("?")[1]).get("timeZone"), options.timeZone);
  // Dated content uses the shared LIVE/serving gate; undated sources also
  // require the exact ledger version (checked above).
  await fixture.db.query("update generated_interpretations set body=$2,status='DRAFT',lane='reference',updated_at=clock_timestamp() where id=$1", [rowId, "Revised published opening. Complete revised ending."]);
  assert(!(await fixture.invoke(moonPath)).body.includes("Revised published opening"), "Draft Calendar copy cannot enter a subscription");
  await fixture.db.query("update generated_interpretations set status='LIVE',lane='serving',updated_at=clock_timestamp() where id=$1", [rowId]);
  await fixture.db.query("update content_publications set row_updated_at=(select updated_at from generated_interpretations where id=$1),updated_at=clock_timestamp(),revision=2 where content_key=$2", [rowId, moonKey]);
  assert((await fixture.invoke(moonPath)).body.replace(/\r\n /gu, "").includes("DESCRIPTION:Revised published opening. Complete revised ending."), "Existing URL reads newly published copy without redeployment");
  for (const month of [2, 8]) {
    const calendar = await getLunarCalendarMonth({ label: "UTC", latitude: 0, longitude: 0, timeZone: "UTC" }, new Date(Date.UTC(2026, month, 15)), { detail: "full" });
    const fullMoon = calendar.events.find(item => item.type === "lunation" && item.title.includes("Full") && Number(item.dateKey.slice(5, 7)) === month + 1)!;
    const equivalent = calculated.find(item => item.type === "lunation" && item.title === fullMoon.title && item.dateKey === fullMoon.dateKey)!;
    assert(equivalent); assert(Math.abs(Date.parse(equivalent.startsAt) - Date.parse(fullMoon.startsAt)) < 60000);
  }
  const events2027 = await verifyCalendar2027Coverage();
  const keyFeed = (await fixture.invoke(`/feed/${second.token}.ics`)).body.replace(/\r\n /gu, "");
  assert(!keyFeed.includes("CATEGORIES:void-moons"), "Existing selections do not silently add void-of-course events");
  for (const event of events2027.filter(event => isHandoffKeyEvent(event))) {
    assert(keyFeed.includes(`event=${encodeURIComponent(event.id)}`), `${event.title}: existing key subscriptions receive 2027 highlights`);
  }
  const standardCategories = calendarFeedCategories.filter(category => category !== "daily-guidance");
  const allSub = (await fixture.invoke("/api/calendar-subscriptions", "POST", { ...options, include: standardCategories })).json().subscription;
  const allFeed = await fixture.invoke(`/feed/${allSub.token}.ics`);
  assert.equal(allFeed.status, 200);
  // A saved v2 Pluto station is the largest measured 2026–27 shift.
  const legacyStation = "station-pluto-direct-2027-10-18T03:52:31.999Z";
  const stationReading = await fixture.invoke(readingPath(legacyStation, "2027-10-17"));
  assert.equal(stationReading.status, 200);
  assert.equal(stationReading.json().reading.id, legacyStation);
  const currentStation = events2027.find(e => e.type === "station" && e.planet === "Pluto" && e.direction === "direct")!;
  assert.notEqual(currentStation.id, legacyStation);
  const stableUid = "astro-" + (await import("node:crypto")).createHash("sha256").update(legacyStation).digest("hex") + "@tldrastro";
  const refreshed = allFeed.body.replace(/\r\n /gu, "").split("BEGIN:VEVENT").filter(item => item.includes("UID:" + stableUid));
  assert.equal(refreshed.length, 1);
  assert(refreshed[0].includes(encodeURIComponent(currentStation.id)));
  const allEntries = allFeed.body.replace(/\r\n /gu, "").split("BEGIN:VEVENT");
  const august = await getLunarCalendarMonth(
    { label: "New York", latitude: 40.7128, longitude: -74.006, timeZone: options.timeZone },
    new Date("2026-08-13T16:00:00Z"), { detail: "full" }
  );
  const periods = august.days.find(day => day.dateKey === "2026-08-13")?.voidOfCoursePeriods ?? [];
  assert.equal(periods.length, 2, "A civil day shows every overlapping void window");
  assert.deepEqual(periods.map(period => [period.sign, period.nextSign]), [["Leo", "Virgo"], ["Virgo", "Libra"]]);
  assert(august.days.some(day => day.voidOfCoursePeriods?.some(period =>
    Date.parse(period.until!) - Date.parse(period.startsAt!) < 3 * 3_600_000
    && !(Date.parse(period.startsAt!) <= Date.parse(`${day.dateKey}T16:00:00Z`) && Date.parse(period.until!) > Date.parse(`${day.dateKey}T16:00:00Z`))
  )), "Windows that do not include local noon remain visible");
  const voidEntries = allEntries.filter(entry => entry.includes("CATEGORIES:void-moons"));
  for (const entry of voidEntries) {
    assert.match(entry, /DESCRIPTION:Moon in VOC until it enters [A-Z][a-z]+ at \d{1,2}:\d{2} [AP]M\./u);
  }
  const voidUids = voidEntries.map(entry => entry.match(/\r\nUID:([^\r]+)/u)?.[1]);
  assert(voidUids.length > 200 && voidUids.every(Boolean));
  assert.equal(new Set(voidUids).size, voidUids.length, "A physical window has one UID even at a year boundary");
  const toIcsTime = (iso: string) => iso.replace(/[-:]/gu, "").replace(/\.\d{3}Z$/u, "Z");
  const voidReadings = ["Moon in VOC until it enters Virgo at 6:18 AM.", "Moon in VOC until it enters Libra at 10:19 AM."];
  for (const [index, period] of periods.entries()) {
    assert(period.eventId && period.startsAt && period.until);
    const entry = voidEntries.find(value => value.includes(`event=${encodeURIComponent(period.eventId!)}`));
    assert(entry?.includes(`DTSTART:${toIcsTime(period.startsAt)}\r\n`));
    assert(entry.includes(`DTEND:${toIcsTime(period.until)}\r\n`));
    const linked = await fixture.invoke(readingPath(period.eventId, calendarLocalDateKey(period.startsAt, options.timeZone)));
    assert.equal(linked.status, 200);
    const reading = linked.json().reading;
    assert.equal(reading.start, period.startsAt);
    assert.equal(reading.end, period.until);
    assert.equal(reading.body, voidReadings[index]);
    assert(entry.includes(escapeCalendarText(reading.body)));
    assert(!linked.body.includes(allSub.token));
  }
  for (const event of events2027) {
    assert.equal(allEntries.filter(entry => entry.includes(`event=${encodeURIComponent(event.id)}`)).length, 1, `${event.title}: every calculated event is exported once when all categories are chosen`);
  }
  const lunar = events2027.find(event => event.lunationAspectKey === "sky.lunation.full-moon.libra.trine.uranus.gemini");
  assert(lunar, "The calculated 2027 Full Moon contact retains its lunation source identity");
  const lunarCalendar = await getLunarCalendarMonth({ label: "UTC", latitude: 0, longitude: 0, timeZone: "UTC" }, new Date(lunar.startsAt), { detail: "full" });
  assert(lunarCalendar.events.some(event => event.lunationAspectKey === lunar.lunationAspectKey
    && Math.abs(Date.parse(event.startsAt) - Date.parse(lunar.startsAt)) < 60_001), "Calendar and annual export attach the same lunar source to the physical contact");
  const lunarKey = "lunation.full.libra.trine.uranus.gemini";
  const lunarBody = "Synthetic reusable Full Moon opening.\n\nSecond complete paragraph.\n\nThird complete paragraph.\n\nThe full approved final sentence remains in the Calendar link and subscription.";
  const lunarRowId = "af2f1000-0000-4000-8000-000000000005";
  await fixture.db.query("insert into generated_interpretations(id,content_key,status,lane,body,updated_at,source_snapshot) values($1,$2,'LIVE','serving',$3,now(),$4)", [lunarRowId, lunarKey, lunarBody, JSON.stringify({ review_status: "approved", content_role: "full_copy" })]);
  await fixture.db.query("insert into content_publications(content_key,state,revision,row_id,row_updated_at,updated_at) select content_key,'live',1,id,updated_at,updated_at from generated_interpretations where id=$1", [lunarRowId]);
  const lunarReadingPath = readingPath(lunar.id, calendarLocalDateKey(lunar.startsAt, options.timeZone));
  assert.equal((await fixture.invoke(lunarReadingPath)).json().reading.body, lunarBody, "The linked reading preserves the entire lunation-specific source");
  const city = { latitude: 40.7128, longitude: -74.006, label: "New York" };
  const lunarDate = calendarLocalDateKey(lunar.startsAt, options.timeZone);
  const localDay = await calendarPlanetaryDay(lunarDate, options.timeZone, city);
  const sunrise = localDay.cycles.find(hour => hour.planetaryDate === lunarDate)!.start;
  // Exercise the adjacent civil date in the sunrise-to-sunrise schedule.
  const adjacent = shiftCalendarDate(lunarDate, lunar.startsAt < sunrise ? -1 : 1);
  const adjacentPath = readingPath("daily-" + adjacent, adjacent) + "&" + new URLSearchParams(calendarLocationParams(city));
  async function scheduledAspect() {
    const response = await fixture.invoke(adjacentPath);
    assert.equal(response.status, 200);
    const match = response.json().reading.planetarySchedule.aspects.find((event: { startsAt: string }) => event.startsAt === lunar!.startsAt);
    assert(match, "An exact contact remains visible even if its copy is unavailable");
    return match;
  }
  assert.equal((await scheduledAspect()).body, lunarBody, "The hour carries the complete, unedited reading for the actual contact");
  const lunarFeed = (await fixture.invoke(`/feed/${allSub.token}.ics`)).body.replace(/\r\n /gu, "");
  const lunarEntry = lunarFeed.split("BEGIN:VEVENT").find(entry => entry.includes(`event=${encodeURIComponent(lunar.id)}`));
  assert(lunarEntry?.includes(`DESCRIPTION:${escapeCalendarText(lunarBody)}`), "The actual ICS uses the complete Calendar lunation-specific reading");
  await fixture.db.query("update content_publications set state='retired',revision=revision+1 where content_key=$1", [lunarKey]);
  assert.equal((await fixture.invoke(lunarReadingPath)).json().reading.body, "", "A request-scoped retirement cannot revive generic or older lunar copy");
  assert.equal((await scheduledAspect()).body, undefined, "A retired passage stays out of the hour");
  const events2028 = await getCalendarSubscriptionEvents(2028);
  const newYearMoon = events2028.find(event => event.title === "Moon conjunction Lilith" && event.startsAt.startsWith("2028-01-01"))!;
  assert(newYearMoon && Math.abs(Date.parse(newYearMoon.startsAt) - Date.parse("2028-01-01T03:52:00Z")) <= 2000);
  assert.equal(calendarLocalDateKey(newYearMoon.startsAt, options.timeZone), "2027-12-31");
  const lateEastern = events2028.filter(event => calendarLocalDateKey(event.startsAt, options.timeZone) === "2027-12-31");
  assert(lateEastern.length > 0, "Exercise a 2027 local event whose exact UTC instant falls in 2028");
  for (const event of lateEastern) assert(allEntries.some(entry => entry.includes(`event=${encodeURIComponent(event.id)}`)), "Late December 31 events are not cut off at UTC New Year");
  const tokyoSub = (await fixture.invoke("/api/calendar-subscriptions", "POST", { ...options, include: standardCategories, timeZone: "Asia/Tokyo" })).json().subscription;
  const tokyoFeed = (await fixture.invoke(`/feed/${tokyoSub.token}.ics`)).body.replace(/\r\n /gu, "");
  const earlyTokyo = (await getCalendarSubscriptionEvents(2025)).filter(event => calendarLocalDateKey(event.startsAt, "Asia/Tokyo") === "2026-01-01");
  assert(earlyTokyo.some(event => event.title === "Moon trine Pluto" && Math.abs(Date.parse(event.startsAt) - Date.parse("2025-12-31T17:34:39Z")) <= 2000));
  assert(earlyTokyo.length > 0, "Exercise January 1 events whose UTC instants fall in the preceding year");
  for (const event of earlyTokyo) assert(tokyoFeed.includes(`event=${encodeURIComponent(event.id)}`));
  const outsideTokyo = events2027.filter(event => calendarLocalDateKey(event.startsAt, "Asia/Tokyo") === "2028-01-01");
  assert(outsideTokyo.some(event => event.title === "Mercury square Saturn" && Math.abs(Date.parse(event.startsAt) - Date.parse("2027-12-31T15:59:26Z")) <= 2000));
  assert(outsideTokyo.length > 0);
  for (const event of outsideTokyo) assert(!tokyoFeed.includes(`event=${encodeURIComponent(event.id)}`), "The feed ends at the subscriber's local New Year");
  const quarters = events2027.filter(event => /Quarter Moon/u.test(event.title));
  assert.equal(quarters.length, 24);
  for (const event of [quarters[0], quarters.find(event => /Last Quarter/u.test(event.title))!]) {
    assert.equal(calendarSkyV4LunationContentKey(event), null, "Quarter moons cannot select a Full Moon article");
    const reading = await fixture.invoke(readingPath(event.id, calendarLocalDateKey(event.startsAt, options.timeZone)));
    assert.equal(reading.status, 200);
    assert(reading.json().reading.body, `${event.title}: approved quarter-phase reading is available`);
    const entry = allEntries.find(part => part.includes(`event=${encodeURIComponent(event.id)}`))!;
    assert(entry.includes(`DESCRIPTION:${escapeCalendarText(reading.json().reading.body)}`), "The entire quarter reading reaches the ICS description");
  }
  const quarter = quarters[0], quarterDate = calendarLocalDateKey(quarter.startsAt, options.timeZone);
  const quarterKey = calendarEventGeneratedContentKeys(quarter).find(key => key.startsWith("authored/lunar-journal/"))!;
  const quarterBody = "Published quarter opening.\n\nSecond complete paragraph.\n\nThird complete paragraph.\n\nComplete fourth paragraph and final sentence.";
  const quarterRowId = "af2f1000-0000-4000-8000-000000000004";
  await fixture.db.query("insert into generated_interpretations(id,content_key,target_date,status,lane,body,updated_at,source_snapshot) values($1,$2,$3,'LIVE','serving',$4,now(),$5)", [quarterRowId, quarterKey, quarterDate, quarterBody, JSON.stringify({ review_status: "approved", content_role: "full_copy" })]);
  await fixture.db.query("insert into content_publications(content_key,state,revision,row_id,row_updated_at,updated_at) select content_key,'live',1,id,updated_at,updated_at from generated_interpretations where id=$1", [quarterRowId]);
  const quarterReading = await fixture.invoke(readingPath(quarter.id, quarterDate));
  assert.equal(quarterReading.json().reading.body, quarterBody);
  const quarterFeed = (await fixture.invoke(`/feed/${allSub.token}.ics`)).body.replace(/\r\n /gu, "");
  assert(quarterFeed.includes(`DESCRIPTION:${escapeCalendarText(quarterBody)}`), "Existing feeds receive a complete published quarter reading without truncation");
  const phaseKey = "fallback-hook/moon-phase/first-quarter";
  const retiredPhase = new Map([[phaseKey, { content_key: phaseKey, state: "retired", revision: 1 } as any]]);
  assert.equal(calendarFeedCopyReader(retiredPhase).eventBody(quarter, options.timeZone, events2027), "", "Retired quarter copy cannot reappear through a bundled fallback");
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
  const planningOptions = { ...options, include: [...calendarFeedCategories] };
  assert.equal((await fixture.invoke("/api/calendar-subscriptions", "POST", planningOptions)).status, 400);
  assert.equal((await fixture.invoke("/api/calendar-subscriptions", "POST", { ...planningOptions, location: { ...city, longitude: 181 } })).status, 400);
  const planningSubscription = await fixture.invoke("/api/calendar-subscriptions", "POST", { ...planningOptions, location: city });
  assert.equal(planningSubscription.status, 201);
  const savedPlan = planningSubscription.json().subscription;
  const planningFeedPath = `/feed/${savedPlan.token}.ics`;
  const planningFeed = await fixture.invoke(planningFeedPath);
  assert.equal(planningFeed.status, 200);
  assert(planningFeed.chunkCount > 1 && planningFeed.maxChunkBytes <= 65_536);
  assert(planningFeed.body.endsWith("END:VCALENDAR\r\n"));
  const dailyEntries = planningFeed.body.replace(/\r\n /gu, "").split("BEGIN:VEVENT").filter(entry => entry.includes("CATEGORIES:daily-guidance"));
  const currentYear = Number(calendarLocalDateKey(new Date().toISOString(), options.timeZone).slice(0, 4));
  assert.equal(dailyEntries.length, (Date.UTC(currentYear + 2, 0, 1) - Date.UTC(currentYear, 0, 1)) / 86_400_000);
  const date = "2026-11-01";
  const id = `daily-${date}`;
  const params = new URLSearchParams(calendarLocationParams(city));
  const dailyPath = readingPath(id, date);
  assert.equal((await fixture.invoke(dailyPath)).status, 400);
  assert.equal((await fixture.invoke(`${readingPath(id, "2026-11-02")}&${params}`)).status, 404);
  const dailyReading = await fixture.invoke(`${dailyPath}&${params}`);
  assert.equal(dailyReading.status, 200);
  const reading = dailyReading.json().reading;
  assert.equal(reading.start, date);
  const schedule = reading.planetarySchedule;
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
  const planningEntry = dailyEntries.find(entry => entry.includes(`UID:${id}@tldrastro`));
  assert(planningEntry?.includes(escapeCalendarText(calendarFeedDescription(reading.body, reading.url))));
  const overlapDate = "2026-08-13";
  const overlapId = "daily-" + overlapDate;
  const overlapReading = await fixture.invoke(readingPath(overlapId, overlapDate) + "&" + params);
  assert.equal(overlapReading.status, 200);
  const overlap = overlapReading.json().reading;
  const overlapEntry = dailyEntries.find(entry => entry.includes("UID:" + overlapId + "@tldrastro"));
  assert(overlapEntry?.includes(escapeCalendarText(calendarFeedDescription(overlap.body, overlap.url))),
    "The two-year feed and dated reading agree for a day with multiple overlapping void periods");
  for (const value of [savedPlan.token, savedPlan.manageToken]) assert(!reading.url.includes(value));
  const disabled = await fixture.invoke("/api/calendar-subscriptions", "PATCH",
    { ...savedPlan, ...options, expectedUpdatedAt: savedPlan.updatedAt });
  assert.equal(disabled.status, 200);
  const stored = (await fixture.db.query("select latitude, longitude, location_label from calendar_subscriptions")).rows;
  assert(stored.every(row => row.latitude === null && row.longitude === null && row.location_label === null));
  assert(!(await fixture.invoke(planningFeedPath)).body.includes("CATEGORIES:daily-guidance"));
  console.log("PASS calendar subscriptions: actual handlers + PostgreSQL migration, unique URLs, auth/RLS, draft/publish/edit/cancel, same-URL refresh, ETag, reminders, full text, UTF-8 folding, provider links and calculation parity");
} finally { await fixture.close(); }
await verifyCalendar2027ApprovedReadings();
