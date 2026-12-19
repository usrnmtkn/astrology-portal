import type { LunarCalendarEvent } from "../../../../apps/web/src/services/ephemeris";
import lunarJournalIndex from "../../../../apps/web/src/features/calendar/data/lunar-journal.index.json" with { type: "json" };

export const LUNAR_JOURNAL_PREFIX = "authored/lunar-journal/";

export type LunarJournalType =
  | "season"
  | "new"
  | "full"
  | "firstq"
  | "lastq"
  | "eclipse"
  | "equinox";

export type LunarJournalIndexEntry = {
  start: string;
  end: string;
  type: LunarJournalType;
  sign: string;
  title: string;
  contentKey?: string;
};

const SIGNS = [
  "Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo",
  "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"
] as const;

export const LUNAR_JOURNAL_INDEX = lunarJournalIndex as LunarJournalIndexEntry[];

export function isLunarJournalContentKey(key: string) {
  return key.startsWith(LUNAR_JOURNAL_PREFIX);
}

export function journalInstant(value: string) {
  if (/^\d{8}T\d{6}Z$/u.test(value)) {
    return Date.UTC(
      Number(value.slice(0, 4)),
      Number(value.slice(4, 6)) - 1,
      Number(value.slice(6, 8)),
      Number(value.slice(9, 11)),
      Number(value.slice(11, 13)),
      Number(value.slice(13, 15))
    );
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : NaN;
}

export function journalTypeForEvent(event: Pick<LunarCalendarEvent, "title" | "type" | "planet" | "eclipseType">): LunarJournalType | null {
  const title = event.title ?? "";
  if (event.eclipseType || /eclipse/i.test(title)) return "eclipse";
  if (/new moon/i.test(title)) return "new";
  if (/full moon/i.test(title)) return "full";
  if (/first quarter/i.test(title)) return "firstq";
  if (/last quarter|third quarter/i.test(title)) return "lastq";
  if (/equinox|solstice/i.test(title)) return "equinox";
  if (event.type === "ingress" && event.planet === "Sun") return "season";
  if (/season|sun enters/i.test(title)) return "season";
  return null;
}

function signFromTitle(title: string) {
  return SIGNS.find((sign) => new RegExp(`\\b${sign}\\b`, "i").test(title)) ?? "";
}

export function matchLunarJournalIndex(event: LunarCalendarEvent, promptsOnly = false) {
  const type = journalTypeForEvent(event);
  if (!type) return null;
  const sign = (event.sign ?? event.toSign ?? signFromTitle(event.title)).trim();
  const at = Date.parse(event.startsAt);
  const pool = LUNAR_JOURNAL_INDEX.filter((entry) => entry.type === type);
  const inWindow = pool.find((entry) => {
    const signOk = type === "equinox" || !entry.sign || !sign || entry.sign.toLowerCase() === sign.toLowerCase();
    const start = journalInstant(entry.start);
    const end = journalInstant(entry.end);
    return signOk && Number.isFinite(at) && Number.isFinite(start) && Number.isFinite(end) && at >= start && at <= end;
  });
  if (inWindow) return inWindow;
  // A dated Moon journal belongs to one cycle, including its eclipse and
  // times. Recurring Sun season material has its own reusable sign contract.
  if (type !== "season" && type !== "equinox") {
    if (!sign || !Number.isFinite(at)) return null;
    const sameSign = pool.filter(entry => entry.sign.toLowerCase() === sign.toLowerCase());
    // Imported journal calendars can be rounded to the minute with a
    // one-hour DST offset. Only match this occurrence, never a prior year.
    const close = sameSign.find(entry => Math.abs(at - journalInstant(entry.start)) < 61 * 60_000);
    return close ?? (promptsOnly ? sameSign[0] : null) ?? null;
  }
  return pool.find((entry) => entry.sign && sign && entry.sign.toLowerCase() === sign.toLowerCase())
    ?? pool.at(-1)
    ?? null;
}

export function lunarJournalContentKeyForEvent(event: LunarCalendarEvent) {
  const indexed = matchLunarJournalIndex(event)?.contentKey;
  if (indexed) return indexed;
  // Keep a publication address for this occurrence even when the bundled
  // journal stops in a previous year. A key alone never supplies a reading.
  const type = journalTypeForEvent(event);
  const sign = event.sign ?? signFromTitle(event.title);
  const at = Date.parse(event.startsAt);
  if (event.type !== "lunation" || !type || !SIGNS.some(name => name === sign) || !Number.isFinite(at)) return null;
  const stamp = new Date(at).toISOString().replace(/[-:]|\.\d{3}/g, "").toLowerCase();
  return `${LUNAR_JOURNAL_PREFIX}${type}/${sign.toLowerCase()}/${stamp}`;
}
