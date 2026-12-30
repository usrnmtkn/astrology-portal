import legacyOffsets from "./swiss-calendar-legacy.json" with { type: "json" };
import { createHash } from "node:crypto";
import { getCalendarSubscriptionEvents, type LunarCalendarEvent } from "../../apps/web/src/services/ephemeris.js";
import { calendarEventGeneratedContentKeys, calendarSkyV4LunationContentKey } from "../../apps/web/src/features/calendar/calendarContentKeys.js";
import { isHandoffKeyEvent } from "../../apps/web/src/features/calendar/calendarHandoff.js";
import { calendarLocalDateKey } from "../../apps/web/src/features/calendar/calendarPhaseLabel.js";
import { isReaderServableGeneratedContentRow, isGeneratedContentReaderBoundaryAllowed } from "../../apps/web/src/content/generatedContentEligibility.js";
import { publicationAllowsContent, type ContentPublication } from "../../apps/web/src/content/contentPublicationState.js";
import { zonedDateTimeToUtc } from "../../apps/web/src/services/timezones.js";
import type { CalendarFeedCategory, CalendarFeedEvent, CalendarFeedEventRecord, CalendarSubscriptionOptions } from "../../apps/web/src/features/calendar/calendarSubscription.js";
import { calendarFeedCopyReader, calendarWeekCopyKeys } from "./calendar-feed-copy.js";
import { calendarFeedDescription, calendarReadingUrl } from "../../apps/web/src/features/calendar/calendarFeedPreview.js";
import { AdminHttpError } from "./admin-http.js";
import { allCalendarRows } from "./calendar-subscriptions.js";
import { isGovernedReaderEligible } from "../../apps/web/src/content/fallbackArchitectureV3/resolver/readerEligibility.browser.js";
import { calendarActivityGuidance, calendarActivityBody } from "../../src/shared/features/calendar/calendarActivityGuidance.js";
import { calendarPlanetaryDay, planetarySchedule, shiftCalendarDate, type PlanetarySchedule } from "./calendar-planetary-planning.js";

