import { useEffect, useState } from "react";
import { hasMapboxToken, reverseGeocodeCity, searchCities, type CitySuggestion } from "./mapbox";
import { withTimeZone } from "./timezones";
import type { LocationInput } from "../types";

export function useSkyLocationSearch(value: string, active: boolean) {
  const [citySuggestions, setCitySuggestions] = useState<CitySuggestion[]>([]);
  const [citySearchStatus, setCitySearchStatus] = useState<"idle" | "loading" | "ready" | "empty" | "error">("idle");

  useEffect(() => {
    let cancelled = false;
    const query = value.trim();

    if (!active || !hasMapboxToken() || query.length < 2) {
      setCitySuggestions([]);
      setCitySearchStatus("idle");
      return;
    }

    setCitySearchStatus("loading");
    const searchTimer = window.setTimeout(() => {
      searchCities(query)
        .then((suggestions) => {
          if (cancelled) {
            return;
          }

          setCitySuggestions(suggestions);
          setCitySearchStatus(suggestions.length > 0 ? "ready" : "empty");
        })
        .catch(() => {
          if (cancelled) {
            return;
          }

          setCitySuggestions([]);
          setCitySearchStatus("error");
        });
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(searchTimer);
    };
  }, [active, value]);
  return {citySuggestions, setCitySuggestions, citySearchStatus, setCitySearchStatus};
}

export function requestCurrentSkyLocation(): Promise<LocationInput> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error("Location unavailable")); return; }
    navigator.geolocation.getCurrentPosition(position => {
      const coordinates = { label: "Current location", latitude: position.coords.latitude, longitude: position.coords.longitude };
      void reverseGeocodeCity(coordinates.latitude, coordinates.longitude).catch(() => null)
        .then(mapped => resolve(withTimeZone(mapped ?? coordinates)));
    }, reject, { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
  });
}
