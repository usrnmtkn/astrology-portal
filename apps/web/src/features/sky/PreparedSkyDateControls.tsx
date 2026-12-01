import { useEffect, useRef, useState, type RefObject } from "react";
import { CitySuggestions } from "../../components/CitySearchField";
import { hasMapboxToken, type CitySuggestion } from "../../services/mapbox";
import { requestCurrentSkyLocation, useSkyLocationSearch } from "../../services/skyLocationControls";
import { compactCityLabel } from "../../utils/locationLabels";
import type { LocationInput } from "../../types";
import HeaderSkyControls from "./HeaderSkyControls";

export default function PreparedSkyDateControls({ value, today, tomorrow, location, anchorRef, onDate, onLocation, onClose }: {
  value: string;
  today: string;
  tomorrow: string;
  location: LocationInput;
  anchorRef: RefObject<HTMLButtonElement | null>;
  onDate: (date: string) => void;
  onLocation: (location: LocationInput) => void;
  onClose: () => void;
}) {
  const [editingLocation, setEditingLocation] = useState(false);
  const [query, setQuery] = useState(location.label);
  const locationInputRef = useRef<HTMLInputElement>(null);
  const locationRequest = useRef(0);
  const { citySuggestions, citySearchStatus } = useSkyLocationSearch(query, editingLocation);
  useEffect(() => () => { locationRequest.current += 1; }, []);
  useEffect(() => {
    if (editingLocation) locationInputRef.current?.focus();
  }, [editingLocation]);

  function applySuggestion({ label, latitude, longitude, timeZone }: CitySuggestion) {
    locationRequest.current += 1;
    onLocation({ label, latitude, longitude, timeZone });
  }

  return <HeaderSkyControls value={value} today={today} tomorrow={tomorrow} anchorRef={anchorRef}
    onSelect={onDate} onClose={onClose} locationLabel={compactCityLabel(location.label)}
    editingLocation={editingLocation} onEditLocation={() => setEditingLocation(true)}
    query={query} onQuery={setQuery} locationFormRef={null} locationInputRef={locationInputRef} locationTriggerRef={null}
    onSubmitLocation={() => {
      const suggestion = citySuggestions.find(city => city.label === query.trim());
      if (suggestion) applySuggestion(suggestion);
    }}
    onCurrentLocation={async () => {
      const request = ++locationRequest.current;
      const next = await requestCurrentSkyLocation();
      if (request === locationRequest.current) onLocation(next);
    }}
    results={hasMapboxToken() ? <CitySuggestions suggestions={citySuggestions.slice(0, 3)} status={citySearchStatus}
      mapboxEnabled onSelect={applySuggestion} /> : <p role="status">City search is unavailable right now.</p>} />;
}
