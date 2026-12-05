import { useEffect, useMemo, useState } from "react";
import type { LunarCalendarEvent } from "../../services/ephemeris";

const dayMs = 86_400_000;
const signNames = ["Aries", "Taurus", "Gemini", "Cancer", "Leo", "Virgo", "Libra", "Scorpio", "Sagittarius", "Capricorn", "Aquarius", "Pisces"];

function lunationKind(event: LunarCalendarEvent) {
  if (event.type !== "lunation" || event.primary === false) return null;
  if (event.eclipseType === "solar" || /new moon/i.test(event.title)) return "new";
  if (event.eclipseType === "lunar" || /full moon/i.test(event.title)) return "full";
  return null;
}

function cycleQuery(event: LunarCalendarEvent, link: string) {
  const at = Date.parse(event.startsAt);
  if (!Number.isFinite(at)) return null;
  if (link === "prev" && lunationKind(event) === "full" && event.sign) {
    return { kind: "new", sign: event.sign, previous: true, start: at - 220 * dayMs, end: at - 120 * dayMs };
  }
  if (!/full moon/i.test(link)) return null;
  const sign = signNames.find(name => link.split(/\s+/u).some(word => word.toLowerCase() === name.toLowerCase()));
  return { kind: "full", sign, previous: false, start: at, end: at + 40 * dayMs };
}

export function CalendarCycleLink({ event, link, timeZone, loadEvents, onOpen }: {
  event: LunarCalendarEvent;
  link: string;
  timeZone: string;
  loadEvents: (start: Date, end: Date) => Promise<LunarCalendarEvent[]>;
  onOpen: (event: LunarCalendarEvent) => void;
}) {
  const query = useMemo(() => cycleQuery(event, link), [event, link]);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    query: NonNullable<typeof query>;
    loadEvents: typeof loadEvents;
    retry: number;
    target: LunarCalendarEvent | null;
    failed?: boolean;
  }>();
  useEffect(() => {
    if (!query) return;
    let active = true;
    void loadEvents(new Date(query.start), new Date(query.end)).then(events => {
      if (!active) return;
      const matches = events.filter(candidate => {
        const instant = Date.parse(candidate.startsAt);
        return lunationKind(candidate) === query.kind
          && (!query.sign || candidate.sign?.toLowerCase() === query.sign.toLowerCase())
          && instant > query.start && instant <= query.end;
      }).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
      const target = (query.previous ? matches.at(-1) : matches[0]) ?? null;
      setResult({ query, loadEvents, retry, target });
    }).catch(() => {
      if (active) setResult({ query, loadEvents, retry, target: null, failed: true });
    });
    return () => { active = false; };
  }, [query, loadEvents, retry]);

  if (/^https?:\/\//iu.test(link)) return <a className="calendar-reading__toggle" href={link}>Read related article</a>;
  if (!query) return null;
  if (result?.query !== query || result.loadEvents !== loadEvents || result.retry !== retry) {
    return <p role="status">Loading related Moon…</p>;
  }
  if (result.failed) return <button className="calendar-reading__toggle" type="button" onClick={() => setRetry(value => value + 1)}>Retry related Moon</button>;
  const target = result.target;
  if (!target) return <p>No matching Moon reading is available.</p>;
  const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }).format(new Date(target.startsAt));
  return <button className="calendar-reading__toggle" type="button" onClick={() => onOpen(target)}>
    Read {target.title} · {date}
  </button>;
}
