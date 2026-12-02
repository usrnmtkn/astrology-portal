import type { LocationInput, SkySnapshot } from "../types";
import { withTimeZone, zonedDateTimeToUtc } from "./timezones";
import { liveSkyReference, skyCivilDate } from "./skyClock";

export const defaultLocation: LocationInput = {
  label: "New York City, NY",
  latitude: 40.7128,
  longitude: -74.006,
  timeZone: "America/New_York"
};

export const selectedLocationStorageKey = "tldrastro:selectedLocation";

function hasLegacyGeneratedCoordinates(location: Partial<LocationInput>) {
  if (typeof location.label !== "string") return false;
  const hash = [...location.label.trim()].reduce((total, char) => total + char.charCodeAt(0), 0);
  return location.latitude === ((hash % 1400) / 10) - 70
    && location.longitude === ((hash % 3000) / 10) - 150;
}

export function isLocationInput(value: unknown): value is LocationInput {
  if (!value || typeof value !== "object") {
    return false;
  }

  const location = value as Partial<LocationInput>;

  return (
    typeof location.label === "string" && location.label.trim().length > 0 &&
    typeof location.latitude === "number" && Number.isFinite(location.latitude) && Math.abs(location.latitude) <= 90 &&
    typeof location.longitude === "number" && Number.isFinite(location.longitude) && Math.abs(location.longitude) <= 180 &&
    !hasLegacyGeneratedCoordinates(location)
  );
}

export function profileCurrentLocation(profile: { currentLocation?: string; currentLocationData?: unknown } | null | undefined) {
  const value = profile?.currentLocationData;
  return isLocationInput(value) && (!profile?.currentLocation || typeof profile.currentLocation === "string" && profile.currentLocation.trim() === value.label)
    ? withTimeZone(value) : null;
}

export function skyMatchesSelection(snapshot: Pick<SkySnapshot, "location" | "generatedAt"> | null | undefined, location: LocationInput, date: string): boolean {
  return Boolean(snapshot && snapshot.location.latitude === location.latitude
    && snapshot.location.longitude === location.longitude
    && snapshot.location.timeZone === location.timeZone
    && skySnapshotDate(snapshot) === date);
}

export function skySnapshotDate(snapshot: Pick<SkySnapshot, "location" | "generatedAt">): string {
  return skyCivilDate(snapshot.location?.timeZone ?? "UTC", new Date(snapshot.generatedAt));
}

export function dateInputValue(date: Date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export function dateFromInput(value: string) {
  return new Date(`${value}T12:00:00`);
}

export function isDateInputValue(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    return false;
  }

  const parsed = dateFromInput(value);
  return !Number.isNaN(parsed.getTime()) && dateInputValue(parsed) === value;
}

export function transitDateFromUrl() {
  try {
    const url = new URL(window.location.href);
    // Calendar's visible selection also owns its calculation date on direct
    // legacy links, before navigation has synchronized the shared query.
    const calendarDate = url.hash.startsWith("#calendar?")
      ? new URLSearchParams(url.hash.slice(10)).get("date") : null;
    const value = isDateInputValue(calendarDate) ? calendarDate : url.searchParams.get("date");
    return isDateInputValue(value) ? value : null;
  } catch {
    return null;
  }
}

export function getInitialTransitDate() {
  return transitDateFromUrl() ?? skyCivilDate(getInitialLocation().location.timeZone);
}

export function getInitialSkySelection(now = new Date()) {
  const location = withTimeZone(getInitialLocation().location);
  const today = skyCivilDate(location.timeZone, now);
  const day = transitDateFromUrl() ?? today;
  const live = day === today;
  return { day, location, live, date: live ? now : skyDateTimeFromInput(day, location) };
}

export function skyDateTimeFromInput(value: string, location: LocationInput, live = false, now: Date = new Date()) {
  const resolvedLocation = withTimeZone(location);
  const current = live && liveSkyReference(value, resolvedLocation.timeZone, now);
  if (current) return current;
  // Other dates and editorial calculations retain the local-noon anchor.
  return zonedDateTimeToUtc(value, "12:00 PM", resolvedLocation.timeZone);
}

export function getInitialLocation() {
  try {
    let currentLocation: LocationInput | null = null;
    try {
      currentLocation = profileCurrentLocation(JSON.parse(window.localStorage.getItem("tldrastro:userProfile") ?? "null"));
    } catch { /* A damaged profile must not hide a valid selected city. */ }
    if (currentLocation) {
      return { location: currentLocation, hasSavedLocation: true };
    }
    const savedLocation = window.localStorage.getItem(selectedLocationStorageKey);

    if (!savedLocation) {
      return {
        location: defaultLocation,
        hasSavedLocation: false
      };
    }

    const parsedLocation = JSON.parse(savedLocation) as unknown;

    if (isLocationInput(parsedLocation)) {
      return {
        location: withTimeZone(parsedLocation),
        hasSavedLocation: true
      };
    }

    return {
      location: defaultLocation,
      hasSavedLocation: false
    };
  } catch {
    return {
      location: defaultLocation,
      hasSavedLocation: false
    };
  }
}