export type FeedEntry = CalendarFeedEvent & {
  planetarySchedule?: PlanetarySchedule;
  readingId: string; sourceUrl?: string; uid: string; modified: string; sequence: number; cancelled?: boolean
};
const factCache = new Map<string, Promise<LunarCalendarEvent[]>>();
async function yearFacts(year: number, includeVoidOfCourse: boolean) {
  const key = `${year}:${includeVoidOfCourse}`;
  let value = factCache.get(key);
  if (!value) {
    value = getCalendarSubscriptionEvents(year, { includeVoidOfCourse }); factCache.set(key, value);
    void value.catch(() => factCache.delete(key));
    if (factCache.size > 4) factCache.delete(factCache.keys().next().value!);
  }
  return value;
}
export function eventFeedCategory(event: LunarCalendarEvent): CalendarFeedCategory {
  if (event.type === "lunation") return "lunations";
  if (event.type === "void") return "void-moons";
  if (event.type === "station") return "retrogrades";
  if (event.type === "ingress") return event.planet === "Moon" ? "moon-signs" : event.planet === "Sun" ? "seasons" : "ingresses";
  return "aspects";
}
function contentKeys(event: LunarCalendarEvent) {
  if (event.type === "void") return [];
  const slug = (value: string) => value.toLowerCase().replace(/\s+/gu, "-");
  const canonical = event.type === "ingress" && event.planet && event.planet !== "Moon" && (event.toSign || event.sign)
    ? [`sky-placement/article/${slug(event.planet)}/${slug(event.toSign ?? event.sign!)}`]
    : event.type === "station" && event.planet ? [event.planet === "Lilith" ? "sky-lilith/station" : `authored/station/${slug(event.planet)}/${event.direction === "retrograde" ? "rx" : "direct"}`] : [];
  return [...new Set([calendarSkyV4LunationContentKey(event), ...calendarEventGeneratedContentKeys(event), ...canonical]
    .filter((key): key is string => Boolean(key) && !/^(fallback-|ms\/)/u.test(key!)))];
}
export function selectCalendarFeedCopy(keys: string[], date: string, rows: Record<string, any>[], publications: ReadonlyMap<string, ContentPublication>, weekSign?: string) {
  for (const key of keys) {
    const candidates = rows.filter(row => row.content_key === key && (!row.target_date || row.target_date === date))
      .sort((a, b) => Number(Boolean(b.target_date)) - Number(Boolean(a.target_date)) || b.updated_at.localeCompare(a.updated_at));
    for (const row of candidates) {
      const weeklyTemplate = weekSign !== undefined && calendarWeekCopyKeys.includes(key);
      const record = row.sections?.packageRecord;
      // Weekly openers are approved templates in Studio. Only this known
      // source and its calculated sign slot may cross the package boundary.
      if (record && ((!weeklyTemplate && record.content_role !== "full_copy") || record.contentKey !== key || !isGovernedReaderEligible(record))) continue;
      const source = record ? weeklyTemplate ? record.weeklyOverview ?? record.body : record.body : row.body;
      const body = typeof source === "string" && weeklyTemplate ? source.replaceAll("{{signTitle}}", weekSign) : source;
      // Only a complete published reader body crosses into the feed. Authoring
      // objects, package drafts, templates, and private metadata never do.
      if (row.status !== "LIVE" || row.lane !== "serving" || row.review_state || row.sections?.packageDraft
        || typeof body !== "string" || !body.trim() || /\{\{[^]*?\}\}/u.test(body)
        || !isReaderServableGeneratedContentRow({ ...row, content_key: key }) || !isGeneratedContentReaderBoundaryAllowed({ ...row, content_key: key })
        || !publicationAllowsContent(key, row.id, row.updated_at, row.target_date, publications)) continue;
      return { body, updatedAt: row.updated_at };
    }
  }
  return null;
}
async function publishedCopy(events: LunarCalendarEvent[]) {
  const keys = [...new Set([...events.flatMap(contentKeys), ...calendarWeekCopyKeys])];
  const rows: Record<string, any>[] = [], publications = new Map<string, ContentPublication>();
  // Mark the request-scoped ledger authoritative without mutating browser globals.
  publications.set("__content-publication-ledger/v1", {} as ContentPublication);
  // Include fallback lifecycle keys too: retired bundled prose must stay dark.
  const ledger = await allCalendarRows<ContentPublication>("content_publications", { select: "*", order: "content_key.asc" });
  ledger.forEach(record => publications.set(record.content_key, record));
  const groups = Array.from({ length: Math.ceil(keys.length / 60) }, (_, index) => keys.slice(index * 60, index * 60 + 60));
  for (let index = 0; index < groups.length; index += 4) {
    await Promise.all(groups.slice(index, index + 4).map(async group => {
      const filter = `in.(${group.map(key => `"${key.replace(/["\\]/gu, "")}"`).join(",")})`;
      const copy = await allCalendarRows("generated_interpretations", { select: "id,content_key,target_date,status,lane,review_state,updated_at,body,summary,headline,sections,source_snapshot,facts,provider,flags,event_type,surface", content_key: filter, status: "eq.LIVE", lane: "eq.serving", order: "id.asc" });
      rows.push(...copy);
    }));
  }
  return { rows, publications };
}
function calendarPlanningFactsByDate(events: LunarCalendarEvent[], firstDate: string, untilDate: string, timeZone: string) {
  const byDate = new Map<string, LunarCalendarEvent[]>();
  for (const event of events) {
    if (event.dateKey >= untilDate) continue;
    const lastDate = event.type === "void" && event.endsAt
      ? calendarLocalDateKey(new Date(Date.parse(event.endsAt) - 1).toISOString(), timeZone)
      : event.dateKey;
    // Void windows can begin outside the feed or continue into another local day.
    const startDate = event.dateKey < firstDate ? firstDate : event.dateKey;
    for (let date = startDate; date <= lastDate && date < untilDate; date = shiftCalendarDate(date, 1)) {
      const day = byDate.get(date);
      if (day) day.push(event);
      else byDate.set(date, [event]);
    }
  }
  return byDate;
}
// The v2 UID was a hash of the entire timestamp-bearing event id. Preserve
// that identity across feed refreshes, while publishing the new v3 times.
export function subscriptionIdentity(id: string) {
  const key = createHash("sha256").update(id).digest("hex").slice(0, 24);
  const offset = (legacyOffsets as Record<string, number>)[key];
  if (offset === undefined) return id;
  return id.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z$/i, stamp => {
    const old = new Date(Date.parse(stamp.toUpperCase()) + offset).toISOString();
    return stamp.endsWith("z") ? old.toLowerCase() : old;
  });
}

