import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { PortalTopbar } from "./components/PortalTopbar";
import { PortalSiteMenu, type PortalMenuAction } from "./components/PortalSiteMenu";
import { PortalAuthDialog } from "./components/PortalAuthDialog";
import { InteractiveWheelLoading } from "./components/charts/LazyInteractiveZodiacWheel";
import { SkyReadingLayout } from "./features/sky/SkyReadingLayout";
import { skyNodeDisplayPositions } from "./features/sky/skyHelpers";
import { SkyCards, SkyChartDownload, SkyChartPanel, TodayView, skyPlacementPlanetOrder, type SkyOpeningArticleInput } from "./SkyOpeningView";
import { subscribeToContentPublications } from "./content/contentPublicationState";
import {
  initialSkyReaderAvailable, initialSkyReaderKey, initialSkyReaderPreview, initialSkyReaderPublications, initialSkyReaderRows
} from "./services/initialSkyReader";
import { dateFromInput, dateInputValue, getInitialSkySelection } from "./services/skySelection";
import { skyCivilDate } from "./services/skyClock";
import { generatedContentMapFromRows } from "./services/generatedContentProjection";
import { compactCityLabel } from "./utils/locationLabels";
import { applyReaderTheme } from "./services/readerThemePreference";
import type { InitialSkyLoad } from "./services/skyApi";
import type { LunarCalendarEvent } from "./services/ephemeris";
import type { LocationInput, SkySnapshot } from "./types";

const PreparedSkyDateControls = lazy(() => import("./features/sky/PreparedSkyDateControls"));

export type OpeningSkyAction =
  | { kind: Exclude<PortalMenuAction, "profile" | "create" | "login"> | "chart" }
  | { kind: "profile" | "create" | "login"; signal?: AbortSignal }
  | { kind: "select-date"; date: string }
  | { kind: "select-location"; location: LocationInput }
  | { kind: "placement"; input: SkyOpeningArticleInput }
  | { kind: "event"; event: LunarCalendarEvent };

function completeOpeningReading(initial: InitialSkyLoad, sky: SkySnapshot) {
  const selected = getInitialSkySelection();
  if (!initial.matches(selected.day, selected.location, "placements")
    || !initialSkyReaderAvailable(initialSkyReaderKey(sky))) return null;
  const context = {displayPositions: skyNodeDisplayPositions(sky.positions), aspects: sky.aspects,
    generatedAt: sky.generatedAt, locationLatitude: sky.location.latitude, moonEvent: sky.moonEvent};
  const previews = new Map<string, string>();
  for (const position of context.displayPositions) {
    const preview = initialSkyReaderPreview(position.planet, context);
    if (!preview) return null;
    previews.set(position.planet, preview);
  }
  if (previews.size !== skyPlacementPlanetOrder.length) return null;
  const keys = initialSkyReaderPublications()?.map(row => row.content_key)
    .filter(key => key.startsWith("cms/sky-debility/")) ?? [];
  const sources = keys.length ? initialSkyReaderRows({keys}) : [];
  if (!sources) return null;
  return {sky, previews, generatedContent: generatedContentMapFromRows(sources)};
}

