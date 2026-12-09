import { calendarLocationParams, type CalendarLocation } from "./calendarSubscription.js";

export function calendarReadingUrl(origin: string, date: string, eventId: string, timeZone: string, location?: CalendarLocation) {
  const url = new URL("/", origin);
  url.searchParams.set("date", date);
  const planningLocation = eventId.startsWith("daily-") ? location : undefined;
  url.hash = `calendar?${new URLSearchParams({ view: eventId.startsWith("week-") ? "weekly" : "day", date, event: eventId, timeZone, ...calendarLocationParams(planningLocation) })}`;
  return url.href;
}

export function calendarFeedDescription(body: string, url: string) {
  return [body, url && `Read more: ${url}`].filter(Boolean).join("\n\n");
}

export type CalendarSubscriptionReading = {
  id: string; title: string; body: string; start: string; end: string; allDay: boolean;
  url: string; sourceUrl?: string; cancelled?: boolean;
};