const voidCopyModified = "2026-12-19T16:50:00Z";
const factsModified = "2026-12-16T18:00:00Z";
export async function buildCalendarFeedEntries(options: CalendarSubscriptionOptions, origin: string, now = new Date(), onlyId?: string): Promise<FeedEntry[]> {
  const dailyDate = onlyId?.startsWith("daily-") ? onlyId.slice(6) : null;
  const year = Number((dailyDate ?? calendarLocalDateKey(now.toISOString(), options.timeZone)).slice(0, 4));
  const firstDate = `${year}-01-01`, untilDate = `${year + 2}-01-01`;
  const start = zonedDateTimeToUtc(firstDate, "12:00 AM", options.timeZone);
  const end = zonedDateTimeToUtc(untilDate, "12:00 AM", options.timeZone);
  const firstUTCYear = start.getUTCFullYear(), lastUTCYear = new Date(end.getTime() - 1).getUTCFullYear();
  const years = onlyId?.startsWith("event-") ? [] : onlyId ? [year - 1, year, year + 1]
    : Array.from({ length: lastUTCYear - firstUTCYear + 1 }, (_, index) => firstUTCYear + index);
  const planningLocation = options.include.includes("daily-guidance") && (!onlyId || dailyDate) ? options.location : undefined;
  const exportVoidOfCourse = options.include.includes("void-moons") && (!onlyId || onlyId.startsWith("void-"));
  const collected = (await Promise.all(years.filter(value => value >= 2020 && value <= 2100)
    .map(year => yearFacts(year, exportVoidOfCourse || Boolean(planningLocation))))).flat();
  // A void interval can be present in both adjacent UTC-year scans.
  const allFacts = [...new Map(collected.map(event => [event.id, event])).values()]
    .map(event => ({ ...event, dateKey: calendarLocalDateKey(event.startsAt, options.timeZone) }));
  const facts = allFacts.filter(event => {
    if (onlyId && event.id !== onlyId && subscriptionIdentity(event.id) !== onlyId) return false;
    if (event.type === "void") {
      return exportVoidOfCourse && Boolean(onlyId || event.endsAt
        && Date.parse(event.startsAt) < end.getTime() && Date.parse(event.endsAt) > start.getTime());
    }
    if (!onlyId && (event.dateKey < firstDate || event.dateKey >= untilDate)) return false;
    const category = eventFeedCategory(event);
    return options.include.includes(category) || options.include.includes("key") && isHandoffKeyEvent(event, event.dateKey);
  });
  // The interactive schedule can include the previous night and extends
  // to the next sunrise. Resolve each aspect against its own local date.
  const previous = dailyDate && shiftCalendarDate(dailyDate, -1);
  const following = dailyDate && shiftCalendarDate(dailyDate, 1);
  const planningFacts = !planningLocation ? [] : dailyDate
    ? allFacts.filter(event => event.dateKey === dailyDate ||
      (event.type === "aspect" && (event.dateKey === previous || event.dateKey === following)))
    : allFacts.filter(event => event.dateKey >= firstDate && event.dateKey < untilDate);
  const readPublished = () => publishedCopy(planningLocation ? planningFacts : facts);
  const [copy, custom] = await Promise.all([
    readPublished().catch(async error => {
      // Restart the entire read once so a failed page cannot leave a mixed ledger.
      if (!dailyDate || !(error instanceof AdminHttpError) || ![502, 503, 504].includes(error.statusCode)) throw error;
      await new Promise(resolve => setTimeout(resolve, 250));
      return readPublished();
    }),
    dailyDate ? [] : allCalendarRows<CalendarFeedEventRecord>("calendar_feed_events", { select: "id,published,cancelled,revision,published_at", published: "not.is.null", order: "id.asc" })
  ]);
  const reader = calendarFeedCopyReader(copy.publications, copy.rows);
  // Bundled compositions can depend on several published sources. Advance
  // their calendar version when the publication ledger changes, including
  // canonical article revisions and retirements with no root body field.
  const copyModified = [...copy.publications.values()].reduce((latest, publication) =>
    Date.parse(publication.updated_at) > Date.parse(latest) ? publication.updated_at : latest, factsModified);
  const version = (updatedAt?: string) => {
    const modified = updatedAt && Date.parse(updatedAt) > Date.parse(copyModified) ? updatedAt : copyModified;
    return { modified, sequence: Math.max(1, Math.floor((Date.parse(modified) - Date.UTC(2020, 0, 1)) / 1000)) };
  };
  const entries: FeedEntry[] = facts.map(event => {
    const text = event.type === "aspect" || event.type === "void" ? null
      : selectCalendarFeedCopy(contentKeys(event), event.dateKey, copy.rows, copy.publications);
    const stableId = subscriptionIdentity(event.id);
    return { readingId: onlyId ?? event.id, uid: `astro-${createHash("sha256").update(stableId).digest("hex")}@tldrastro`, title: event.title,
      description: text?.body ?? reader.eventBody(event, options.timeZone, allFacts), start: event.startsAt, end: event.endsAt && event.endsAt > event.startsAt ? event.endsAt : new Date(Date.parse(event.startsAt) + 60000).toISOString(),
      allDay: false, category: eventFeedCategory(event), url: calendarReadingUrl(origin, event.dateKey, event.id, options.timeZone),
      ...version(event.type === "void" ? voidCopyModified : text?.updatedAt) };
  });
  if (planningLocation) {
    const from = dailyDate ?? firstDate;
    const through = dailyDate ? shiftCalendarDate(dailyDate, 1) : untilDate;
    const factsByDate = calendarPlanningFactsByDate(allFacts, from, through, options.timeZone);
    for (let date = from; date < through; date = shiftCalendarDate(date, 1)) {
      const id = `daily-${date}`;
      const hours = await calendarPlanetaryDay(date, options.timeZone, planningLocation, Boolean(dailyDate));
      const readings = calendarActivityGuidance(date, factsByDate.get(date) ?? [], event => {
        const text = event.type === "aspect" || event.type === "void" ? null
          : selectCalendarFeedCopy(contentKeys(event), event.dateKey, copy.rows, copy.publications);
        return text?.body ?? reader.eventBody(event, options.timeZone, allFacts);
      }, options.timeZone);
      entries.push({
        readingId: id, uid: `${id}@tldrastro`, title: "Daily planning · Love, work, creativity & rest",
        // Only the interactive reading needs uncut sunrise-to-sunrise cycles.
        // The subscription continues to use the civil-day windows below.
        planetarySchedule: dailyDate ? await planetarySchedule(date, options.timeZone, hours.cycles, planningFacts,
          event => reader.eventBody(event, options.timeZone, allFacts), allFacts) : undefined,
        description: calendarActivityBody(readings, options.timeZone, hours),
        start: date, end: shiftCalendarDate(date, 1), allDay: true, category: "daily-guidance",
        url: calendarReadingUrl(origin, date, id, options.timeZone, planningLocation),
        ...version(readings.some(reading => reading.event.id.startsWith("void-")) ? voidCopyModified : undefined)
      });
    }
  }
  // Weekly entries have a dated identity and the same full reading as their app link.
  if (options.include.includes("weekly") && (!onlyId || onlyId.startsWith("week-"))) {
    for (let day = new Date(Date.UTC(year, 0, 1)); day.getUTCFullYear() <= year + 1; day = new Date(day.getTime() + 86400000)) {
      if (day.getUTCDay() !== 1) continue;
      const id = `week-${day.toISOString().slice(0, 10)}`;
      if (onlyId && id !== onlyId) continue;
      const date = day.toISOString().slice(0, 10), start = zonedDateTimeToUtc(date, "9:00 AM", options.timeZone);
      const weekEnd = new Date(day.getTime() + 6 * 86400000).toISOString().slice(0, 10);
      const week = reader.weekSource(allFacts.filter(event => event.dateKey >= date && event.dateKey <= weekEnd));
      const text = selectCalendarFeedCopy([week.key], date, copy.rows, copy.publications, week.signTitle);
      entries.push({ readingId: id, uid: `${id}@tldrastro`, title: "Weekly emotional forecast", description: text?.body ?? week.body, start: start.toISOString(), end: new Date(start.getTime() + 60000).toISOString(), allDay: false,
        category: "weekly", url: calendarReadingUrl(origin, date, id, options.timeZone), ...version(text?.updatedAt) });
    }
  }
  for (const row of custom) {
    const id = `event-${row.id}`;
    if (!row.published || !options.include.includes(row.published.category) || onlyId && id !== onlyId) continue;
    const date = row.published.allDay ? row.published.start : calendarLocalDateKey(row.published.start, options.timeZone);
    entries.push({ ...row.published, readingId: id, sourceUrl: row.published.url, url: calendarReadingUrl(origin, date, id, options.timeZone), uid: `event-${row.id}@tldrastro`, modified: row.published_at!, sequence: row.revision, cancelled: row.cancelled });
  }
  return entries.sort((a, b) => a.start.localeCompare(b.start) || a.uid.localeCompare(b.uid));
}
export function escapeCalendarText(value: string) { return value.replace(/\\/gu, "\\\\").replace(/\r\n|\r|\n/gu, "\\n").replace(/;/gu, "\\;").replace(/,/gu, "\\,").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/gu, ""); }
export function foldCalendarLine(line: string) {
  const lines: string[] = []; let current = "", bytes = 0;
  for (const character of line) {
    const length = Buffer.byteLength(character, "utf8");
    if (bytes + length > 75) { lines.push(current); current = " "; bytes = 1; }
    current += character; bytes += length;
  }
  lines.push(current); return lines.join("\r\n");
}
const calendarDateTime = (value: string) => new Date(value).toISOString().replace(/[-:]/gu, "").replace(/\.\d{3}Z$/u, "Z");
export function serializeCalendarFeed(entries: FeedEntry[], options: CalendarSubscriptionOptions) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//TLDR Astro//Calendar//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:TLDR Astro", `X-WR-TIMEZONE:${escapeCalendarText(options.timeZone)}`, "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  for (const event of entries) {
    lines.push("BEGIN:VEVENT", `UID:${event.uid}`, `DTSTAMP:${calendarDateTime(event.modified)}`, `LAST-MODIFIED:${calendarDateTime(event.modified)}`, `SEQUENCE:${event.sequence + 1}`,
      event.allDay ? `DTSTART;VALUE=DATE:${event.start.replace(/-/gu, "")}` : `DTSTART:${calendarDateTime(event.start)}`,
      event.allDay ? `DTEND;VALUE=DATE:${event.end.replace(/-/gu, "")}` : `DTEND:${calendarDateTime(event.end)}`,
      `SUMMARY:${escapeCalendarText(event.title)}`, `DESCRIPTION:${escapeCalendarText(calendarFeedDescription(event.description, event.url))}`, `CATEGORIES:${escapeCalendarText(event.category)}`, "TRANSP:TRANSPARENT", `STATUS:${event.cancelled ? "CANCELLED" : "CONFIRMED"}`);
    if (event.url) lines.push(`URL:${event.url.replace(/[\r\n]/gu, "")}`);
    if (options.reminder !== "None" && !event.cancelled) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `TRIGGER:${options.reminder === "Day before" ? "-P1D" : "PT0S"}`, `DESCRIPTION:${escapeCalendarText(event.title)}`, "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(foldCalendarLine).join("\r\n")}\r\n`;
}