export function PreparedSkyEntry({ initial, onContinue, preloadFriends }: {
  initial: InitialSkyLoad;
  onContinue: (action?: OpeningSkyAction) => void;
  preloadFriends: () => void;
}) {
  const [reading, setReading] = useState(() => initial.snapshot && completeOpeningReading(initial, initial.snapshot));
  const [theme, setTheme] = useState<"light" | "dark">(() => document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  const [menuOpen, setMenuOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const dateRef = useRef<HTMLButtonElement>(null);
  const [auth, setAuth] = useState<AbortController | null>(null);
  useEffect(() => {
    let mounted = true;
    void initial.result.then(sky => {
      if (!mounted) return;
      const complete = sky && completeOpeningReading(initial, sky);
      if (complete) setReading(complete);
      else onContinue();
    });
    return () => { mounted = false; };
  }, [initial, onContinue]);
  useEffect(() => subscribeToContentPublications(() => {
    if (reading && !initialSkyReaderAvailable(initialSkyReaderKey(reading.sky))) onContinue();
  }), [reading, onContinue]);
  function openAuth(kind: "profile" | "create" | "login") {
    const controller = new AbortController();
    setAuth(controller);
    onContinue({ kind, signal: controller.signal });
  }

  const localDay = skyCivilDate(initial.location.timeZone);
  const tomorrow = dateInputValue(new Date(dateFromInput(localDay).getTime() + 86_400_000));
  const fullDate = dateFromInput(initial.day).toLocaleDateString(undefined, {weekday: "short", month: "short", day: "numeric"});
  const dateLabel = initial.day === localDay ? "Today" : initial.day === tomorrow ? "Tomorrow"
    : dateFromInput(initial.day).toLocaleDateString(undefined,{month:"short",day:"numeric"});
  const locationLabel = compactCityLabel(initial.location.label);
  const openPlacement = (input: SkyOpeningArticleInput) => onContinue({kind:"placement",input});

  return <main className={`app-shell theme-${theme} mode-guest sunrise-orb-enabled dyslexia-font-disabled `}>
    {auth && <PortalAuthDialog onClose={() => {
      auth.abort();
      setAuth(null);
    }} />}
    <PortalTopbar skyActive navigationMode="guest" onHome={() => onContinue({kind:"home"})}
      onCalendar={() => onContinue({kind:"calendar"})} onHoroscopes={() => onContinue({kind:"horoscopes"})}
      onGuide={() => onContinue({kind:"guide"})} onFriends={() => onContinue({kind:"friends"})}
      preloadFriends={preloadFriends}
      pendingFriendRequestCount={0} showDate dateOpen={dateOpen} dateRef={dateRef} dateLabel={dateLabel} dateAriaLabel={`${dateLabel}, ${locationLabel}`}
      onDate={() => { setMenuOpen(false); setDateOpen(open => !open); }}
      dateDialog={dateOpen && <Suspense fallback={<span className="sr-only" role="status">Loading date controls…</span>}>
        <PreparedSkyDateControls value={initial.day} today={localDay} tomorrow={tomorrow} location={initial.location} anchorRef={dateRef}
          onClose={() => setDateOpen(false)}
          onDate={date => { setDateOpen(false); onContinue({kind:"select-date",date}); }}
          onLocation={location => { setDateOpen(false); onContinue({kind:"select-location",location}); }} />
      </Suspense>}
      onProfile={() => openAuth("profile")}
      menuOpen={menuOpen} onMenu={() => { setDateOpen(false); setMenuOpen(open => !open); }}
      menu={menuOpen && <PortalSiteMenu skyActive navigationMode="guest" hasProfile={false} showAuth
        preloadFriends={preloadFriends}
        pendingFriendRequestCount={0} onClose={() => setMenuOpen(false)} theme={theme}
        onThemeChange={next => { setTheme(next); applyReaderTheme(next); }}
        onSelect={kind => {
          if (kind === "profile" || kind === "create" || kind === "login") openAuth(kind);
          else if (kind !== "home") onContinue({kind});
        }} />} />
    <section className="portal-grid page-shell sky-page sky-layout chart-layout">
      <section className="today-hero" aria-label="Today controls"><div className="sky-intro sky-chart-title-row">
        <h1 className="sky-intro__lead">Sky</h1>{reading && <SkyChartDownload sky={reading.sky} />}
      </div></section>
      {reading ? <SkyChartPanel sky={reading.sky} onOpen={() => onContinue({kind:"chart"})} />
        : <section className="sky-panel sky-chart-column chart-layout__visual" aria-label="Loading current sky chart"><InteractiveWheelLoading message="Loading the sky chart…" /></section>}
      <section className="detail-panel sky-content-column chart-layout__content" aria-label="Portal details">
        <SkyReadingLayout pending={!reading} failed={false} placementCount={skyPlacementPlanetOrder.length}
          persistKey={`${initial.day}:${initial.location.latitude}:${initial.location.longitude}:${initial.location.timeZone}`}>
          <section className="today-summary-cards" aria-label="Sky summary">{reading && <SkyCards sky={reading.sky}
            dateLabel={fullDate} locationLabel={locationLabel} generatedContent={reading.generatedContent}
            onOpenPlacement={openPlacement} onOpenEvent={event => onContinue({kind:"event",event})} />}</section>
          {reading && <TodayView sky={reading.sky} positions={reading.sky.positions} aspects={reading.sky.aspects}
            generatedAt={reading.sky.generatedAt} previewPlacement={({position}) => reading.previews.get(position.planet) ?? ""}
            contentStatus="ready" locationLatitude={reading.sky.location.latitude} moonEvent={reading.sky.moonEvent}
            onOpenPlacement={openPlacement} />}
        </SkyReadingLayout>
      </section>
    </section>
  </main>;
}
