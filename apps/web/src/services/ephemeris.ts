import type { LocationInput, PlanetPosition, SkySnapshot, SolarDaylight, SkyPlacementAspectEvent } from "../types.js";
import { skyLunationAspectKey } from '../../../../src/shared/skyLunationAspectIdentity.js';
import { remainingSkyMinutes } from "./skyClock.js";
import { SOLAR_HORIZON_VERSION } from "../../../../src/shared/solarHorizon.js";
import {
  calculateSkyAspects,
  canonicalizeNodeAxisAspects,
  SKY_ASPECT_DEFINITIONS,
  SKY_ASPECT_POINT_ORDER
} from "@tldr/astro-knowledge/sky-aspect-engine";
import {
  ASTROLOGY_CALCULATION_CONTRACT,
  astrologyCalculationProvenance,
  factsFromSkySnapshot
} from "./astrologyFacts.js";
import { debugInfoForZonedDateTime } from "./timezones.js";
import { assertCanonicalSkyPoints } from "./canonicalSkyAspectProfile.js";
import { memoizeSwissCalculation } from "./swissCalculationCache.js";
import { calendarRouteWindow, calendarSkyEventMatches, parseCalendarSkyEventRoute } from "./calendarSkyEventIdentity.js";
import { traditionalSignRulers } from "../content/skySunSeason.js";
import { SKY_PLACEMENT_ASPECT_TARGETS, transitAspectDefinitions } from "../astrologyConfig.js";
import { PERSONAL_DAILY_ORB, personalDayBounds, personalTransitId, type PersonalDailyPeak } from "./personalDailyTransits.js";
import { calculateRelationshipForecastDay, type NatalForecastInput } from "./relationshipForecast.js";
import { calculateRetrogradeHistory, retrogradeHistoryPlanets, type RetrogradeHistory } from "./retrogradeHistory.js";

const retrogradeHistoryCache: RetrogradeHistory[] = [];

/** One history receipt for Studio, Sky and Calendar. Dates remain UTC instants;
 * consumers format them in their chosen time zone. Cache only successful,
 * complete calculations and bound retained cycles. */
export async function getRetrogradeHistory(input: { planet: string; referenceDate: Date; sign?: string }): Promise<RetrogradeHistory> {
  const planet = input.planet.trim().toLowerCase();
  if (!(retrogradeHistoryPlanets as readonly string[]).includes(planet)) {
    return calculateRetrogradeHistory(input, () => { throw new Error("Unsupported retrograde planet."); });
  }
  const swe = await getSwissEph(input.referenceDate);
  const { planetId } = placementPlanet(swe, planet);
  const returnedFlags = new Set<number>();
  const sample = (time: number) => {
    const date = new Date(time);
    const jd = swe.julday(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), utcHour(date));
    const result = calculateSwissUt(swe, jd, planetId, swe.SEFLG_SWIEPH | swe.SEFLG_SPEED);
    returnedFlags.add(result.returnedFlags);
    return { longitude: result.values[0], speed: result.values[3] };
  };
  const sign = input.sign?.trim().toLowerCase();
  const time = input.referenceDate.getTime();
  // With no explicit sign, let the calculation select the reference-day sign;
  // never reuse Scorpio's answer merely because the same cycle is now in Libra.
  const cached = sign && retrogradeHistoryCache.find(receipt => receipt.planet === planet && receipt.sign === sign
    && receipt.current && time >= Date.parse(receipt.current.retrograde.instant) && time < Date.parse(receipt.current.direct.instant));
  if (cached) return structuredClone(cached);
  const history = calculateRetrogradeHistory(input, sample);
  if (returnedFlags.size) history.calculationProvenance = astrologyCalculationProvenance(returnedFlags);
  if (history.status === "ready") {
    retrogradeHistoryCache.push(structuredClone(history));
    if (retrogradeHistoryCache.length > 48) retrogradeHistoryCache.shift();
  }
  return history;
}

const signs = [
  ["Aries", "♈"],
  ["Taurus", "♉"],
  ["Gemini", "♊"],
  ["Cancer", "♋"],
  ["Leo", "♌"],
  ["Virgo", "♍"],
  ["Libra", "♎"],
  ["Scorpio", "♏"],
  ["Sagittarius", "♐"],
  ["Capricorn", "♑"],
  ["Aquarius", "♒"],
  ["Pisces", "♓"]
] as const;

const planets = [
  ["Sun", "☉"],
  ["Moon", "☽"],
  ["Mercury", "☿"],
  ["Venus", "♀"],
  ["Mars", "♂"],
  ["Jupiter", "♃"],
  ["Saturn", "♄"],
  ["Uranus", "♅"],
  ["Neptune", "♆"],
  ["Pluto", "♇"],
  ["Chiron", "⚷"],
  ["Lilith", "⚸"],
  ["North Node", "☊"]
] as const;

assertCanonicalSkyPoints([...planets.map(([planet]) => planet), "South Node"]);
assertCanonicalSkyPoints([...SKY_ASPECT_POINT_ORDER]);

const SE_CHIRON = 15;
// True (osculating) lunar apogee, Swiss Ephemeris SE_OSCU_APOG.
// Owner decision 2026-08-09 (tldr-astro-lilith-fact-boundary.md): the app uses
// TRUE Black Moon Lilith. Mean apogee (SE_MEAN_APOG, id 12) is intentionally no
// longer used; see calculationVersion v3 in astrologyFacts.ts.
const SE_TRUE_BLACK_MOON_LILITH = 13;

type SwissEphConstructor = typeof import("swisseph-wasm").default;
type SwissEphInstance = InstanceType<SwissEphConstructor>;

type SwissCalculation = {
  values: Float64Array;
  returnedFlags: number;
};

type CalculatedPlanet = PlanetPosition & {
  longitude: number;
  speed: number;
};

type MoonEvent = NonNullable<SkySnapshot["moonEvent"]>;
export type SkyCalculationOptions = {
  /** Natal charts need positions and aspects, not searches for daily events. */
  includeDailyEvents?: boolean;
  includeTransitWindows?: boolean;
  /** The collective placement list does not display the expensive aspect timelines. */
  includeAspectTiming?: boolean;
  /** Opening lists do not use the prior-sign/prior-residency article history.
   * Keep every current window, residency station and retrograde fact intact. */
  deferPlacementHistory?: boolean;
  /** Placement articles need expensive windows only for their selected point. */
  transitWindowPlanets?: readonly string[];
};

export type LunarCalendarEventType = "lunation" | "ingress" | "aspect" | "station" | "void";
export type LunarCalendarEclipseType = "solar" | "lunar";
export type RetrogradePhase = "pre-shadow" | "station-retrograde" | "retrograde-passage" | "cazimi" | "station-direct" | "post-shadow";
export type PlanetDirection = "direct" | "retrograde";

export type LunarCalendarEvent = {
  id: string;
  type: LunarCalendarEventType;
  title: string;
  startsAt: string;
  endsAt?: string;
  dateKey: string;
  glyph: string;
  primary: boolean;
  planet?: string;
  planets?: [string, string];
  aspect?: string;
  sign?: string;
  sunSign?: string;
  fromSign?: string;
  toSign?: string;
  /** Endpoint motion calculated at startsAt, independent of the selected Sky date. */
  fromMotion?: PlanetDirection;
  toMotion?: PlanetDirection;
  direction?: PlanetDirection;
  phase?: RetrogradePhase;
  longitude?: number;
  retrogradeStart?: string;
  retrogradeEnd?: string;
  shadowStart?: string;
  shadowEnd?: string;
  cazimi?: boolean;
  cazimiOrb?: number;
  eclipseType?: LunarCalendarEclipseType;
  /** Source identity for a Moon contact active at the calculated lunation. */
  lunationAspectKey?: string;
};

export type MatchingNewMoonFact = {
  exactAt: string;
  sign: string;
};

export type LunarCalendarActiveAspect = {
  planetA: string;
  aspectType: string;
  planetB: string;
  orb: number;
  applying: boolean;
};

export type LunarCalendarDay = {
  date: string;
  dateKey: string;
  inMonth: boolean;
  moonSign: string;
  moonSignGlyph: string;
  moonPhase: string;
  illumination: number;
  solarDaylight?: SolarDaylight;
  voidOfCourse?: {
    eventId?: string;
    remainingLabel: string;
    durationLabel?: string;
    startsAt?: string;
    until?: string;
    nextSign?: string;
    sign?: string;
  } | null;
  voidOfCoursePeriods?: NonNullable<LunarCalendarDay["voidOfCourse"]>[];
  activeAspects: LunarCalendarActiveAspect[];
  events: LunarCalendarEvent[];
};

export type LunarCalendarMonth = {
  month: string;
  timeZone: string;
  location: LocationInput;
  days: LunarCalendarDay[];
  events: LunarCalendarEvent[];
  cycleEvents?: LunarCalendarEvent[];
};

export type LunarCalendarDetailLevel = "basic" | "full";

type LunarCalendarMonthOptions = {
  detail?: LunarCalendarDetailLevel;
};

const calendarAspectDefinitions = SKY_ASPECT_DEFINITIONS
  .filter(({ type }) => type !== "quincunx")
  .map(({ type, exactAngle }) => [type, exactAngle] as const);
const cazimiOrbDegrees = 1;

let swissEphPromise: Promise<SwissEphInstance> | null = null;

function signIndexFor(sign: string) {
  return signs.findIndex(([name]) => name === sign);
}

function wholeSignHouse(sign: string, ascendant: string) {
  const signIndex = signIndexFor(sign);
  const ascendantIndex = signIndexFor(ascendant);

  if (signIndex < 0 || ascendantIndex < 0) {
    return 1;
  }

  return ((signIndex - ascendantIndex + 12) % 12) + 1;
}

function wholeSignHouseCusps(ascendant: string): NonNullable<SkySnapshot["houseCusps"]> {
  const ascendantIndex = signIndexFor(ascendant);
  const startIndex = ascendantIndex >= 0 ? ascendantIndex : 0;

  return Array.from({ length: 12 }, (_, index) => {
    const signIndex = (startIndex + index) % 12;
    const [sign] = signs[signIndex];

    return {
      house: index + 1,
      longitude: signIndex * 30,
      sign,
      degree: 0,
      houseSystem: "whole_sign"
    };
  });
}

function normalizeDegrees(degrees: number) {
  return ((degrees % 360) + 360) % 360;
}

function signNameForLongitude(longitude: number) {
  // Astronomical scans need only the sign, not a display degree rounded into
  // a temporary string/object at each sample. Keep the identical normalization.
  return signs[Math.floor(normalizeDegrees(longitude) / 30)][0];
}

function signForLongitude(longitude: number) {
  const normalized = normalizeDegrees(longitude);
  const signIndex = Math.floor(normalized / 30);
  const [sign, signGlyph] = signs[signIndex];

  return {
    sign,
    signGlyph,
    degree: Number((normalized % 30).toFixed(2))
  };
}

function southNodePositionFromNorthNode(northNode: CalculatedPlanet, ascendant: string): CalculatedPlanet {
  const longitude = normalizeDegrees((northNode.longitude ?? 0) + 180);
  const { sign, signGlyph, degree } = signForLongitude(longitude);

  return {
    ...northNode,
    planet: "South Node",
    glyph: "☋",
    longitude: Number(longitude.toFixed(4)),
    sign,
    signGlyph,
    degree,
    house: wholeSignHouse(sign, ascendant),
    theme: themeForPoint("South Node")
  };
}

function elementForSign(sign: string): SkySnapshot["dominantElement"] {
  if (["Aries", "Leo", "Sagittarius"].includes(sign)) return "Fire";
  if (["Taurus", "Virgo", "Capricorn"].includes(sign)) return "Earth";
  if (["Gemini", "Libra", "Aquarius"].includes(sign)) return "Air";
  return "Water";
}

function themeForPoint(point: string) {
  const themes: Record<string, string> = {
    Sun: "identity and vitality",
    Moon: "emotional needs and instinct",
    Mercury: "thinking and communication",
    Venus: "love, taste, and connection",
    Mars: "drive, anger, and desire",
    Jupiter: "growth, faith, and opportunity",
    Saturn: "limits, discipline, and responsibility",
    Uranus: "freedom, disruption, and change",
    Neptune: "dreams, sensitivity, and imagination",
    Pluto: "power, depth, and transformation",
    Chiron: "tenderness, repair, and old wounds",
    Lilith: "instinct and refusal",
    "North Node": "growth edge and future direction",
    "South Node": "familiar patterns and release"
  };

  return themes[point] ?? point.toLowerCase();
}

async function getSwissEph(...dates: Date[]) {
  if (!swissEphPromise) {
    swissEphPromise = (async () => {
      const { default: SwissEph } = await import("swisseph-wasm");
      const swe = new SwissEph();
      await swe.initSwissEph();
      return swe;
    })();
    const pending = swissEphPromise;
    void pending.catch(() => {
      if (swissEphPromise === pending) swissEphPromise = null;
    });
  }

  const engine = await swissEphPromise;
  if (dates.some(date => date.getUTCFullYear() <= 1801 || date.getUTCFullYear() >= 2398)) {
    await engine.ensureCoverage(...dates);
  }
  return engine;
}

export async function preloadSwissEphemeris() {
  await getSwissEph();
}

export async function relationshipForecastDayFor(pairs: NatalForecastInput[], date: string, timeZone: string) {
  const swe = await getSwissEph(new Date(date));
  return calculateRelationshipForecastDay(pairs,date,timeZone,(planet,time) => {
    const id = skyPointPlanetId(swe,planet);
    if (id === null) throw new Error("Unsupported relationship forecast planet.");
    return exactPlanetLongitude(swe,id,new Date(time));
  });
}

function utcHour(date: Date) {
  return date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
}

export function validateSwissEphemerisReturnFlag(
  returnedFlags: number,
  swissFlag: number,
  moshierFlag: number,
  errorMessage = ""
) {
  if (returnedFlags < 0) {
    throw new Error(`Swiss Ephemeris calculation failed${errorMessage ? `: ${errorMessage}` : "."}`);
  }

  const usedSwissEphemeris = (returnedFlags & swissFlag) === swissFlag;
  const usedMoshierEphemeris = (returnedFlags & moshierFlag) === moshierFlag;

  if (!usedSwissEphemeris || usedMoshierEphemeris) {
    const detail = errorMessage ? ` ${errorMessage}` : "";
    throw new Error(
      `Swiss Ephemeris provenance mismatch: expected Swiss flags, received ${returnedFlags}.${detail}`
    );
  }
}

// The shipped Swiss Ephemeris 3 files and calculation API cover 1800 through 2399.
// Optional history can exhaust that coverage without invalidating current facts.
const swissEphemerisStartJd = Date.UTC(1800, 0, 1) / 86_400_000 + 2_440_587.5;
const swissEphemerisEndJd = Date.UTC(2400, 0, 1) / 86_400_000 + 2_440_587.5;
export class SwissEphemerisCoverageError extends Error {}

// A complete window may require an instant beyond the public date range.
// Only omit that optional result. Current positions and engine faults must fail closed.
function withinCoverage<T>(calculate: () => T): T | undefined {
  try { return calculate(); }
  catch (error) {
    if (error instanceof SwissEphemerisCoverageError) return undefined;
    throw error;
  }
}

const calculateSwissUt = memoizeSwissCalculation(function calculateSwissUt(
  swe: SwissEphInstance,
  julianDay: number,
  body: number,
  flags: number
): SwissCalculation {
  if (julianDay < swissEphemerisStartJd || julianDay >= swissEphemerisEndJd) {
    throw new SwissEphemerisCoverageError("Calculation exceeds the packaged Swiss Ephemeris date range.");
  }
  const resultPointer = swe.SweModule._malloc(6 * Float64Array.BYTES_PER_ELEMENT);
  const errorPointer = swe.SweModule._malloc(256);

  try {
    const returnedFlags = swe.SweModule.ccall(
      "swe_calc_ut",
      "number",
      ["number", "number", "number", "pointer", "pointer"],
      [julianDay, body, flags, resultPointer, errorPointer]
    );
    const errorMessage = swe.SweModule.UTF8ToString(errorPointer).trim();
    validateSwissEphemerisReturnFlag(
      returnedFlags,
      swe.SEFLG_SWIEPH,
      swe.SEFLG_MOSEPH,
      errorMessage
    );

    const resultStart = resultPointer / Float64Array.BYTES_PER_ELEMENT;
    return {
      values: swe.SweModule.HEAPF64.slice(resultStart, resultStart + 6),
      returnedFlags
    };
  } finally {
    swe.SweModule._free(resultPointer);
    swe.SweModule._free(errorPointer);
  }
});

function moonPhaseName(sunLongitude: number, moonLongitude: number) {
  const phase = normalizeDegrees(moonLongitude - sunLongitude);

  if (phase < 8) return "New Moon";
  if (phase < 67.5) return "Waxing Crescent";
  if (phase < 112.5) return "First Quarter";
  if (phase < 157.5) return "Waxing Gibbous";
  if (phase < 202.5) return "Full Moon";
  if (phase < 247.5) return "Waning Gibbous";
  if (phase < 292.5) return "Last Quarter";

  return "Waning Crescent";
}

function exactPlanetLongitude(swe: SwissEphInstance, planetId: number, date: Date) {
  const jd = swe.julday(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    utcHour(date)
  );
  const flags = swe.SEFLG_SWIEPH;

  return normalizeDegrees(calculateSwissUt(swe, jd, planetId, flags).values[0]);
}

function exactPlanetSpeed(swe: SwissEphInstance, planetId: number, date: Date) {
  const jd = swe.julday(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    utcHour(date)
  );
  const flags = swe.SEFLG_SWIEPH | swe.SEFLG_SPEED;

  return calculateSwissUt(swe, jd, planetId, flags).values[3];
}

function exactPlanetSign(swe: SwissEphInstance, planetId: number, date: Date, longitudeOffset = 0) {
  return signNameForLongitude(exactPlanetLongitude(swe, planetId, date) + longitudeOffset);
}

function planetSunOrb(swe: SwissEphInstance, planetId: number, date: Date) {
  return angularSeparation(exactPlanetLongitude(swe, planetId, date), exactPlanetLongitude(swe, swe.SE_SUN, date));
}

function isPlanetCazimi(swe: SwissEphInstance, planetId: number, date: Date) {
  return planetSunOrb(swe, planetId, date) <= cazimiOrbDegrees;
}

function transitSearchStepDays(planet: string) {
  if (planet === "Moon") return 0.25;
  if (planet === "Lilith") return 0.25;
  if (["Sun", "Mercury", "Venus", "Mars"].includes(planet)) return 1;
  if (planet === "Jupiter") return 4;
  if (planet === "Saturn") return 8;
  if (planet === "Uranus") return 16;
  return 24;
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 86_400_000);
}

function compactDurationLabelFromDays(days: number) {
  const roundedDays = Math.ceil(days);

  if (roundedDays < 1) {
    return "TODAY";
  }

  if (roundedDays < 30) {
    return `${roundedDays}D left`;
  }

  const months = roundedDays >= 365
    ? Math.max(12, Math.round(roundedDays / 30.44))
    : Math.max(1, Math.round(roundedDays / 30.44));

  if (months < 12) {
    return `${months}M left`;
  }

  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;

  const duration = remainingMonths > 0 ? `${years}Y ${remainingMonths}M` : `${years}Y`;

  return `${duration} left`;
}

function refineSignBoundary(
  swe: SwissEphInstance,
  planetId: number,
  currentSign: string,
  sameSignDate: Date,
  differentSignDate: Date,
  longitudeOffset = 0
) {
  let same = sameSignDate;
  let different = differentSignDate;

  for (let index = 0; index < 50; index += 1) {
    const midpoint = new Date((same.getTime() + different.getTime()) / 2);

    if (exactPlanetSign(swe, planetId, midpoint, longitudeOffset) === currentSign) {
      same = midpoint;
    } else {
      different = midpoint;
    }
  }

  return new Date((same.getTime() + different.getTime()) / 2);
}

function signTransitWindowFor(
  swe: SwissEphInstance,
  planet: string,
  planetId: number,
  date: Date,
  currentSign: string,
  longitudeOffset = 0
) {
  const stepDays = transitSearchStepDays(planet);
  const maxIterations = Math.ceil((365.25 * 32) / stepDays);
  let previousDifferent = addDays(date, -stepDays);
  let nextDifferent = addDays(date, stepDays);

  for (let index = 0; index < maxIterations && exactPlanetSign(swe, planetId, previousDifferent, longitudeOffset) === currentSign; index += 1) {
    previousDifferent = addDays(previousDifferent, -stepDays);
  }

  for (let index = 0; index < maxIterations && exactPlanetSign(swe, planetId, nextDifferent, longitudeOffset) === currentSign; index += 1) {
    nextDifferent = addDays(nextDifferent, stepDays);
  }

  if (exactPlanetSign(swe, planetId, previousDifferent, longitudeOffset) === currentSign || exactPlanetSign(swe, planetId, nextDifferent, longitudeOffset) === currentSign) {
    return {};
  }

  const transitStart = refineSignBoundary(swe, planetId, currentSign, date, previousDifferent, longitudeOffset);
  const transitEnd = refineSignBoundary(swe, planetId, currentSign, date, nextDifferent, longitudeOffset);
  const remainingDays = (transitEnd.getTime() - date.getTime()) / 86_400_000;

  return {
    transitStart: transitStart.toISOString(),
    transitEnd: transitEnd.toISOString(),
    transitRemainingLabel: compactDurationLabelFromDays(remainingDays)
  };
}

type SignResidencyPass = {
  entryDate: string;
  exitDate: string;
  entryMotion?: "direct" | "retrograde";
  previousSign?: string;
};

type SignResidencyStation = {
  occursAt: string;
  direction: "retrograde" | "direct";
};

type SignTransitWindow = {
  transitStart?: string;
  transitEnd?: string;
  transitRemainingLabel?: string;
  residencyPasses?: SignResidencyPass[];
  residencyStations?: SignResidencyStation[];
};

// A retrograde body can cross one sign boundary repeatedly during one overall
// residency. The placement header uses the pass containing `date`; article
// exitDate and Key dates use this complete, verified pass structure.
function multiPassSignResidencyFor(
  swe: SwissEphInstance,
  planet: string,
  planetId: number,
  date: Date,
  currentSign: string,
  longitudeOffset = 0
): SignTransitWindow {
  const initial = signTransitWindowFor(swe, planet, planetId, date, currentSign, longitudeOffset);
  if (!initial.transitStart || !initial.transitEnd) return {};

  const passes: SignResidencyPass[] = [{
    entryDate: initial.transitStart,
    exitDate: initial.transitEnd
  }];
  const maximumGapDays = planet === "Lilith" || ["North Node", "South Node"].includes(planet)
    ? 45
    : planet === "Mercury"
      ? 60
      : planet === "Venus"
        ? 150
        : 270;
  const scanStepDays = transitSearchStepDays(planet);

  function adjacentPass(direction: -1 | 1, boundary: Date) {
    for (let elapsed = scanStepDays; elapsed <= maximumGapDays; elapsed += scanStepDays) {
      const sample = addDays(boundary, direction * elapsed);
      if (exactPlanetSign(swe, planetId, sample, longitudeOffset) !== currentSign) continue;
      const pass = signTransitWindowFor(swe, planet, planetId, sample, currentSign, longitudeOffset);
      if (pass.transitStart && pass.transitEnd) {
        return { entryDate: pass.transitStart, exitDate: pass.transitEnd };
      }
    }
    return null;
  }

  for (let count = 0; count < 48; count += 1) {
    const first = passes[0];
    const previous = adjacentPass(-1, new Date(first.entryDate));
    if (!previous || previous.exitDate >= first.entryDate) break;
    passes.unshift(previous);
  }

  for (let count = 0; count < 48; count += 1) {
    const last = passes[passes.length - 1];
    const next = adjacentPass(1, new Date(last.exitDate));
    if (!next || next.entryDate <= last.exitDate) break;
    passes.push(next);
  }

  const transitStart = passes[0].entryDate;
  const transitEnd = passes[passes.length - 1].exitDate;
  return {
    transitStart,
    transitEnd,
    transitRemainingLabel: compactDurationLabelFromDays(
      (new Date(transitEnd).getTime() - date.getTime()) / 86_400_000
    ),
    residencyPasses: passes.map(pass => ({ ...pass,
      entryMotion: exactPlanetSpeed(swe, planetId, new Date(pass.entryDate)) < 0 ? "retrograde" : "direct",
      previousSign: exactPlanetSign(swe, planetId, new Date(Date.parse(pass.entryDate) - 300000), longitudeOffset)
    }))
  };
}

function signResidencyWindowFor(
  swe: SwissEphInstance,
  planet: string,
  planetId: number,
  date: Date,
  currentSign: string,
  longitudeOffset = 0
): SignTransitWindow {
  try {
    if (["Sun", "Moon"].includes(planet)) {
      const pass = signTransitWindowFor(swe, planet, planetId, date, currentSign, longitudeOffset);
      return pass.transitStart && pass.transitEnd
        ? { ...pass, residencyPasses: [{ entryDate: pass.transitStart, exitDate: pass.transitEnd,
          entryMotion: exactPlanetSpeed(swe, planetId, new Date(pass.transitStart)) < 0 ? "retrograde" : "direct",
          previousSign: exactPlanetSign(swe, planetId, new Date(Date.parse(pass.transitStart) - 300000), longitudeOffset)
        }] }
        : pass;
    }
    return multiPassSignResidencyFor(swe, planet, planetId, date, currentSign, longitudeOffset);
  } catch (error) {
    // A valid instant can belong to a residency extending beyond the shipped
    // ephemeris. Keep its calculated positions/aspects; never clip the residency.
    if (error instanceof SwissEphemerisCoverageError) return {};
    throw error;
  }
}

function previousSameSignResidencyFor(
  swe: SwissEphInstance,
  planet: string,
  planetId: number,
  sign: string,
  currentStart: Date,
  longitudeOffset = 0
) {
  const searchYears = placementSearchYears(planet);
  const minimumGapYears = planet === "Jupiter" ? 6 : planet === "Lilith" ? 4 : 1;
  const stepDays = transitSearchStepDays(planet);
  const maxIterations = Math.ceil((searchYears * 365.25) / stepDays);
  let sample = addDays(currentStart, -minimumGapYears * 365.25);

  for (let index = 0; index < maxIterations; index += 1) {
    // The shipped Swiss planetary file begins at 1800. A prior residency
    // outside that verified range is unavailable evidence, not permission to
    // fall back to Moshier or to guess a historical window.
    if (sample.getUTCFullYear() < 1800) return null;
    if (exactPlanetSign(swe, planetId, sample, longitudeOffset) === sign) {
      let previousWindow: SignTransitWindow;
      try {
        previousWindow = signResidencyWindowFor(swe, planet, planetId, sample, sign, longitudeOffset);
      } catch (error) {
        // A sample inside coverage can belong to a residency whose earlier
        // passes cross its boundary. That complete history is unverified.
        if (error instanceof SwissEphemerisCoverageError) return null;
        throw error;
      }
      if (
        previousWindow.transitStart
        && previousWindow.transitEnd
        && new Date(previousWindow.transitEnd) < currentStart
      ) {
        return previousWindow;
      }
    }
    sample = addDays(sample, -stepDays);
  }

  return null;
}

const SKY_PLACEMENT_STRUCTURAL_FACT_PLANETS = new Set([
  "Sun",
  "Mercury",
  "Venus",
  "Mars",
  "Jupiter",
  "Saturn",
  "Uranus",
  "Neptune",
  "Pluto",
  "Chiron",
  "Lilith",
  "North Node"
]);

function skyPlacementStructuralTransitFacts(
  swe: SwissEphInstance,
  planet: string,
  planetId: number,
  sign: string,
  transitWindow: SignTransitWindow,
  referenceDate?: Date
) {
  if (!SKY_PLACEMENT_STRUCTURAL_FACT_PLANETS.has(planet) || !transitWindow.transitStart || !transitWindow.transitEnd) {
    return {};
  }

  const currentPass = referenceDate
    ? transitWindow.residencyPasses?.find((pass) => (
      referenceDate >= new Date(pass.entryDate)
      && referenceDate <= new Date(pass.exitDate)
    ))
    : null;
  const currentStart = new Date(currentPass?.entryDate ?? transitWindow.transitStart);
  const priorReference = new Date(currentStart.getTime() - 5 * 60_000);
  const priorTransitSign = exactPlanetSign(swe, planetId, priorReference);
  const priorWindow = signTransitWindowFor(swe, planet, planetId, priorReference, priorTransitSign);
  const previousResidency = previousSameSignResidencyFor(swe, planet, planetId, sign, currentStart);

  return {
    priorTransitSign,
    priorTransitStart: priorWindow.transitStart ?? null,
    priorTransitEnd: priorWindow.transitEnd ?? null,
    previousSignResidencyStart: previousResidency?.transitStart ?? null,
    previousSignResidencyEnd: previousResidency?.transitEnd ?? null
  };
}

function moonSunPhaseAngle(swe: SwissEphInstance, date: Date) {
  return normalizeDegrees(
    exactPlanetLongitude(swe, swe.SE_MOON, date) - exactPlanetLongitude(swe, swe.SE_SUN, date)
  );
}

// Week and month calculations format many instants in the same time zone.
let calendarPartsFormatter: { zone: string; formatter: Intl.DateTimeFormat } | undefined;

function zonedDateTimeParts(date: Date, timeZone: string) {
  if (calendarPartsFormatter?.zone !== timeZone) {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit"
    });
    calendarPartsFormatter = { zone: timeZone, formatter };
  }
  return Object.fromEntries(calendarPartsFormatter.formatter.formatToParts(date).map(part => [part.type, part.value]));
}

function timeZoneOffsetMs(date: Date, timeZone: string) {
  const values = zonedDateTimeParts(date, timeZone);
  const asUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    Number(values.hour),
    Number(values.minute),
    Number(values.second)
  );

  return asUtc - date.getTime();
}

function zonedDateTimeToUtc(timeZone: string, year: number, month: number, day: number, hour = 0, minute = 0, second = 0) {
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let utcDate = new Date(targetUtc);

  for (let index = 0; index < 2; index += 1) {
    utcDate = new Date(targetUtc - timeZoneOffsetMs(utcDate, timeZone));
  }

  return utcDate;
}

function localDayRange(date: Date, timeZone?: string) {
  const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const { year, month, day } = localDateParts(date, zone);
  const start = zonedDateTimeToUtc(zone, year, month, day);
  const end = zonedDateTimeToUtc(zone, year, month, day + 1);

  return { start, end };
}

function localNoon(date: Date, timeZone?: string) {
  const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const { year, month, day } = localDateParts(date, zone);

  return zonedDateTimeToUtc(zone, year, month, day, 12);
}

function shiftLocalCalendarDay(date: Date, days: number, timeZone: string) {
  const { year, month, day } = localDateParts(date, timeZone);

  // Civil days can last 23 or 25 hours. Preserve local midnight when stepping
  // through a calendar instead of adding a fixed duration to the instant.
  return zonedDateTimeToUtc(timeZone, year, month, day + days);
}

function degreesToRadians(degrees: number) {
  return degrees * Math.PI / 180;
}

function radiansToDegrees(radians: number) {
  return radians * 180 / Math.PI;
}

function normalizeRadians(radians: number) {
  const circle = Math.PI * 2;
  return ((radians % circle) + circle) % circle;
}

function julianDayForDate(swe: SwissEphInstance, date: Date) {
  return swe.julday(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    utcHour(date)
  );
}

function greenwichMeanSiderealTimeDegrees(julianDay: number) {
  const centuries = (julianDay - 2451545.0) / 36525;

  return normalizeDegrees(
    280.46061837
    + 360.98564736629 * (julianDay - 2451545.0)
    + 0.000387933 * centuries * centuries
    - (centuries * centuries * centuries) / 38710000
  );
}

function sunAltitudeDegrees(swe: SwissEphInstance, location: LocationInput, date: Date) {
  const jd = julianDayForDate(swe, date);
  const flags = swe.SEFLG_SWIEPH | swe.SEFLG_SPEED;
  const [longitude, latitude] = calculateSwissUt(swe, jd, swe.SE_SUN, flags).values;
  const eclipticLongitude = degreesToRadians(normalizeDegrees(longitude));
  const eclipticLatitude = degreesToRadians(latitude);
  const meanObliquity = degreesToRadians(23.439291111);
  const rightAscension = normalizeRadians(Math.atan2(
    Math.sin(eclipticLongitude) * Math.cos(meanObliquity) - Math.tan(eclipticLatitude) * Math.sin(meanObliquity),
    Math.cos(eclipticLongitude)
  ));
  const declination = Math.asin(
    Math.sin(eclipticLatitude) * Math.cos(meanObliquity)
    + Math.cos(eclipticLatitude) * Math.sin(meanObliquity) * Math.sin(eclipticLongitude)
  );
  const localSiderealTime = degreesToRadians(normalizeDegrees(greenwichMeanSiderealTimeDegrees(jd) + location.longitude));
  let hourAngle = normalizeRadians(localSiderealTime - rightAscension);

  if (hourAngle > Math.PI) {
    hourAngle -= Math.PI * 2;
  }

  const latitudeRadians = degreesToRadians(location.latitude);
  const altitude = Math.asin(
    Math.sin(latitudeRadians) * Math.sin(declination)
    + Math.cos(latitudeRadians) * Math.cos(declination) * Math.cos(hourAngle)
  );

  return radiansToDegrees(altitude);
}

function refineSolarAltitudeCrossing(
  swe: SwissEphInstance,
  location: LocationInput,
  lowerDate: Date,
  upperDate: Date,
  targetAltitude: number
) {
  let lower = lowerDate;
  let upper = upperDate;

  for (let index = 0; index < 42; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);
    const lowerAltitude = sunAltitudeDegrees(swe, location, lower) - targetAltitude;
    const midpointAltitude = sunAltitudeDegrees(swe, location, midpoint) - targetAltitude;

    if (lowerAltitude === 0 || lowerAltitude * midpointAltitude <= 0) {
      upper = midpoint;
    } else {
      lower = midpoint;
    }
  }

  return new Date((lower.getTime() + upper.getTime()) / 2);
}

function solarAltitudeCrossingForDay(
  swe: SwissEphInstance,
  location: LocationInput,
  start: Date,
  end: Date,
  targetAltitude: number,
  mode: "rise" | "set"
) {
  const stepMs = 5 * 60_000;
  let previousDate = start;
  let previousAltitude = sunAltitudeDegrees(swe, location, previousDate) - targetAltitude;

  for (let time = start.getTime() + stepMs; time <= end.getTime(); time += stepMs) {
    const currentDate = new Date(Math.min(time, end.getTime()));
    const currentAltitude = sunAltitudeDegrees(swe, location, currentDate) - targetAltitude;
    const crossed = mode === "rise"
      ? previousAltitude < 0 && currentAltitude >= 0
      : previousAltitude >= 0 && currentAltitude < 0;

    if (crossed) {
      return refineSolarAltitudeCrossing(swe, location, previousDate, currentDate, targetAltitude);
    }

    previousDate = currentDate;
    previousAltitude = currentAltitude;
  }

  return null;
}

function horizonSignFor(swe: SwissEphInstance, location: LocationInput, date: Date, horizon: "ascendant" | "descendant") {
  const houses = swe.houses(julianDayForDate(swe, date), location.latitude, location.longitude, "W") as unknown as {
    ascmc: Float64Array;
  };
  const ascendantLongitude = normalizeDegrees(houses.ascmc[0]);
  const longitude = horizon === "ascendant"
    ? ascendantLongitude
    : normalizeDegrees(ascendantLongitude + 180);

  return signNameForLongitude(longitude);
}

function solarDaylightForDay(swe: SwissEphInstance, location: LocationInput, date: Date): SolarDaylight {
  const { start, end } = localDayRange(date, location.timeZone);
  const apparentHorizonAltitude = -0.833;
  const sunrise = solarAltitudeCrossingForDay(swe, location, start, end, apparentHorizonAltitude, "rise");
  const sunset = solarAltitudeCrossingForDay(swe, location, start, end, apparentHorizonAltitude, "set");
  const dayLengthMinutes = sunrise && sunset
    ? Math.max(0, Math.round((sunset.getTime() - sunrise.getTime()) / 60_000))
    : null;
  const sunriseRisingSign = sunrise ? horizonSignFor(swe, location, sunrise, "ascendant") : null;
  const sunsetSettingSign = sunset ? horizonSignFor(swe, location, sunset, "descendant") : null;

  return {
    sunrise: sunrise?.toISOString() ?? null,
    sunset: sunset?.toISOString() ?? null,
    dayLengthMinutes,
    sunriseRisingSign,
    sunsetSettingSign
  };
}

function moonSignAt(swe: SwissEphInstance, date: Date) {
  return signNameForLongitude(exactPlanetLongitude(swe, swe.SE_MOON, date));
}

function moonIngressAfter(swe: SwissEphInstance, date: Date) {
  const from = moonSignAt(swe, date);
  let upper = new Date(date.getTime() + 60 * 60_000);

  while (moonSignAt(swe, upper) === from && upper.getTime() - date.getTime() < 72 * 60 * 60_000) {
    upper = new Date(upper.getTime() + 60 * 60_000);
  }

  const to = moonSignAt(swe, upper);

  if (to === from) {
    return null;
  }

  let lower = date;

  for (let index = 0; index < 48; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);

    if (moonSignAt(swe, midpoint) === from) {
      lower = midpoint;
    } else {
      upper = midpoint;
    }
  }

  return {
    from,
    to,
    occursAt: upper
  };
}

function moonIngressBefore(swe: SwissEphInstance, date: Date) {
  const from = moonSignAt(swe, date);
  let lower = new Date(date.getTime() - 60 * 60_000);

  while (moonSignAt(swe, lower) === from && date.getTime() - lower.getTime() < 72 * 60 * 60_000) {
    lower = new Date(lower.getTime() - 60 * 60_000);
  }

  const previousSign = moonSignAt(swe, lower);

  if (previousSign === from) {
    return null;
  }

  let same = date;
  let different = lower;

  for (let index = 0; index < 48; index += 1) {
    const midpoint = new Date((same.getTime() + different.getTime()) / 2);

    if (moonSignAt(swe, midpoint) === from) {
      same = midpoint;
    } else {
      different = midpoint;
    }
  }

  return {
    from: previousSign,
    to: from,
    occursAt: same
  };
}

function moonSignTransitionForDay(swe: SwissEphInstance, date: Date, timeZone?: string): SkySnapshot["moonSignTransition"] {
  const { start, end } = localDayRange(date, timeZone);
  const from = moonSignAt(swe, start);
  const to = moonSignAt(swe, new Date(end.getTime() - 1));

  if (from === to) {
    return null;
  }

  let lower = start;
  let upper = end;

  for (let index = 0; index < 48; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);

    if (moonSignAt(swe, midpoint) === from) {
      lower = midpoint;
    } else {
      upper = midpoint;
    }
  }

  return {
    from,
    to,
    occursAt: upper.toISOString()
  };
}

function shortestAngleDistance(degrees: number) {
  const normalized = normalizeDegrees(degrees);

  return normalized > 180 ? normalized - 360 : normalized;
}

function moonAspectDistance(swe: SwissEphInstance, planetId: number, date: Date, targetDegrees: number) {
  const moonLongitude = exactPlanetLongitude(swe, swe.SE_MOON, date);
  const planetLongitude = exactPlanetLongitude(swe, planetId, date);

  return shortestAngleDistance(normalizeDegrees(moonLongitude - planetLongitude) - targetDegrees);
}

function refineMoonAspectEvent(
  swe: SwissEphInstance,
  planetId: number,
  targetDegrees: number,
  lowerDate: Date,
  upperDate: Date
) {
  let lower = lowerDate;
  let upper = upperDate;
  let lowerDistance = moonAspectDistance(swe, planetId, lower, targetDegrees);

  for (let index = 0; index < 50; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);
    const midpointDistance = moonAspectDistance(swe, planetId, midpoint, targetDegrees);

    if (Math.abs(midpointDistance) < 0.00001 || lowerDistance === 0 || lowerDistance * midpointDistance <= 0) {
      upper = midpoint;
    } else {
      lower = midpoint;
      lowerDistance = midpointDistance;
    }
  }

  return new Date((lower.getTime() + upper.getTime()) / 2);
}

function lunarAspectSearchConfig(swe: SwissEphInstance) {
  return {
    planetIds: [
      swe.SE_SUN,
      swe.SE_MERCURY,
      swe.SE_VENUS,
      swe.SE_MARS,
      swe.SE_JUPITER,
      swe.SE_SATURN,
      swe.SE_URANUS,
      swe.SE_NEPTUNE,
      swe.SE_PLUTO
    ],
    aspectTargets: [0, 60, 90, 120, 180, 240, 270, 300]
  };
}

function hasMoonAspectBeforeIngress(swe: SwissEphInstance, date: Date, ingressDate: Date) {
  const { planetIds, aspectTargets } = lunarAspectSearchConfig(swe);
  const stepMs = 15 * 60_000;

  for (const planetId of planetIds) {
    for (const target of aspectTargets) {
      let previousDistance = moonAspectDistance(swe, planetId, date, target);

      for (
        let time = Math.min(date.getTime() + stepMs, ingressDate.getTime());
        time <= ingressDate.getTime();
        time += stepMs
      ) {
        const currentDate = new Date(time);
        const currentDistance = moonAspectDistance(swe, planetId, currentDate, target);

        if (Math.abs(currentDistance) < 0.03 || previousDistance === 0 || previousDistance * currentDistance < 0) {
          return true;
        }

        previousDistance = currentDistance;
      }
    }
  }

  return false;
}

function lastMoonAspectBetween(swe: SwissEphInstance, startDate: Date, endDate: Date) {
  const { planetIds, aspectTargets } = lunarAspectSearchConfig(swe);
  const stepMs = 15 * 60_000;
  let latestAspect: Date | null = null;

  for (const planetId of planetIds) {
    for (const target of aspectTargets) {
      let previousDate = startDate;
      let previousDistance = moonAspectDistance(swe, planetId, previousDate, target);

      for (
        let time = Math.min(startDate.getTime() + stepMs, endDate.getTime());
        time <= endDate.getTime();
        time += stepMs
      ) {
        const currentDate = new Date(time);
        const currentDistance = moonAspectDistance(swe, planetId, currentDate, target);

        if (Math.abs(currentDistance) < 0.03 || previousDistance === 0 || previousDistance * currentDistance < 0) {
          const exactAspect = refineMoonAspectEvent(swe, planetId, target, previousDate, currentDate);

          if (exactAspect.getTime() <= endDate.getTime() && (!latestAspect || exactAspect.getTime() > latestAspect.getTime())) {
            latestAspect = exactAspect;
          }
        }

        previousDate = currentDate;
        previousDistance = currentDistance;
      }
    }
  }

  return latestAspect;
}

type MoonVoidPeriod = {
  startsAt: Date;
  until: Date;
  durationLabel: string;
  remainingLabel: string;
};

function moonVoidPeriodFor(
  swe: SwissEphInstance,
  date: Date,
  aspectCache?: Map<string, Date | null>
): MoonVoidPeriod | null {
  const ingress = moonIngressAfter(swe, date);

  if (!ingress) return null;

  const previousIngress = moonIngressBefore(swe, date);
  const currentSignStart = previousIngress?.occursAt ?? new Date(date.getTime() - 72 * 60 * 60_000);
  const aspectCacheKey = `${currentSignStart.toISOString()}|${ingress.occursAt.toISOString()}`;
  let lastAspect = aspectCache?.get(aspectCacheKey);

  if (lastAspect === undefined) {
    lastAspect = lastMoonAspectBetween(swe, currentSignStart, ingress.occursAt);
    aspectCache?.set(aspectCacheKey, lastAspect);
  }

  if (!lastAspect || date.getTime() < lastAspect.getTime() || date.getTime() >= ingress.occursAt.getTime()) {
    return null;
  }

  return {
    startsAt: lastAspect,
    until: ingress.occursAt,
    durationLabel: compactHoursRemaining(lastAspect, ingress.occursAt),
    remainingLabel: compactHoursRemaining(date, ingress.occursAt, true)
  };
}

function compactHoursRemaining(start: Date, end: Date, remaining = false) {
  const minutes = remaining ? remainingSkyMinutes(start, end) : Math.max(0, Math.round((end.getTime() - start.getTime()) / 60_000));

  if (minutes < 60) {
    return `${Math.max(1, minutes)}min`;
  }

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  const hourLabel = `${hours}hr${hours === 1 ? "" : "s"}`;

  return remainingMinutes > 0 ? `${hourLabel} ${remainingMinutes}min` : hourLabel;
}

function compactCalendarVoidLabel(label: string | undefined) {
  return (label ?? "").replace(/hrs?/g, "h").replace(/min/g, "m");
}

function moonStatusFor(
  swe: SwissEphInstance,
  date: Date,
  voidAspectCache?: Map<string, Date | null>
): SkySnapshot["moonStatus"] {
  const currentSign = moonSignAt(swe, date);
  const ingress = moonIngressAfter(swe, date);

  if (!ingress) {
    return {
      kind: "sign",
      label: currentSign,
      sign: currentSign
    };
  }

  const voidPeriod = moonVoidPeriodFor(swe, date, voidAspectCache);

  if (voidPeriod) {
    return {
      kind: "void",
      label: `VoC (${voidPeriod.remainingLabel})`,
      sign: currentSign,
      nextSign: ingress.to,
      startsAt: voidPeriod.startsAt.toISOString(),
      until: voidPeriod.until.toISOString(),
      durationLabel: voidPeriod.durationLabel,
      remainingLabel: voidPeriod.remainingLabel
    };
  }

  return {
    kind: "sign",
    label: currentSign,
    sign: currentSign,
    nextSign: ingress.to,
    until: ingress.occursAt.toISOString()
  };
}

function nextMoonEvent(swe: SwissEphInstance, date: Date): MoonEvent {
  const startingPhase = moonSunPhaseAngle(swe, date);
  const targetPhase = startingPhase < 180 ? 180 : 360;
  const name: MoonEvent["name"] = targetPhase === 180 ? "Full Moon" : "New Moon";
  const synodicMonthDays = 29.530588;
  const estimatedDays = Math.max(0.05, ((targetPhase - startingPhase) / 360) * synodicMonthDays);
  const phaseProgress = (eventDate: Date) => {
    const phase = moonSunPhaseAngle(swe, eventDate);
    return phase < startingPhase ? phase + 360 : phase;
  };

  let lower = new Date(date);
  let upper = new Date(date.getTime() + (estimatedDays + 2) * 86_400_000);

  while (phaseProgress(upper) < targetPhase) {
    upper = new Date(upper.getTime() + 86_400_000);
  }

  for (let index = 0; index < 60; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);

    if (phaseProgress(midpoint) >= targetPhase) {
      upper = midpoint;
    } else {
      lower = midpoint;
    }
  }

  const occursAt = new Date((lower.getTime() + upper.getTime()) / 2);
  const moonLongitude = exactPlanetLongitude(swe, swe.SE_MOON, occursAt);
  const eclipseType = eclipseTypeForLunation(swe, occursAt, targetPhase === 360 ? 0 : targetPhase);

  return {
    name,
    sign: signNameForLongitude(moonLongitude),
    occursAt: occursAt.toISOString(),
    days: Math.max(0, (occursAt.getTime() - date.getTime()) / 86_400_000),
    eclipseType: eclipseType ?? undefined
  };
}

function moonEventForLocalDayOrNext(
  swe: SwissEphInstance,
  date: Date,
  timeZone: string
): MoonEvent {
  const { start, end } = localDayRange(date, timeZone);
  const searchPaddingMs = 12 * 60 * 60_000;
  const selectedDateKey = localDateKey(date, timeZone);
  const localDayEvent = findLunations(
    swe,
    new Date(start.getTime() - searchPaddingMs),
    new Date(end.getTime() + searchPaddingMs),
    timeZone
  ).find((event) => (
    event.primary
    && event.dateKey === selectedDateKey
    && (event.title.startsWith("New Moon") || event.title.startsWith("Full Moon"))
  ));

  if (!localDayEvent?.sign) return nextMoonEvent(swe, date);

  const occursAt = new Date(localDayEvent.startsAt);

  return {
    name: localDayEvent.title.startsWith("New Moon") ? "New Moon" : "Full Moon",
    sign: localDayEvent.sign,
    occursAt: localDayEvent.startsAt,
    days: Math.max(0, (occursAt.getTime() - date.getTime()) / 86_400_000),
    eclipseType: localDayEvent.eclipseType
  };
}

/** Internal prefetch facts only; never substitutes for the complete list.
 * Include the same calculated lunation identity early so its exact public
 * source rows can join the selected-row read rather than a later round trip. */
export async function getInitialSkySourceSelection(location: LocationInput, date: Date) {
  const sky=await getAstrodienstSky(location,date,{includeTransitWindows:false,includeAspectTiming:false,includeDailyEvents:false});
  sky.moonEvent=moonEventForLocalDayOrNext(await getSwissEph(date),date,location.timeZone||Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC');
  return sky;
}

function localDateParts(date: Date, timeZone: string) {
  const values = zonedDateTimeParts(date, timeZone);
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day)
  };
}

function localDateKey(date: Date, timeZone: string) {
  const { year, month, day } = localDateParts(date, timeZone);

  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function monthGridRange(month: Date, timeZone: string) {
  const monthStart = zonedDateTimeToUtc(timeZone, month.getFullYear(), month.getMonth() + 1, 1);
  const firstWeekday = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short"
  }).format(monthStart);
  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(firstWeekday);
  const gridStart = zonedDateTimeToUtc(timeZone, month.getFullYear(), month.getMonth() + 1, 1 - Math.max(0, weekdayIndex));
  const gridEnd = shiftLocalCalendarDay(gridStart, 42, timeZone);

  return { gridStart, gridEnd };
}

function moonPhaseIllumination(swe: SwissEphInstance, date: Date) {
  return illuminationFromPhaseAngle(moonSunPhaseAngle(swe, date));
}

function illuminationFromPhaseAngle(phase: number) {
  return Math.round(((1 - Math.cos((phase * Math.PI) / 180)) / 2) * 100);
}

function refinePhaseEvent(
  swe: SwissEphInstance,
  targetDegrees: number,
  lowerDate: Date,
  upperDate: Date
) {
  let lower = lowerDate;
  let upper = upperDate;
  let lowerDistance = shortestAngleDistance(moonSunPhaseAngle(swe, lower) - targetDegrees);

  for (let index = 0; index < 56; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);
    const midpointDistance = shortestAngleDistance(moonSunPhaseAngle(swe, midpoint) - targetDegrees);

    if (lowerDistance === 0 || lowerDistance * midpointDistance <= 0) {
      upper = midpoint;
    } else {
      lower = midpoint;
      lowerDistance = midpointDistance;
    }
  }

  return new Date((lower.getTime() + upper.getTime()) / 2);
}

function findLunations(
  swe: SwissEphInstance,
  start: Date,
  end: Date,
  timeZone: string
): LunarCalendarEvent[] {
  const phaseTargets = [
    { name: "New Moon", target: 0, glyph: "●", primary: true },
    { name: "First Quarter Moon", target: 90, glyph: "◐", primary: false },
    { name: "Full Moon", target: 180, glyph: "○", primary: true },
    { name: "Last Quarter Moon", target: 270, glyph: "◑", primary: false }
  ];
  const events: LunarCalendarEvent[] = [];
  const stepMs = 6 * 60 * 60_000;
  const sampledPhases: Array<{ date: Date; phase: number }> = [];
  let previousRawPhase = moonSunPhaseAngle(swe, start);
  let phaseOffset = 0;

  sampledPhases.push({ date: start, phase: previousRawPhase });

  for (let time = start.getTime() + stepMs; time <= end.getTime(); time += stepMs) {
    const currentDate = new Date(time);
    const rawPhase = moonSunPhaseAngle(swe, currentDate);

    if (rawPhase + phaseOffset < previousRawPhase - 120) {
      phaseOffset += 360;
    }

    const unwrappedPhase = rawPhase + phaseOffset;
    sampledPhases.push({ date: currentDate, phase: unwrappedPhase });
    previousRawPhase = unwrappedPhase;
  }

  phaseTargets.forEach((phaseTarget) => {
    for (let index = 1; index < sampledPhases.length; index += 1) {
      const previous = sampledPhases[index - 1];
      const current = sampledPhases[index];
      const firstTarget = phaseTarget.target + Math.ceil((previous.phase - phaseTarget.target) / 360) * 360;
      const targets = [firstTarget, firstTarget + 360];

      targets.forEach((target) => {
        if (target < previous.phase || target > current.phase) {
          return;
        }

        const occursAt = refinePhaseEvent(swe, phaseTarget.target, previous.date, current.date);
        const moonSign = signNameForLongitude(exactPlanetLongitude(swe, swe.SE_MOON, occursAt));
        const sunSign = signNameForLongitude(exactPlanetLongitude(swe, swe.SE_SUN, occursAt));
        const sign = moonSign;
        const dateKey = localDateKey(occursAt, timeZone);
        const eclipseType = eclipseTypeForLunation(swe, occursAt, phaseTarget.target);
        const title = lunationTitle(phaseTarget.name, sign, eclipseType);

        if (!events.some((event) => Math.abs(new Date(event.startsAt).getTime() - occursAt.getTime()) < 60 * 60_000 && event.title.startsWith(phaseTarget.name))) {
          events.push({
            id: `lunation-${phaseTarget.name.toLowerCase().replace(/\s+/g, "-")}-${occursAt.toISOString()}`,
            type: "lunation",
            title,
            startsAt: occursAt.toISOString(),
            dateKey,
            glyph: phaseTarget.glyph,
            primary: phaseTarget.primary,
            sign,
            sunSign,
            eclipseType: eclipseType ?? undefined
          });
        }
      });
    }
  });

  return events;
}

function eclipseTypeForLunation(
  swe: SwissEphInstance,
  date: Date,
  targetPhase: number
): LunarCalendarEclipseType | null {
  if (targetPhase !== 0 && targetPhase !== 180) {
    return null;
  }

  const jd = swe.julday(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), utcHour(date));
  const flags = swe.SEFLG_SWIEPH;
  const module = swe.SweModule;
  const geography = module._malloc(10 * Float64Array.BYTES_PER_ELEMENT);
  const attributes = module._malloc(20 * Float64Array.BYTES_PER_ELEMENT);
  const error = module._malloc(256);
  try {
    const at = (instant: number) => {
      // Eclipse masks do not expose ephemeris provenance. Validate each
      // bounded instant before invoking the native shadow calculation.
      calculateSwissUt(swe, instant, swe.SE_SUN, flags);
      calculateSwissUt(swe, instant, swe.SE_MOON, flags);
      new Float64Array(module.HEAPF64.buffer, geography, 10).fill(0);
      new Float64Array(module.HEAPF64.buffer, attributes, 20).fill(0);
      new Uint8Array(module.HEAPF64.buffer, error, 256).fill(0);
      let result = module.ccall(
        targetPhase === 0 ? "swe_sol_eclipse_where" : "swe_lun_eclipse_how",
        "number",
        ["number", "number", "pointer", "pointer", "pointer"],
        // A null lunar observer requests the global shadow, without a horizon.
        [instant, flags, targetPhase === 0 ? geography : 0, attributes, error]
      );
      if (targetPhase === 0 && result === 0 && new Float64Array(module.HEAPF64.buffer, attributes, 20)[0] > 0) {
        // Swiss' global search also confirms a grazing overlap at the maximum
        // location when the shadow-location mask itself is still zero.
        new Float64Array(module.HEAPF64.buffer, geography, 10)[2] = 0;
        result = module.ccall("swe_sol_eclipse_how", "number",
          ["number", "number", "pointer", "pointer", "pointer"], [instant, flags, geography, attributes, error]);
      }
      const message = module.UTF8ToString(error).trim();
      if (!Number.isFinite(result) || result < 0) {
        throw new Error(`Swiss eclipse calculation failed${message ? `: ${message}` : "."}`);
      }
      if (/moshier/iu.test(message)) throw new Error("Swiss eclipse calculation provenance mismatch.");
      return { result, magnitude: new Float64Array(module.HEAPF64.buffer, attributes, 20)[targetPhase === 0 ? 0 : 1] };
    };
    const exact = at(jd);
    if (exact.result > 0) return targetPhase === 0 ? "solar" : "lunar";
    const kind = targetPhase === 0 ? "solar" : "lunar";
    // A grazing eclipse can peak away from the geocentric New or Full Moon.
    // Maximize the native magnitude within this same syzygy, never
    // search another eclipse or run beyond the packaged ephemeris interval.
    let left = Math.max(swissEphemerisStartJd, jd - 0.5);
    let right = Math.min(swissEphemerisEndJd - 1 / 86400000, jd + 0.5);
    const ratio = (Math.sqrt(5) - 1) / 2;
    let a = right - ratio * (right - left), b = left + ratio * (right - left);
    let first = at(a), second = at(b);
    for (let index = 0; index < 32; index += 1) {
      if (first.result > 0 || second.result > 0) return kind;
      if (first.magnitude > second.magnitude) {
        right = b; b = a; second = first;
        a = right - ratio * (right - left); first = at(a);
      } else {
        left = a; a = b; first = second;
        b = left + ratio * (right - left); second = at(b);
      }
    }
    return first.result > 0 || second.result > 0 ? kind : null;
  } finally {
    module._free(geography);
    module._free(attributes);
    module._free(error);
  }
}

function lunationTitle(name: string, sign: string, eclipseType: LunarCalendarEclipseType | null) {
  if (eclipseType === "solar") return `${name} Solar Eclipse in ${sign}`;
  if (eclipseType === "lunar") return `${name} Lunar Eclipse in ${sign}`;

  return `${name} in ${sign}`;
}

function refineSignIngress(
  swe: SwissEphInstance,
  planetId: number,
  fromSign: string,
  lowerDate: Date,
  upperDate: Date
) {
  let lower = lowerDate;
  let upper = upperDate;

  for (let index = 0; index < 52; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);

    if (exactPlanetSign(swe, planetId, midpoint) === fromSign) {
      lower = midpoint;
    } else {
      upper = midpoint;
    }
  }

  return upper;
}

function findIngresses(
  swe: SwissEphInstance,
  start: Date,
  end: Date,
  timeZone: string,
  onlyPlanet?: string
): LunarCalendarEvent[] {
  // Moon ingresses are searched separately; this list ends with Chiron.
  const calendarPlanets = skyPointBodies(swe).slice(0, 11).filter(([planet]) => planet !== "Moon");
  const events: LunarCalendarEvent[] = [];

  calendarPlanets.forEach(([planet, glyph, planetId]) => {
    if (onlyPlanet && planet !== onlyPlanet) return;
    const stepMs = planet === "Moon" ? 3 * 60 * 60_000 : 12 * 60 * 60_000;
    let previousDate = start;
    let previousSign = exactPlanetSign(swe, planetId, previousDate);

    for (let time = start.getTime() + stepMs; time <= end.getTime(); time += stepMs) {
      const currentDate = new Date(time);
      const currentSign = exactPlanetSign(swe, planetId, currentDate);

      if (currentSign !== previousSign) {
        const occursAt = refineSignIngress(swe, planetId, previousSign, previousDate, currentDate);
        const longitude = exactPlanetLongitude(swe, planetId, occursAt);
        const direction = exactPlanetSpeed(swe, planetId, occursAt) < 0 ? "retrograde" : "direct";
        const toSign = exactPlanetSign(swe, planetId, occursAt);
        const dateKey = localDateKey(occursAt, timeZone);

        events.push({
          id: `ingress-${planet.toLowerCase().replace(/\s+/g, "-")}-${occursAt.toISOString()}`,
          type: "ingress",
          title: `${planet} enters ${toSign}`,
          startsAt: occursAt.toISOString(),
          dateKey,
          glyph,
          primary: planet !== "Moon",
          planet,
          fromSign: previousSign,
          toSign,
          sign: toSign,
          longitude,
          direction
        });
      }

      previousDate = currentDate;
      previousSign = currentSign;
    }
  });

  return events;
}

function findMoonIngresses(
  swe: SwissEphInstance,
  start: Date,
  end: Date,
  timeZone: string
): LunarCalendarEvent[] {
  const events: LunarCalendarEvent[] = [];
  const stepMs = 3 * 60 * 60_000;
  let previousDate = start;
  let previousSign = exactPlanetSign(swe, swe.SE_MOON, previousDate);

  for (let time = start.getTime() + stepMs; time <= end.getTime(); time += stepMs) {
    const currentDate = new Date(time);
    const currentSign = exactPlanetSign(swe, swe.SE_MOON, currentDate);
    if (currentSign !== previousSign) {
      const occursAt = refineSignIngress(swe, swe.SE_MOON, previousSign, previousDate, currentDate);
      const toSign = exactPlanetSign(swe, swe.SE_MOON, occursAt);
      events.push({
        id: `ingress-moon-${occursAt.toISOString()}`,
        type: "ingress",
        title: `Moon enters ${toSign}`,
        startsAt: occursAt.toISOString(),
        dateKey: localDateKey(occursAt, timeZone),
        glyph: "☽",
        primary: false,
        planet: "Moon",
        fromSign: previousSign,
        toSign,
        sign: toSign,
        longitude: exactPlanetLongitude(swe, swe.SE_MOON, occursAt)
      });
    }
    previousDate = currentDate;
    previousSign = currentSign;
  }

  return events;
}

function refineStationEvent(
  swe: SwissEphInstance,
  planetId: number,
  lowerDate: Date,
  upperDate: Date
) {
  let lower = lowerDate;
  let upper = upperDate;
  let lowerSpeed = exactPlanetSpeed(swe, planetId, lower);

  for (let index = 0; index < 54; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);
    const midpointSpeed = exactPlanetSpeed(swe, planetId, midpoint);

    if (lowerSpeed === 0 || lowerSpeed * midpointSpeed <= 0) {
      upper = midpoint;
    } else {
      lower = midpoint;
      lowerSpeed = midpointSpeed;
    }
  }

  return new Date((lower.getTime() + upper.getTime()) / 2);
}

function placementStationStepDays(planet: string) {
  if (["Mercury", "Lilith", "North Node", "South Node"].includes(planet)) return 0.5;
  if (planet === "Venus") return 1;
  if (planet === "Mars") return 2;
  if (["Jupiter", "Saturn"].includes(planet)) return 5;
  return 10;
}

const residencyStationScans = new WeakMap<SwissEphInstance, Map<number, {
  boundaries: string;
  stepMs: number;
  stations: SignResidencyStation[];
}>>();

function residencyStationsFor(
  swe: SwissEphInstance,
  planet: string,
  planetId: number,
  passes: SignResidencyPass[]
): SignResidencyStation[] {
  if (["Sun", "Moon"].includes(planet)) return [];
  const stations: SignResidencyStation[] = [];
  const stepMs = placementStationStepDays(planet) * 86_400_000;
  // Station searches depend on the exact pass boundaries, not the requested instant.
  const boundaries = JSON.stringify(passes.map(pass => [pass.entryDate, pass.exitDate]));
  let scans = residencyStationScans.get(swe);
  if (!scans) {
    scans = new Map();
    residencyStationScans.set(swe, scans);
  }
  const previous = scans.get(planetId);
  if (previous?.boundaries === boundaries && previous.stepMs === stepMs) return structuredClone(previous.stations);

  for (const pass of passes) {
    const start = new Date(pass.entryDate);
    const end = new Date(pass.exitDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) continue;
    let previousDate = start;
    let previousSpeed = exactPlanetSpeed(swe, planetId, previousDate);

    for (let time = start.getTime() + stepMs; time <= end.getTime() + stepMs; time += stepMs) {
      const currentDate = new Date(Math.min(time, end.getTime()));
      const currentSpeed = exactPlanetSpeed(swe, planetId, currentDate);
      if (previousSpeed === 0 || previousSpeed * currentSpeed < 0) {
        const occursAt = refineStationEvent(swe, planetId, previousDate, currentDate);
        if (occursAt >= start && occursAt <= end) {
          const speedAfter = exactPlanetSpeed(swe, planetId, addDays(occursAt, 1));
          const direction = speedAfter < 0 ? "retrograde" : "direct";
          if (!stations.some((station) => Math.abs(new Date(station.occursAt).getTime() - occursAt.getTime()) < 86_400_000)) {
            stations.push({ occursAt: occursAt.toISOString(), direction });
          }
        }
      }
      if (currentDate.getTime() === end.getTime()) break;
      previousDate = currentDate;
      previousSpeed = currentSpeed;
    }
  }
  stations.sort((left, right) => left.occursAt.localeCompare(right.occursAt));
  scans.set(planetId, { boundaries, stepMs, stations: structuredClone(stations) });
  return stations;
}

function skyPointBodies(swe: SwissEphInstance) {
  return planets.map(([planet, glyph]) => [planet, glyph, skyPointPlanetId(swe, planet)!] as const);
}

function calendarMotionBodies(swe: SwissEphInstance) {
  // Both motion searches use the canonical point list and Swiss ID mapping.
  return skyPointBodies(swe).slice(2, -1);
}

function findStations(
  swe: SwissEphInstance,
  start: Date,
  end: Date,
  timeZone: string
): LunarCalendarEvent[] {
  const stationBodies = calendarMotionBodies(swe);
  const events: LunarCalendarEvent[] = [];
  const stepMs = 12 * 60 * 60_000;

  stationBodies.forEach(([planet, glyph, planetId]) => {
    let previousDate = start;
    let previousSpeed = exactPlanetSpeed(swe, planetId, previousDate);

    for (let time = start.getTime() + stepMs; time <= end.getTime(); time += stepMs) {
      const currentDate = new Date(time);
      const currentSpeed = exactPlanetSpeed(swe, planetId, currentDate);

      if (previousSpeed === 0 || previousSpeed * currentSpeed < 0) {
        const occursAt = refineStationEvent(swe, planetId, previousDate, currentDate);
        const speedAfter = exactPlanetSpeed(swe, planetId, addDays(occursAt, 1));
        const direction: PlanetDirection = speedAfter < 0 ? "retrograde" : "direct";
        const dateKey = localDateKey(occursAt, timeZone);
        const sign = exactPlanetSign(swe, planetId, occursAt);
        const longitude = Number(exactPlanetLongitude(swe, planetId, occursAt).toFixed(4));

        if (!events.some((event) => event.planet === planet && Math.abs(new Date(event.startsAt).getTime() - occursAt.getTime()) < 24 * 60 * 60_000)) {
          events.push({
            id: `station-${planet.toLowerCase().replace(/\s+/g, "-")}-${direction}-${occursAt.toISOString()}`,
            type: "station",
            title: `${planet} stations ${direction}`,
            startsAt: occursAt.toISOString(),
            dateKey,
            glyph,
            primary: true,
            planet,
            sign,
            direction,
            phase: direction === "retrograde" ? "station-retrograde" : "station-direct",
            longitude,
            cazimi: isPlanetCazimi(swe, planetId, occursAt),
            cazimiOrb: Number(planetSunOrb(swe, planetId, occursAt).toFixed(3))
          });
        }
      }

      previousDate = currentDate;
      previousSpeed = currentSpeed;
    }
  });

  return events;
}

function findActiveRetrogrades(
  swe: SwissEphInstance,
  displayStart: Date,
  displayEnd: Date,
  timeZone: string
): LunarCalendarEvent[] {
  const retrogradeBodies = calendarMotionBodies(swe);

  const events: LunarCalendarEvent[] = [];
  const directStationCache = new Map<string, Date | null>();

  function nextDirectStation(planetId: number, planet: string, fromDate: Date) {
    if (directStationCache.has(planet)) {
      return directStationCache.get(planet) ?? null;
    }

    const stepMs = 12 * 60 * 60_000;
    let previousDate = fromDate;
    let previousSpeed = exactPlanetSpeed(swe, planetId, previousDate);
    let directStation: Date | null = null;

    for (let time = fromDate.getTime() + stepMs; time <= fromDate.getTime() + 240 * 86_400_000; time += stepMs) {
      const currentDate = new Date(time);
      const currentSpeed = exactPlanetSpeed(swe, planetId, currentDate);

      if (previousSpeed < 0 && currentSpeed >= 0) {
        directStation = refineStationEvent(swe, planetId, previousDate, currentDate);
        break;
      }

      previousDate = currentDate;
      previousSpeed = currentSpeed;
    }

    directStationCache.set(planet, directStation);

    return directStation;
  }

  for (let dayStart = displayStart; dayStart < displayEnd; dayStart = shiftLocalCalendarDay(dayStart, 1, timeZone)) {
    const dateKey = localDateKey(dayStart, timeZone);
    const sampleTime = localNoon(dayStart, timeZone);

    retrogradeBodies.forEach(([planet, glyph, planetId]) => {
      const speed = exactPlanetSpeed(swe, planetId, sampleTime);

      if (speed >= -0.0001) {
        return;
      }

      const sign = exactPlanetSign(swe, planetId, sampleTime);
      const endsAt = nextDirectStation(planetId, planet, sampleTime);
      const retrogradeFacts = retrogradeCycleFactsFor(swe, planet, planetId, sampleTime, "retrograde");
      const longitude = Number(exactPlanetLongitude(swe, planetId, sampleTime).toFixed(4));

      events.push({
        id: `retrograde-${planet.toLowerCase().replace(/\s+/g, "-")}-${dateKey}`,
        type: "station" as const,
        title: `${planet} retrograde`,
        startsAt: dayStart.toISOString(),
        endsAt: endsAt?.toISOString(),
        dateKey,
        glyph,
        primary: false,
        planet,
        sign,
        direction: "retrograde",
        phase: "retrograde-passage",
        longitude,
        retrogradeStart: retrogradeFacts.retrogradeStart ?? undefined,
        retrogradeEnd: retrogradeFacts.retrogradeEnd ?? endsAt?.toISOString(),
        shadowStart: retrogradeFacts.retrogradeShadowStart ?? undefined,
        shadowEnd: retrogradeFacts.retrogradeShadowEnd ?? undefined,
        cazimi: retrogradeFacts.cazimi ?? false,
        cazimiOrb: retrogradeFacts.cazimiOrb ?? Number(planetSunOrb(swe, planetId, sampleTime).toFixed(3))
      });
    });
  }

  return events;
}

function retrogradeSearchWindowDays(planet: string) {
  if (planet === "Lilith") {
    return 90;
  }
  if (["Mercury", "Venus", "Mars"].includes(planet)) {
    return 180;
  }

  if (["Jupiter", "Saturn"].includes(planet)) {
    return 420;
  }

  if (["Uranus", "Neptune", "Pluto"].includes(planet)) {
    return 600;
  }

  return 240;
}

function findPreviousStation(
  swe: SwissEphInstance,
  planetId: number,
  date: Date,
  maxDays: number
) {
  const stepMs = 12 * 60 * 60_000;
  let upper = date;
  let upperSpeed = exactPlanetSpeed(swe, planetId, upper);

  for (let elapsedMs = stepMs; elapsedMs <= maxDays * 86_400_000; elapsedMs += stepMs) {
    const lower = new Date(date.getTime() - elapsedMs);
    const lowerSpeed = exactPlanetSpeed(swe, planetId, lower);

    if (lowerSpeed === 0 || lowerSpeed * upperSpeed <= 0) {
      return refineStationEvent(swe, planetId, lower, upper);
    }

    upper = lower;
    upperSpeed = lowerSpeed;
  }

  return null;
}

function findNextStation(
  swe: SwissEphInstance,
  planetId: number,
  date: Date,
  maxDays: number
) {
  const stepMs = 12 * 60 * 60_000;
  let lower = date;
  let lowerSpeed = exactPlanetSpeed(swe, planetId, lower);

  for (let elapsedMs = stepMs; elapsedMs <= maxDays * 86_400_000; elapsedMs += stepMs) {
    const upper = new Date(date.getTime() + elapsedMs);
    const upperSpeed = exactPlanetSpeed(swe, planetId, upper);

    if (lowerSpeed === 0 || lowerSpeed * upperSpeed <= 0) {
      return refineStationEvent(swe, planetId, lower, upper);
    }

    lower = upper;
    lowerSpeed = upperSpeed;
  }

  return null;
}

function longitudeDistanceFromTarget(
  swe: SwissEphInstance,
  planetId: number,
  date: Date,
  targetLongitude: number
) {
  return shortestAngleDistance(exactPlanetLongitude(swe, planetId, date) - targetLongitude);
}

function refineLongitudeCrossing(
  swe: SwissEphInstance,
  planetId: number,
  targetLongitude: number,
  lowerDate: Date,
  upperDate: Date
) {
  let lower = lowerDate;
  let upper = upperDate;
  let lowerDistance = longitudeDistanceFromTarget(swe, planetId, lower, targetLongitude);

  for (let index = 0; index < 54; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);
    const midpointDistance = longitudeDistanceFromTarget(swe, planetId, midpoint, targetLongitude);

    if (Math.abs(midpointDistance) < 0.00001 || lowerDistance === 0 || lowerDistance * midpointDistance <= 0) {
      upper = midpoint;
    } else {
      lower = midpoint;
      lowerDistance = midpointDistance;
    }
  }

  return new Date((lower.getTime() + upper.getTime()) / 2);
}

function findNearestPreviousLongitudeCrossing(
  swe: SwissEphInstance,
  planetId: number,
  targetLongitude: number,
  from: Date,
  maxDays: number
) {
  const stepMs = 6 * 60 * 60_000;
  let upper = from;
  let upperDistance = longitudeDistanceFromTarget(swe, planetId, upper, targetLongitude);

  for (let elapsedMs = stepMs; elapsedMs <= maxDays * 86_400_000; elapsedMs += stepMs) {
    const lower = new Date(from.getTime() - elapsedMs);
    const lowerDistance = longitudeDistanceFromTarget(swe, planetId, lower, targetLongitude);

    if (Math.abs(lowerDistance) < 0.00001 || upperDistance === 0 || lowerDistance * upperDistance <= 0) {
      return refineLongitudeCrossing(swe, planetId, targetLongitude, lower, upper);
    }

    upper = lower;
    upperDistance = lowerDistance;
  }

  return null;
}

function findNearestNextLongitudeCrossing(
  swe: SwissEphInstance,
  planetId: number,
  targetLongitude: number,
  from: Date,
  maxDays: number
) {
  const stepMs = 6 * 60 * 60_000;
  let lower = from;
  let lowerDistance = longitudeDistanceFromTarget(swe, planetId, lower, targetLongitude);

  for (let elapsedMs = stepMs; elapsedMs <= maxDays * 86_400_000; elapsedMs += stepMs) {
    const upper = new Date(from.getTime() + elapsedMs);
    const upperDistance = longitudeDistanceFromTarget(swe, planetId, upper, targetLongitude);

    if (Math.abs(upperDistance) < 0.00001 || lowerDistance === 0 || lowerDistance * upperDistance <= 0) {
      return refineLongitudeCrossing(swe, planetId, targetLongitude, lower, upper);
    }

    lower = upper;
    lowerDistance = upperDistance;
  }

  return null;
}

function retrogradeCycleFactsFor(
  swe: SwissEphInstance,
  planet: string,
  planetId: number,
  date: Date,
  motion: PlanetDirection
): Pick<PlanetPosition, "retrogradeStart" | "retrogradeEnd" | "retrogradeWindowSource" | "retrogradePhase" | "retrogradeShadowStart" | "retrogradeShadowEnd" | "cazimi" | "cazimiOrb"> {
  if (motion !== "retrograde") {
    return {};
  }

  const searchDays = retrogradeSearchWindowDays(planet);
  const previousStation = findPreviousStation(swe, planetId, date, searchDays);
  const nextStation = findNextStation(swe, planetId, date, searchDays);

  if (!previousStation || !nextStation) {
    return {};
  }

  const speedAfterPreviousStation = exactPlanetSpeed(swe, planetId, addDays(previousStation, 1));
  const speedAfterNextStation = exactPlanetSpeed(swe, planetId, addDays(nextStation, 1));

  if (speedAfterPreviousStation >= 0 || speedAfterNextStation < 0) {
    return {};
  }

  const retrogradeStartLongitude = exactPlanetLongitude(swe, planetId, previousStation);
  const retrogradeEndLongitude = exactPlanetLongitude(swe, planetId, nextStation);
  const shadowSearchDays = Math.max(90, Math.min(searchDays, 240));
  const shadowStart = findNearestPreviousLongitudeCrossing(
    swe,
    planetId,
    retrogradeEndLongitude,
    previousStation,
    shadowSearchDays
  );
  const shadowEnd = findNearestNextLongitudeCrossing(
    swe,
    planetId,
    retrogradeStartLongitude,
    nextStation,
    shadowSearchDays
  );
  const cazimiOrb = Number(planetSunOrb(swe, planetId, date).toFixed(3));

  return {
    retrogradeStart: previousStation.toISOString(),
    retrogradeEnd: nextStation.toISOString(),
    retrogradeWindowSource: "station",
    retrogradePhase: "retrograde-passage",
    retrogradeShadowStart: shadowStart?.toISOString() ?? null,
    retrogradeShadowEnd: shadowEnd?.toISOString() ?? null,
    cazimi: cazimiOrb <= cazimiOrbDegrees,
    cazimiOrb
  };
}

function activeRetrogradeWindowFor(
  swe: SwissEphInstance,
  planet: string,
  planetId: number,
  date: Date,
  motion: PlanetPosition["motion"]
): Pick<PlanetPosition, "retrogradeStart" | "retrogradeEnd" | "retrogradeWindowSource"> {
  if (motion !== "retrograde") {
    return {};
  }

  const searchDays = retrogradeSearchWindowDays(planet);
  const previousStation = findPreviousStation(swe, planetId, date, searchDays);
  const nextStation = findNextStation(swe, planetId, date, searchDays);

  if (!previousStation || !nextStation) {
    return {};
  }

  const speedAfterPreviousStation = exactPlanetSpeed(swe, planetId, addDays(previousStation, 1));
  const speedAfterNextStation = exactPlanetSpeed(swe, planetId, addDays(nextStation, 1));

  if (speedAfterPreviousStation >= 0 || speedAfterNextStation < 0) {
    return {};
  }

  return {
    retrogradeStart: previousStation.toISOString(),
    retrogradeEnd: nextStation.toISOString(),
    retrogradeWindowSource: "station"
  };
}

function planetLongitudeAt(swe: SwissEphInstance, planetId: number, date: Date) {
  return exactPlanetLongitude(swe, planetId, date);
}

function aspectDistanceAt(
  swe: SwissEphInstance,
  firstPlanetId: number,
  secondPlanetId: number,
  date: Date,
  targetDegrees: number
) {
  const separation = angularSeparation(
    planetLongitudeAt(swe, firstPlanetId, date),
    planetLongitudeAt(swe, secondPlanetId, date)
  );

  return separation - targetDegrees;
}

// At conjunction/opposition, unsigned separation touches zero rather than crossing it.
// Every exact-event feed uses signed crossings and rejects the wrap discontinuity.
function aspectCrossingDistanceAt(swe: SwissEphInstance, first: number, second: number, date: Date, degrees: number) {
  if (degrees !== 0 && degrees !== 180) return aspectDistanceAt(swe, first, second, date, degrees);
  return ((planetLongitudeAt(swe, first, date) - planetLongitudeAt(swe, second, date) - degrees + 540) % 360) - 180;
}

function refineAspectEvent(
  swe: SwissEphInstance,
  firstPlanetId: number,
  secondPlanetId: number,
  targetDegrees: number,
  lowerDate: Date,
  upperDate: Date
) {
  const distanceAt = aspectCrossingDistanceAt;
  let lower = lowerDate;
  let upper = upperDate;
  let lowerDistance = distanceAt(swe, firstPlanetId, secondPlanetId, lower, targetDegrees);

  for (let index = 0; index < 54; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);
    const midpointDistance = distanceAt(swe, firstPlanetId, secondPlanetId, midpoint, targetDegrees);

    if (lowerDistance === 0 || lowerDistance * midpointDistance <= 0) {
      upper = midpoint;
    } else {
      lower = midpoint;
      lowerDistance = midpointDistance;
    }
  }

  return new Date((lower.getTime() + upper.getTime()) / 2);
}

type SkyAspectRecord = SkySnapshot["aspects"][number];
type SkyAspectTiming = NonNullable<SkyAspectRecord["timing"]>;

export type NatalTransitTiming = {
  /** Continuous orb interval around the reference time, not the whole return series. */
  currentStart: string;
  currentEnd: string;
  group: SkyAspectTiming["group"];
  phase: SkyAspectTiming["phase"];
  engagementStart: string;
  engagementEnd: string;
  timeZone?: string;
  passIndex: number;
  exactPasses: Array<{
    exactAt: string;
    firstMotion: "direct" | "retrograde";
    secondMotion: "fixed";
  }>;
  stationNearNatal: boolean;
};

export type NatalTransitTimingOptions = {
  aspectDegrees?: number;
  presentationDegrees?: number;
  timeZone?: string;
};

const natalTransitTimingCache = new Map<string, Promise<NatalTransitTiming | null>>();

function skyPointPlanetId(swe: SwissEphInstance, point: string) {
  const ids: Record<string, number> = {
    Sun: swe.SE_SUN,
    Moon: swe.SE_MOON,
    Mercury: swe.SE_MERCURY,
    Venus: swe.SE_VENUS,
    Mars: swe.SE_MARS,
    Jupiter: swe.SE_JUPITER,
    Saturn: swe.SE_SATURN,
    Uranus: swe.SE_URANUS,
    Neptune: swe.SE_NEPTUNE,
    Pluto: swe.SE_PLUTO,
    Chiron: SE_CHIRON,
    Lilith: SE_TRUE_BLACK_MOON_LILITH,
    "North Node": swe.SE_TRUE_NODE
  };
  return ids[point] ?? null;
}

function fixedNatalResidualsAt(
  swe: SwissEphInstance,
  planetId: number,
  natalLongitude: number,
  date: Date,
  targetDegrees: number
) {
  const directed = shortestAngleDistance(exactPlanetLongitude(swe, planetId, date) - natalLongitude);
  const residuals = [shortestAngleDistance(directed - targetDegrees)];
  if (targetDegrees !== 0 && targetDegrees !== 180) {
    residuals.push(shortestAngleDistance(directed + targetDegrees));
  }
  return residuals;
}

type AspectResidualsAt = (date: Date) => number[];

function refineResidualPass(
  residualsAt: AspectResidualsAt,
  branch: number,
  lowerInput: Date,
  upperInput: Date
) {
  let lower = lowerInput;
  let upper = upperInput;
  let lowerResidual = residualsAt(lower)[branch];
  for (let index = 0; index < 54; index += 1) {
    const midpoint = new Date((lower.getTime() + upper.getTime()) / 2);
    const midpointResidual = residualsAt(midpoint)[branch];
    if (lowerResidual === 0 || lowerResidual * midpointResidual <= 0) {
      upper = midpoint;
    } else {
      lower = midpoint;
      lowerResidual = midpointResidual;
    }
  }
  // Keep the crossing side at millisecond resolution. Rounding downward can
  // assign an exact midnight event to the preceding civil day.
  return upper;
}

function scanResidualPasses(
  residualsAt: AspectResidualsAt,
  start: Date,
  end: Date,
  stepDays: number,
  branchFilter: number | null = null
) {
  const passes: Date[] = [];
  let previousDate = start;
  let previous = residualsAt(previousDate);
  const stepMs = Math.max(60 * 60_000, stepDays * 86_400_000);
  for (let time = Math.min(start.getTime() + stepMs, end.getTime()); previousDate < end; time = Math.min(time + stepMs, end.getTime())) {
    const currentDate = new Date(time);
    const current = residualsAt(currentDate);
    current.forEach((residual, branch) => {
      if (branchFilter !== null && branch !== branchFilter) return;
      const prior = previous[branch];
      if (!Number.isFinite(prior) || Math.abs(residual - prior) > 180) return;
      if (prior === 0 || residual === 0 || prior * residual < 0) {
        const exact = refineResidualPass(residualsAt, branch, previousDate, currentDate);
        if (!passes.some((pass) => Math.abs(pass.getTime() - exact.getTime()) < 6 * 60 * 60_000)) {
          passes.push(exact);
        }
      }
    });
    previousDate = currentDate;
    previous = current;
  }
  return passes.sort((first, second) => first.getTime() - second.getTime());
}

/** Nearest historical root on the same grid/refinement as the complete scan.
 * Replay the tail cluster in chronological order to retain its six-hour dedupe.
 * All storage belongs to this call; other scan consumers retain the full path. */
function scanLastResidualPass(
  residualsAt: AspectResidualsAt,
  start: Date,
  end: Date,
  stepDays: number,
  branchFilter: number | null = null
): Date | null {
  if (branchFilter === null) return scanResidualPasses(residualsAt, start, end, stepDays, branchFilter).at(-1) ?? null;
  const stepMs = Math.max(60 * 60_000, stepDays * 86_400_000);
  const maxGridPoints = Math.ceil((end.getTime() - start.getTime()) / stepMs) + 2;
  const times = [start.getTime()];
  let previousDate = start;
  // Preserve floating-point accumulation, including the original final clamp.
  for (let time = Math.min(start.getTime() + stepMs, end.getTime()); previousDate < end; time = Math.min(time + stepMs, end.getTime())) {
    times.push(time);
    if (times.length > maxGridPoints) throw new Error("Aspect grid exceeded its derived bound.");
    previousDate = new Date(time);
  }
  const cluster: Date[] = [];
  const sixHours = 6 * 60 * 60_000;
  let currentDate = new Date(times.at(-1)!);
  let current = residualsAt(currentDate);
  for (let index = times.length - 2; index >= 0; index--) {
    previousDate = new Date(times[index]);
    const previous = residualsAt(previousDate);
    const prior = previous[branchFilter], residual = current[branchFilter];
    // Keep the original negated comparison, including its NaN behavior.
    if (Number.isFinite(prior) && !(Math.abs(residual - prior) > 180) && (prior === 0 || residual === 0 || prior * residual < 0)) {
      const exact = refineResidualPass(residualsAt, branchFilter, previousDate, currentDate);
      if (cluster.length && cluster.at(-1)!.getTime() - exact.getTime() >= sixHours) break;
      cluster.push(exact);
    }
    currentDate = previousDate;
    current = previous;
    // Every unvisited root is at or before this bracket's upper boundary.
    if (cluster.length && currentDate.getTime() <= cluster.at(-1)!.getTime() - sixHours) break;
  }
  const passes: Date[] = [];
  for (const exact of cluster.sort((first, second) => first.getTime() - second.getTime())) {
    if (!passes.some(pass => Math.abs(pass.getTime() - exact.getTime()) < sixHours)) passes.push(exact);
  }
  return passes.at(-1) ?? null;
}

function findResidualBoundary(
  residualsAt: AspectResidualsAt,
  presentationDegrees: number,
  from: Date,
  direction: -1 | 1,
  stepDays: number,
  maxDays: number
) {
  if (Math.min(...residualsAt(from).map(Math.abs)) > presentationDegrees) return null;
  let near = from;
  for (let elapsed = stepDays; ; elapsed += stepDays) {
    const searchDays = Math.min(elapsed, maxDays);
    const far = addDays(from, direction * searchDays);
    if (Math.min(...residualsAt(far).map(Math.abs)) > presentationDegrees) {
      let inside = near;
      let outside = far;
      for (let index = 0; index < 45; index += 1) {
        const midpoint = new Date((inside.getTime() + outside.getTime()) / 2);
        if (Math.min(...residualsAt(midpoint).map(Math.abs)) <= presentationDegrees) {
          inside = midpoint;
        } else {
          outside = midpoint;
        }
      }
      return new Date((inside.getTime() + outside.getTime()) / 2);
    }
    if (searchDays === maxDays) return null;
    near = far;
  }
}

function stationFallsNearNatal(
  swe: SwissEphInstance,
  planetId: number,
  natalLongitude: number,
  start: Date,
  end: Date
) {
  const stepMs = 12 * 60 * 60_000;
  let previousDate = start;
  let previousSpeed = exactPlanetSpeed(swe, planetId, previousDate);
  for (let time = start.getTime() + stepMs; time <= end.getTime(); time += stepMs) {
    const currentDate = new Date(time);
    const currentSpeed = exactPlanetSpeed(swe, planetId, currentDate);
    if (previousSpeed === 0 || previousSpeed * currentSpeed < 0) {
      const station = refineStationEvent(swe, planetId, previousDate, currentDate);
      if (angularSeparation(exactPlanetLongitude(swe, planetId, station), natalLongitude) <= 1.5) return true;
    }
    previousDate = currentDate;
    previousSpeed = currentSpeed;
  }
  return false;
}

async function calculateNatalTransitTiming(
  transitingPlanet: string,
  natalLongitude: number,
  aroundDate: Date,
  options: NatalTransitTimingOptions
): Promise<NatalTransitTiming | null> {
  const swe = await getSwissEph(aroundDate);
  // The South Node is exactly opposite the true North Node. Rotate the
  // fixed target, retaining the requested aspect and the same physical motion.
  const planetId = skyPointPlanetId(swe, transitingPlanet === "South Node" ? "North Node" : transitingPlanet);
  if (planetId === null) return null;
  if (transitingPlanet === "South Node") natalLongitude = normalizeDegrees(natalLongitude + 180);
  const targetDegrees = options.aspectDegrees ?? 0;
  const presentationDegrees = options.presentationDegrees ?? 1.5;
  const residualsAt = (date: Date) => fixedNatalResidualsAt(swe, planetId, natalLongitude, date, targetDegrees);
  const speed = Math.max(0.002, Math.abs(exactPlanetSpeed(swe, planetId, aroundDate)));
  const slowSeriesFloorDays = ["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Chiron"].includes(transitingPlanet)
    ? 400
    : 10;
  const series = aspectPassSeriesTiming({
    residualsAt,
    motionIsRetrogradeAt: (date) => exactPlanetSpeed(swe, planetId, date) < 0,
    reference: aroundDate,
    presentationDegrees,
    relativeSpeed: speed,
    fastestSpeed: speed,
    maxBoundaryCapDays: 1800,
    allowUnperfectedWindow: true,
    seriesFloorDays: slowSeriesFloorDays,
    horizonMinDays: 120,
    horizonMaxDays: 2200
  });
  if (!series) return null;
  const { currentStart, currentEnd, engagementEnd, engagementPasses, engagementStart, group, passIndex, phase } = series;
  return {
    group,
    phase,
    currentStart: currentStart.toISOString(),
    currentEnd: currentEnd.toISOString(),
    engagementStart: engagementStart.toISOString(),
    engagementEnd: engagementEnd.toISOString(),
    timeZone: options.timeZone,
    passIndex: passIndex + 1,
    exactPasses: engagementPasses.map((pass) => ({
      exactAt: pass.toISOString(),
      firstMotion: exactPlanetSpeed(swe, planetId, pass) < 0 ? "retrograde" : "direct",
      secondMotion: "fixed"
    })),
    stationNearNatal: stationFallsNearNatal(swe, planetId, natalLongitude, engagementStart, engagementEnd)
  };
}

/** Memoized fixed-natal counterpart to skyAspectTimingFor. */
export function natalTransitTimingFor(
  transitingPlanet: string,
  natalLongitude: number,
  aroundDateInput: Date | string,
  options: NatalTransitTimingOptions = {}
) {
  const aroundDate = aroundDateInput instanceof Date ? aroundDateInput : new Date(aroundDateInput);
  if (!Number.isFinite(natalLongitude) || Number.isNaN(aroundDate.getTime())) return Promise.resolve(null);
  const day = aroundDate.toISOString();
  const key = [transitingPlanet, normalizeDegrees(natalLongitude).toFixed(4), day, options.aspectDegrees ?? 0, options.presentationDegrees ?? 1.5, options.timeZone ?? ""].join("|");
  const cached = natalTransitTimingCache.get(key);
  if (cached) return cached;
  const pending = calculateNatalTransitTiming(transitingPlanet, normalizeDegrees(natalLongitude), aroundDate, options);
  natalTransitTimingCache.set(key, pending);
  void pending.catch(() => {
    if (natalTransitTimingCache.get(key) === pending) natalTransitTimingCache.delete(key);
  });
  return pending;
}

/** Personal daily events are searched across the whole local date, independently
 * of the noon-orb inventory. This retains an early/late Moon contact even when
 * it has already left (or has not yet entered) the noon display orb. */
export async function natalDailyTransitPeaksFor(
  transitingPlanets: string[],
  natalTargets: Array<{ planet: string; longitude: number }>,
  referenceAt: string,
  timeZone: string
): Promise<PersonalDailyPeak[]> {
  const reference = new Date(referenceAt);
  const { dateKey, start, end, recentStart } = personalDayBounds(reference, timeZone);
  const swe = await getSwissEph(reference);
  const result: PersonalDailyPeak[] = [];
  for (const planet of transitingPlanets) {
    const planetId = skyPointPlanetId(swe, planet === "South Node" ? "North Node" : planet);
    if (planetId === null) continue;
    // Each sample is shared by every natal target/aspect for this body.
    const longitudes = new Map<number, number>();
    const longitudeAt = (date: Date) => {
      const time = date.getTime();
      if (!longitudes.has(time)) longitudes.set(time, exactPlanetLongitude(swe, planetId, date));
      return longitudes.get(time)!;
    };
    const signedSpeed = exactPlanetSpeed(swe, planetId, reference);
    const speed = Math.abs(signedSpeed);
    for (const target of natalTargets) {
      if (!Number.isFinite(target.longitude)) continue;
      const natalLongitude = normalizeDegrees(target.longitude + (planet === "South Node" ? 180 : 0));
      for (const aspect of transitAspectDefinitions) {
        if (/lilith/i.test(target.planet) && ![0, 60, 120, 180].includes(aspect.exact)) continue;
        const residualsAt = (date: Date) => {
          const directed = shortestAngleDistance(longitudeAt(date) - natalLongitude);
          return aspect.exact === 0 || aspect.exact === 180
            ? [shortestAngleDistance(directed - aspect.exact)]
            : [shortestAngleDistance(directed - aspect.exact), shortestAngleDistance(directed + aspect.exact)];
        };
        const orbAt = (date: Date) => Math.min(...residualsAt(date).map(Math.abs));
        const orbDegrees = orbAt(reference);
        const dailyPasses = scanResidualPasses(residualsAt, start, end, 1 / 8)
          .filter(date => date >= start && date < end);
        if (!dailyPasses.length && orbDegrees > PERSONAL_DAILY_ORB) continue;
        const closestResidual = residualsAt(reference).sort((a, b) => Math.abs(a) - Math.abs(b))[0];
        const change = closestResidual * signedSpeed;
        const direction = Math.abs(signedSpeed) < 1e-8 ? "stationary" : change < 0 ? "applying" : "separating";
        // Only search the current tight contact for the nearest pass. A future
        // retrograde return after leaving orb cannot make a separating contact
        // appear to be applying or keep it in the daily list for months.
        const step = Math.max(1 / 24, Math.min(1, 0.25 / Math.max(speed, 0.002)));
        const contactStart = orbDegrees <= PERSONAL_DAILY_ORB
          ? findResidualBoundary(residualsAt, PERSONAL_DAILY_ORB, reference, -1, step, 400) : start;
        const contactEnd = orbDegrees <= PERSONAL_DAILY_ORB
          ? findResidualBoundary(residualsAt, PERSONAL_DAILY_ORB, reference, 1, step, 400) : end;
        // Unobserved boundaries only limit this internal exact-root search;
        // they must never become published contact dates.
        const passes = scanResidualPasses(residualsAt,
          new Date(Math.max(contactStart?.getTime() ?? recentStart.getTime(), recentStart.getTime())),
          contactEnd ?? addDays(reference, 400), step);
        const allPasses = [...passes, ...dailyPasses].sort((a, b) => a.getTime() - b.getTime());
        result.push({
          id: personalTransitId(planet, aspect.type, target.planet), referenceAt, dateKey, timeZone,
          orbDegrees, direction, exactToday: dailyPasses.map(date => date.toISOString()),
          ...(dailyPasses.length ? { exactPosition: {
            sign: signForLongitude(longitudeAt(dailyPasses[0]) + (planet === "South Node" ? 180 : 0)).sign,
            motion: exactPlanetSpeed(swe, planetId, dailyPasses[0]) < 0 ? "retrograde" as const : "direct" as const
          } } : {}),
          previousExactAt: allPasses.filter(date => date <= reference).at(-1)?.toISOString() ?? null,
          nextExactAt: allPasses.find(date => date > reference)?.toISOString() ?? null
        });
      }
    }
  }
  return result;
}

function skyAspectPresentationOrb(aspect: SkyAspectRecord) {
  const points = new Set([aspect.from, aspect.to]);
  if (points.has("Moon")) return 6;
  if (["Sun", "Mercury", "Venus", "Mars"].some((point) => points.has(point))) return 3;
  return 1.5;
}

function directedAspectResidualsAt(
  swe: SwissEphInstance,
  firstPlanetId: number,
  secondPlanetId: number,
  date: Date,
  targetDegrees: number,
  longitudeAt = exactPlanetLongitude
) {
  const directed = shortestAngleDistance(
    longitudeAt(swe, firstPlanetId, date) - longitudeAt(swe, secondPlanetId, date)
  );
  const residuals = [shortestAngleDistance(directed - targetDegrees)];
  if (targetDegrees !== 0 && targetDegrees !== 180) {
    residuals.push(shortestAngleDistance(directed + targetDegrees));
  }
  return residuals;
}

function scanExactAspectPasses(
  swe: SwissEphInstance,
  firstPlanetId: number,
  secondPlanetId: number,
  targetDegrees: number,
  start: Date,
  end: Date,
  stepDays: number,
  branchFilter: number | null = null,
  longitudeAt = exactPlanetLongitude
) {
  return scanResidualPasses(
    (date) => directedAspectResidualsAt(swe, firstPlanetId, secondPlanetId, date, targetDegrees, longitudeAt),
    start,
    end,
    stepDays,
    branchFilter
  );
}

function findLastExactAspectPass(
  swe: SwissEphInstance,
  firstPlanetId: number,
  secondPlanetId: number,
  targetDegrees: number,
  start: Date,
  end: Date,
  stepDays: number,
  branchFilter: number
) {
  return scanLastResidualPass(
    date => directedAspectResidualsAt(swe, firstPlanetId, secondPlanetId, date, targetDegrees),
    start, end, stepDays, branchFilter
  );
}

function directedAspectBranchAt(
  swe: SwissEphInstance,
  firstPlanetId: number,
  secondPlanetId: number,
  targetDegrees: number,
  date: Date
) {
  const residuals = directedAspectResidualsAt(swe, firstPlanetId, secondPlanetId, date, targetDegrees);
  return residuals.reduce((best, residual, index) => (
    Math.abs(residual) < Math.abs(residuals[best]) ? index : best
  ), 0);
}

function findAspectBoundary(
  swe: SwissEphInstance,
  firstPlanetId: number,
  secondPlanetId: number,
  targetDegrees: number,
  presentationDegrees: number,
  from: Date,
  direction: -1 | 1,
  stepDays: number,
  maxDays: number
) {
  return findResidualBoundary(
    (date) => directedAspectResidualsAt(swe, firstPlanetId, secondPlanetId, date, targetDegrees),
    presentationDegrees,
    from,
    direction,
    stepDays,
    maxDays
  );
}

function clusterAspectPasses(passes: Date[], maxGapDays: number) {
  const clusters: Date[][] = [];
  for (const pass of passes) {
    const current = clusters.at(-1);
    if (!current || pass.getTime() - current.at(-1)!.getTime() > maxGapDays * 86_400_000) {
      clusters.push([pass]);
    } else {
      current.push(pass);
    }
  }
  return clusters;
}

function aspectPassSeriesTiming({
  residualsAt,
  motionIsRetrogradeAt,
  reference,
  presentationDegrees,
  relativeSpeed,
  fastestSpeed,
  maxBoundaryCapDays,
  seriesFloorDays = 10,
  horizonMinDays = 60,
  horizonMaxDays = 5000,
  allowUnperfectedWindow = false
}: {
  residualsAt: AspectResidualsAt;
  motionIsRetrogradeAt: (date: Date) => boolean;
  reference: Date;
  presentationDegrees: number;
  relativeSpeed: number;
  fastestSpeed: number;
  maxBoundaryCapDays: number;
  seriesFloorDays?: number;
  horizonMinDays?: number;
  horizonMaxDays?: number;
  /** A natal contact can enter the orb and turn back without reaching exact. */
  allowUnperfectedWindow?: boolean;
}) {
  const orbAt = (date: Date) => Math.min(...residualsAt(date).map(Math.abs));
  if (allowUnperfectedWindow && !(orbAt(reference) <= presentationDegrees)) return null;
  const estimatedDurationDays = (presentationDegrees * 2) / relativeSpeed;
  const boundaryStepDays = Math.max(0.125, Math.min(5, presentationDegrees / (fastestSpeed * 4)));
  // Instantaneous speed can change near a station. Continue to the bounded
  // search limit instead of publishing the shorter speed estimate as an exit.
  const maxBoundaryDays = maxBoundaryCapDays;
  const currentStart = findResidualBoundary(residualsAt, presentationDegrees, reference, -1, boundaryStepDays, maxBoundaryDays);
  const currentEnd = findResidualBoundary(residualsAt, presentationDegrees, reference, 1, boundaryStepDays, maxBoundaryDays);
  if (!currentStart || !currentEnd) return null;
  // A search horizon is not an observed orb crossing. Never publish its cap as
  // the calculated start/end of a contact.
  const crossesBoundary = (date: Date, direction: number) =>
    orbAt(new Date(date.getTime() - direction * 1000)) <= presentationDegrees
    && orbAt(new Date(date.getTime() + direction * 1000)) >= presentationDegrees;
  if (!crossesBoundary(currentStart, -1) || !crossesBoundary(currentEnd, 1)) return null;
  const passStepDays = Math.max(1 / 24, Math.min(2, presentationDegrees / (fastestSpeed * 8)));
  const currentPasses = scanResidualPasses(residualsAt, currentStart, currentEnd, passStepDays);
  if (!currentPasses.length) {
    if (!allowUnperfectedWindow) return null;
    const durationDays = (currentEnd.getTime() - currentStart.getTime()) / 86_400_000;
    const group: SkyAspectTiming["group"] = durationDays <= 10 ? "this-week" : durationDays < 365 ? "this-season" : "undercurrent";
    const phase: SkyAspectTiming["phase"] = orbAt(addDays(reference, 1 / 24)) < orbAt(reference) ? "building" : "fading";
    const residuals = residualsAt(reference);
    const branch = residuals.reduce((best, residual, index) => Math.abs(residual) < Math.abs(residuals[best]) ? index : best, 0);
    return { branch, currentStart, currentEnd, engagementStart: currentStart, engagementEnd: currentEnd,
      engagementPasses: currentPasses, estimatedDurationDays, group, passIndex: -1, passStepDays, phase };
  }
  const passResiduals = residualsAt(currentPasses[0]);
  const branch = passResiduals.reduce((best, residual, index) => Math.abs(residual) < Math.abs(passResiduals[best]) ? index : best, 0);
  const currentDurationDays = Math.max(1, (currentEnd.getTime() - currentStart.getTime()) / 86_400_000);
  const maxSeriesGapDays = Math.max(seriesFloorDays, Math.min(550, currentDurationDays * 4));
  const horizonDays = Math.max(horizonMinDays, Math.min(horizonMaxDays, maxSeriesGapDays * 8));
  const allPasses = scanResidualPasses(residualsAt, addDays(reference, -horizonDays), addDays(reference, horizonDays), passStepDays, branch);
  const seedTimes = new Set(currentPasses.map((pass) => Math.round(pass.getTime() / 60_000)));
  const linkedPasses = clusterAspectPasses(allPasses, maxSeriesGapDays).find((cluster) => cluster.some((pass) => seedTimes.has(Math.round(pass.getTime() / 60_000)))) ?? currentPasses;
  const engagementPasses = linkedPasses.length > 1 && !linkedPasses.some(motionIsRetrogradeAt) ? currentPasses : linkedPasses;
  const engagementStart = findResidualBoundary(residualsAt, presentationDegrees, engagementPasses[0], -1, boundaryStepDays, maxBoundaryDays);
  const engagementEnd = findResidualBoundary(residualsAt, presentationDegrees, engagementPasses.at(-1)!, 1, boundaryStepDays, maxBoundaryDays);
  if (!engagementStart || !engagementEnd || !crossesBoundary(engagementStart, -1) || !crossesBoundary(engagementEnd, 1)) return null;
  const durationDays = Math.max(0, (engagementEnd.getTime() - engagementStart.getTime()) / 86_400_000);
  const group: SkyAspectTiming["group"] = durationDays <= 10 ? "this-week" : durationDays < 365 ? "this-season" : "undercurrent";
  const closestIndex = engagementPasses.reduce((best, pass, index) => Math.abs(pass.getTime() - reference.getTime()) < Math.abs(engagementPasses[best].getTime() - reference.getTime()) ? index : best, 0);
  const nextIndex = engagementPasses.findIndex((pass) => pass.getTime() > reference.getTime());
  const exact = Math.abs(engagementPasses[closestIndex].getTime() - reference.getTime()) <= 12 * 3_600_000;
  const phase: SkyAspectTiming["phase"] = exact ? "exact" : nextIndex >= 0 ? "building" : "fading";
  const passIndex = exact ? closestIndex : nextIndex >= 0 ? nextIndex : engagementPasses.length - 1;
  return { branch, currentStart, currentEnd, engagementEnd, engagementPasses, engagementStart, estimatedDurationDays, group, passIndex, passStepDays, phase };
}

function skyAspectTimingFor(
  swe: SwissEphInstance,
  aspect: SkyAspectRecord,
  positions: CalculatedPlanet[],
  reference: Date,
  timeZone?: string
): SkyAspectTiming | null {
  const firstPlanetId = skyPointPlanetId(swe, aspect.from);
  const secondPlanetId = skyPointPlanetId(swe, aspect.to);
  if (firstPlanetId === null || secondPlanetId === null || aspect.from === "South Node" || aspect.to === "South Node") return null;

  const targetDegrees = Number(aspect.exactAngle);
  if (!Number.isFinite(targetDegrees)) return null;
  const firstPosition = positions.find((position) => position.planet === aspect.from);
  const secondPosition = positions.find((position) => position.planet === aspect.to);
  if (!firstPosition || !secondPosition) return null;

  const relativeSpeed = Math.max(0.002, Math.abs(firstPosition.speed - secondPosition.speed));
  const fastestSpeed = Math.max(0.02, Math.abs(firstPosition.speed), Math.abs(secondPosition.speed));
  const presentationDegrees = skyAspectPresentationOrb(aspect);
  const residualsAt = (date: Date) => directedAspectResidualsAt(swe, firstPlanetId, secondPlanetId, date, targetDegrees);
  const series = aspectPassSeriesTiming({
    residualsAt,
    motionIsRetrogradeAt: (date) => exactPlanetSpeed(swe, firstPlanetId, date) < 0 || exactPlanetSpeed(swe, secondPlanetId, date) < 0,
    reference,
    presentationDegrees,
    relativeSpeed,
    fastestSpeed,
    maxBoundaryCapDays: 5500
  });
  if (!series) return null;
  const {
    branch: engagementBranch,
    engagementEnd,
    engagementPasses,
    engagementStart,
    estimatedDurationDays,
    group,
    passIndex,
    passStepDays: passScanStepDays,
    phase
  } = series;

  let cycleLocation: SkyAspectTiming["cycleLocation"] = null;
  const hasNode = aspect.from.includes("Node") || aspect.to.includes("Node");
  if (group === "undercurrent" && !hasNode) {
    const cycleStepDays = Math.max(5, Math.min(30, estimatedDurationDays / 20));
    const searchDays = 220 * 365.2425;
    try {
      const previous = findLastExactAspectPass(swe, firstPlanetId, secondPlanetId, targetDegrees, addDays(engagementStart, -searchDays), addDays(engagementStart, -1), cycleStepDays, engagementBranch);
      const next = scanExactAspectPasses(swe, firstPlanetId, secondPlanetId, targetDegrees, addDays(engagementEnd, 1), addDays(engagementEnd, searchDays), cycleStepDays, engagementBranch)[0] ?? null;
      const currentYear = engagementPasses[passIndex].getFullYear();
      cycleLocation = {
        previousYear: previous?.getFullYear() ?? null,
        nextYear: next?.getFullYear() ?? null,
        cycleYears: aspect.type === "conjunction" && previous ? Math.max(1, currentYear - previous.getFullYear()) : null,
        ambiguous: false
      };
    } catch {
      cycleLocation = {
        previousYear: null,
        nextYear: null,
        cycleYears: null,
        ambiguous: true
      };
    }
  }

  return {
    group,
    phase,
    engagementStart: engagementStart.toISOString(),
    engagementEnd: engagementEnd.toISOString(),
    timeZone,
    buildsAllWeek: group === "this-week" && phase === "building" && engagementPasses[passIndex].getTime() - reference.getTime() >= 5 * 86_400_000,
    passIndex: passIndex + 1,
    exactPasses: engagementPasses.map((pass) => ({
      exactAt: pass.toISOString(),
      firstMotion: exactPlanetSpeed(swe, firstPlanetId, pass) < 0 ? "retrograde" : "direct",
      secondMotion: exactPlanetSpeed(swe, secondPlanetId, pass) < 0 ? "retrograde" : "direct"
    })),
    cycleLocation,
    relation: null
  };
}

function addSkyAspectRelations(aspects: SkyAspectRecord[]) {
  const undercurrents = aspects.filter((aspect) => aspect.timing?.group === "undercurrent");
  return aspects.map((aspect) => {
    if (aspect.timing?.group !== "this-week") return aspect;
    const engagementStart = new Date(aspect.timing.engagementStart).getTime();
    const engagementEnd = new Date(aspect.timing.engagementEnd).getTime();
    if (!Number.isFinite(engagementStart) || !Number.isFinite(engagementEnd)) return aspect;
    const relation = undercurrents.find((undercurrent) => {
      const pair = new Set([undercurrent.from, undercurrent.to]);
      const sharesExactlyOnePlanet = pair.has(aspect.from) !== pair.has(aspect.to);
      const exactDuringFastEngagement = undercurrent.timing?.exactPasses.some((pass) => {
        const exactAt = new Date(pass.exactAt).getTime();
        return Number.isFinite(exactAt) && exactAt >= engagementStart && exactAt <= engagementEnd;
      });
      return sharesExactlyOnePlanet && exactDuringFastEngagement;
    });
    if (!relation || !aspect.timing) return aspect;
    const undercurrentPair = new Set([relation.from, relation.to]);
    const fastPlanet = undercurrentPair.has(aspect.from) ? aspect.to : aspect.from;
    return {
      ...aspect,
      timing: {
        ...aspect.timing,
        relation: {
          fastPlanet,
          undercurrentA: relation.from,
          undercurrentB: relation.to
        }
      }
    };
  });
}

function enrichSkyAspectTiming(
  swe: SwissEphInstance,
  aspects: SkyAspectRecord[],
  positions: CalculatedPlanet[],
  reference: Date,
  timeZone?: string
) {
  return addSkyAspectRelations(aspects.map((aspect) => {
    const timing = withinCoverage(() => skyAspectTimingFor(swe, aspect, positions, reference, timeZone));
    if (!timing) return aspect;
    const exactAt = timing.exactPasses[Math.max(0, timing.passIndex - 1)]?.exactAt ?? null;
    return {
      ...aspect,
      exactAt,
      series: timing.exactPasses.length > 1 ? {
        index: timing.passIndex,
        count: timing.exactPasses.length,
        throughLabel: timing.engagementEnd
      } : null,
      timing
    };
  }));
}

function findSkyAspects(
  swe: SwissEphInstance,
  start: Date,
  end: Date,
  timeZone: string
): LunarCalendarEvent[] {
  const distanceAt = aspectCrossingDistanceAt;
  const calendarPlanets = skyPointBodies(swe);
  const events: LunarCalendarEvent[] = [];
  const stepMs = 12 * 60 * 60_000;

  calendarPlanets.forEach(([firstPlanet, firstGlyph, firstPlanetId], firstIndex) => {
    calendarPlanets.slice(firstIndex + 1).forEach(([secondPlanet, secondGlyph, secondPlanetId]) => {

      calendarAspectDefinitions.forEach(([aspect, degrees]) => {
        let previousDate = start;
        let previousDistance = distanceAt(swe, firstPlanetId, secondPlanetId, previousDate, degrees);

        for (let time = start.getTime() + stepMs; time <= end.getTime(); time += stepMs) {
          const currentDate = new Date(time);
          const currentDistance = distanceAt(swe, firstPlanetId, secondPlanetId, currentDate, degrees);

          if (previousDistance === 0 || previousDistance * currentDistance < 0 && Math.abs(currentDistance - previousDistance) < 180) {
            const occursAt = refineAspectEvent(swe, firstPlanetId, secondPlanetId, degrees, previousDate, currentDate);
            const dateKey = localDateKey(occursAt, timeZone);
            const title = `${firstPlanet} ${aspect} ${secondPlanet}`;

            if (!events.some((event) => event.title === title && Math.abs(new Date(event.startsAt).getTime() - occursAt.getTime()) < 3 * 60 * 60_000)) {
              events.push({
                id: `aspect-${firstPlanet}-${aspect}-${secondPlanet}-${occursAt.toISOString()}`.toLowerCase().replace(/\s+/g, "-"),
                type: "aspect",
                title,
                startsAt: occursAt.toISOString(),
                dateKey,
                glyph: `${firstGlyph}${secondGlyph}`,
                primary: !firstPlanet.includes("Moon") && !secondPlanet.includes("Moon"),
                planets: [firstPlanet, secondPlanet],
                aspect,
                // Each body's sign at exactness, so the collective write-up can read
                // "Neptune in Aries is sextile Pluto in Aquarius" (aSign/bSign).
                fromSign: exactPlanetSign(swe, firstPlanetId, occursAt),
                toSign: exactPlanetSign(swe, secondPlanetId, occursAt),
                fromMotion: exactPlanetSpeed(swe, firstPlanetId, occursAt) < 0 ? "retrograde" : "direct",
                toMotion: exactPlanetSpeed(swe, secondPlanetId, occursAt) < 0 ? "retrograde" : "direct"
              });
            }
          }

          previousDate = currentDate;
          previousDistance = currentDistance;
        }
      });
    });
  });

  return events;
}

function activeSkyAspectsForDay(swe: SwissEphInstance, date: Date): LunarCalendarActiveAspect[] {
  const calendarPlanets = skyPointBodies(swe).slice(0, 10);
  const comparisonDate = new Date(date.getTime() + 60 * 60_000);
  const activeAspects: LunarCalendarActiveAspect[] = [];

  calendarPlanets.forEach(([firstPlanet, , firstPlanetId], firstIndex) => {
    calendarPlanets.slice(firstIndex + 1).forEach(([secondPlanet, , secondPlanetId]) => {

      calendarAspectDefinitions.forEach(([aspectType, degrees]) => {
        const currentDistance = aspectDistanceAt(swe, firstPlanetId, secondPlanetId, date, degrees);
        const orb = Math.abs(currentDistance);

        if (orb > 5) {
          return;
        }

        const nextDistance = aspectDistanceAt(swe, firstPlanetId, secondPlanetId, comparisonDate, degrees);

        activeAspects.push({
          planetA: firstPlanet,
          aspectType,
          planetB: secondPlanet,
          orb: Number(orb.toFixed(2)),
          applying: Math.abs(nextDistance) < orb
        });
      });
    });
  });

  return activeAspects.sort((first, second) => first.orb - second.orb);
}

const lunarCalendarMonthCache = new Map<string, Promise<LunarCalendarMonth>>();
const maxLunarCalendarMonthCacheEntries = 12;
const lunarCalendarRangeEventsCache = new Map<string, Promise<LunarCalendarEvent[]>>();
const maxLunarCalendarRangeEventsCacheEntries = 24;

function lunarCalendarMonthCacheKey(
  location: LocationInput,
  month: Date,
  detail: LunarCalendarDetailLevel,
  range = "month"
) {
  return [
    range,
    detail,
    month.getFullYear(),
    month.getMonth(),
    month.getDate(),
    location.latitude.toFixed(4),
    location.longitude.toFixed(4),
    location.timeZone || "UTC"
  ].join("|");
}

function weekGridRange(anchor: Date, timeZone: string) {
  const localParts = localDateParts(anchor, timeZone);
  const localMidnight = zonedDateTimeToUtc(timeZone, localParts.year, localParts.month, localParts.day);
  const weekday = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short"
  }).format(localMidnight);
  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekday);
  const daysSinceSunday = Math.max(0, weekdayIndex);
  const gridStart = zonedDateTimeToUtc(timeZone, localParts.year, localParts.month, localParts.day - daysSinceSunday);
  const gridEnd = shiftLocalCalendarDay(gridStart, 7, timeZone);

  return { gridStart, gridEnd };
}

/** A void interval runs from the last Sun-through-Pluto major lunar aspect
 * to the next sign ingress. With no such contact, it runs for the whole sign. */
function calendarMoonVoidEvents(ingresses: LunarCalendarEvent[], aspects: LunarCalendarEvent[], timeZone: string) {
  const signs = ingresses.filter(event => event.type === "ingress" && event.planet === "Moon")
    .sort((first, second) => first.startsAt.localeCompare(second.startsAt));
  const eligibleBodies = new Set<string>(planets.slice(0, 10).map(([name]) => name));
  const contacts = aspects.filter(event => event.planets?.includes("Moon")
    && event.planets.every(planet => eligibleBodies.has(planet)))
    .sort((first, second) => second.startsAt.localeCompare(first.startsAt));
  return signs.slice(1).map((next, index): LunarCalendarEvent & { endsAt: string } => {
    const first = signs[index];
    const last = contacts.find(contact => contact.startsAt >= first.startsAt && contact.startsAt < next.startsAt);
    const start = last?.startsAt ?? first.startsAt;
    return {
      id: `void-${next.startsAt}`, type: "void", title: "Moon void of course",
      startsAt: start, endsAt: next.startsAt, dateKey: localDateKey(new Date(start), timeZone),
      glyph: "VOC", primary: false, planet: "Moon", sign: first.toSign,
      fromSign: first.toSign, toSign: next.toSign
    };
  });
}

/** Shared event scan: preserve the standard event window and ordering. */
function lunarCalendarEvents(
  swe: SwissEphInstance, gridStart: Date, gridEnd: Date, displayStart: Date,
  timeZone: string, cycleEvents: LunarCalendarEvent[], includeVoidOfCourse = false
): LunarCalendarEvent[] {
  const eventPaddingMs = 2 * 86_400_000;
  const eventStart = new Date(gridStart.getTime() - eventPaddingMs);
  const eventEnd = new Date(gridEnd.getTime() + eventPaddingMs);
  const aspects = findSkyAspects(swe,
    includeVoidOfCourse ? new Date(gridStart.getTime() - 4 * 86_400_000) : eventStart,
    includeVoidOfCourse ? new Date(gridEnd.getTime() + 4 * 86_400_000) : eventEnd, timeZone);
  const events = [
    ...findLunations(swe, eventStart, eventEnd, timeZone),
    ...cycleEvents.filter((event) => event.type === "ingress" && event.planet === "Moon"
      && Date.parse(event.startsAt) >= eventStart.getTime()
      && Date.parse(event.startsAt) < eventEnd.getTime()),
    ...findIngresses(swe, eventStart, eventEnd, timeZone),
    ...findStations(swe, eventStart, eventEnd, timeZone),
    ...findActiveRetrogrades(swe, displayStart, gridEnd, timeZone),
    ...aspects.filter(event => !includeVoidOfCourse || event.startsAt >= eventStart.toISOString() && event.startsAt <= eventEnd.toISOString())
  ].sort((first, second) => new Date(first.startsAt).getTime() - new Date(second.startsAt).getTime());
  const annotated = withLunationAspectKeys(swe, events);
  return includeVoidOfCourse ? [...annotated, ...calendarMoonVoidEvents(cycleEvents, aspects, timeZone)] : annotated;
}

function withLunationAspectKeys(swe: SwissEphInstance, events: LunarCalendarEvent[]) {
  const eventPaddingMs = 2 * 86_400_000;
  for (const lunar of events.filter(event => event.type === 'lunation' && event.primary)) {
    const instant = new Date(lunar.startsAt);
    const active = activeSkyAspectsForDay(swe, instant);
    for (const contact of active.filter(contact => contact.planetA === 'Moon' || contact.planetB === 'Moon')) {
      const distance = (event: LunarCalendarEvent) => Math.abs(Date.parse(event.startsAt) - +instant);
      const event = events.filter(event => event.type === 'aspect' && event.aspect === contact.aspectType
        && event.planets?.[0] === contact.planetA && event.planets?.[1] === contact.planetB)
        .sort((a, b) => distance(a) - distance(b))[0];
      // Keep the physical contact across civil-day boundaries, without borrowing
      // another month's occurrence when this padded feed lacks the nearest one.
      if (!event?.planets || distance(event) > eventPaddingMs) continue;
      const [first, second] = event.planets;
      const firstId = planets.findIndex(([name]) => name === first);
      const secondId = planets.findIndex(([name]) => name === second);
      // The first ten entries share Swiss's Sun-through-Pluto numbering.
      if (firstId < 0 || firstId > 9 || secondId < 0 || secondId > 9) continue;
      event.lunationAspectKey = skyLunationAspectKey(lunar, { from:first, to:second, type:event.aspect!,
        fromSign:exactPlanetSign(swe, firstId, instant), toSign:exactPlanetSign(swe, secondId, instant) }) ?? undefined;
    }
  }
  return events;
}

/** Sky needs the selected day's exact week-feed events, without seven days of
 * Moon status, void-of-course, active-aspect and season-arc presentation facts. */
const skyWeekEventsCache = new Map<string, Promise<LunarCalendarEvent[]>>();
export async function getLunarCalendarDayEvents(location: LocationInput, anchor: Date): Promise<LunarCalendarEvent[]> {
  const timeZone = location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const { gridStart, gridEnd } = weekGridRange(anchor, timeZone);
  // These geocentric events depend on the exact week boundaries and zone, not
  // the request time within that week. No placement snapshot is cached here.
  const key = `${timeZone}|${gridStart.toISOString()}|${gridEnd.toISOString()}`;
  let pending = skyWeekEventsCache.get(key);
  if (!pending) {
    pending = getSwissEph(gridStart, gridEnd).then(swe => {
      const moonIngresses = findMoonIngresses(swe,
        new Date(gridStart.getTime() - 5 * 86_400_000),
        new Date(gridEnd.getTime() + 5 * 86_400_000), timeZone);
      return lunarCalendarEvents(swe, gridStart, gridEnd, gridStart, timeZone, moonIngresses);
    });
    skyWeekEventsCache.set(key, pending);
    const request = pending;
    void request.catch(() => { if (skyWeekEventsCache.get(key) === request) skyWeekEventsCache.delete(key); });
    if (skyWeekEventsCache.size > 12) skyWeekEventsCache.delete(skyWeekEventsCache.keys().next().value!);
  }
  const dayKey = localDateKey(anchor, timeZone);
  return (await pending).filter(event => event.dateKey === dayKey);
}

export type CalendarSkyEventSnapshot = {
  event: LunarCalendarEvent;
  sky: SkySnapshot;
  eventPosition?: PlanetPosition;
};

/** Reconstruct dated article facts from the same Calendar engine on reload. */
export async function getCalendarSkyEventSnapshot(location: LocationInput, route: string): Promise<CalendarSkyEventSnapshot | null> {
  const identity = parseCalendarSkyEventRoute(route);
  if (!identity) return null;
  const candidates = [...await getLunarCalendarDayEvents(location, identity.date)];
  // Re-evaluate adjacent local days only when a legacy link could straddle midnight.
  const zone = location.timeZone || "UTC";
  if ((identity.type === "station" && identity.variant !== "retrograde-passage") || identity.type === "ingress") {
    const windowMs = calendarRouteWindow(identity);
    for (const offset of [-windowMs, windowMs]) {
      const nearby = new Date(+identity.date + offset);
      if (localDateKey(nearby, zone) !== localDateKey(identity.date, zone)) {
        candidates.push(...await getLunarCalendarDayEvents(location, nearby));
      }
    }
  }
  const matches = candidates.filter(event => calendarSkyEventMatches(identity.variant === "retrograde-passage" && event.phase === "retrograde-passage"
      // An ongoing entry belongs to the requested local civil day. Its midnight
      // changes with the selected zone; exact physical events retain their instant.
      ? { ...identity, date: new Date(event.startsAt) } : identity, event));
  if (matches.length !== 1) return null;
  const event = matches[0];
  const instant = event.phase === "retrograde-passage"
    ? localNoon(new Date(event.startsAt), location.timeZone || "UTC") : new Date(event.startsAt);
  const sign = event.toSign ?? event.sign;
  const placement = event.planet && event.planet !== "Moon"
    && !(event.planet === "Lilith" && /^station-/u.test(event.phase ?? ""));
  const sky = placement && sign
    ? await getSkyPlacementSnapshot(location, event.planet!, sign, instant, true, "placement")
    : await getAstrodienstSky(location, instant, { includeTransitWindows: event.type === "lunation", transitWindowPlanets: [], includeDailyEvents: false });
  const position = sky.positions.find(value => value.planet === event.planet);
  if (!position) return { event, sky };
  if (sign && position.sign !== sign) throw new Error("Calendar article placement does not match its calculated event.");
  let eventPosition = { ...position };
  if (event.direction === "retrograde" && event.planet !== "Lilith") {
    if (event.phase === "station-retrograde" || event.type === "ingress") {
      const swe = await getSwissEph(instant);
      const planetId = skyPointPlanetId(swe, event.planet!);
      if (planetId === null) throw new Error("Unsupported Calendar station point.");
      // Station direction is calculated just after the zero-speed instant.
      // Use that same side to obtain its cycle, retaining event-time positions.
      const cycle = retrogradeCycleFactsFor(swe, event.planet!, planetId,
        event.phase === "station-retrograde" ? addDays(instant, 1) : instant, event.direction);
      if (!cycle.retrogradeStart || !cycle.retrogradeEnd
        || event.phase === "station-retrograde" && Math.abs(Date.parse(cycle.retrogradeStart) - +instant) > 2000) {
        throw new Error("The dated Calendar station cycle is unavailable.");
      }
      eventPosition = { ...eventPosition, retrogradeStart: cycle.retrogradeStart, retrogradeEnd: cycle.retrogradeEnd,
        retrogradeWindowSource: cycle.retrogradeWindowSource, retrogradePhase: cycle.retrogradePhase,
        retrogradeShadowStart: cycle.retrogradeShadowStart, retrogradeShadowEnd: cycle.retrogradeShadowEnd };
      if (sky.placementAspectFacts) sky.placementAspectFacts = { ...sky.placementAspectFacts,
        retrogradeStart: cycle.retrogradeStart, retrogradeEnd: cycle.retrogradeEnd,
        retrograde: rankPlacementEvents(findSkyPlacementResidencyAspects(swe, new Date(cycle.retrogradeStart),
          new Date(cycle.retrogradeEnd), location.timeZone || "UTC", event.planet!), event.planet!) };
    }
  }
  if (event.type === "station") {
    eventPosition = { ...eventPosition, motion: event.direction ?? position.motion,
      retrogradeStart: event.retrogradeStart ?? eventPosition.retrogradeStart,
      retrogradeEnd: event.retrogradeEnd ?? eventPosition.retrogradeEnd,
      cazimi: event.cazimi ?? eventPosition.cazimi, cazimiOrb: event.cazimiOrb ?? eventPosition.cazimiOrb };
  }
  return { event, sky, eventPosition };
}

function buildLunarCalendarRange(
  swe: SwissEphInstance,
  location: LocationInput,
  monthAnchor: Date,
  gridStart: Date,
  gridEnd: Date,
  dayCount: number,
  timeZone: string,
  detail: LunarCalendarDetailLevel
): LunarCalendarMonth {
  // A visible week/month can sit entirely inside one Sun season. Carry its
  // bounding ingresses as calculation context, independently of visible events.
  // Forty days on each side spans a complete solar sign passage in every season.
  const seasonIngresses = findIngresses(swe,
    new Date(gridStart.getTime() - 40 * 86_400_000),
    new Date(gridEnd.getTime() + 40 * 86_400_000), timeZone, "Sun");
  const cycleStart = new Date(gridStart.getTime() - 5 * 86_400_000);
  const cycleEnd = new Date(gridEnd.getTime() + 5 * 86_400_000);
  const cycleEvents = detail === "full"
    ? [
      // Lunar day numbering and context need the surrounding cycle even when
      // the new or full moon falls well outside the visible calendar week.
      ...findLunations(swe, new Date(gridStart.getTime() - 32 * 86_400_000),
        new Date(gridEnd.getTime() + 32 * 86_400_000), timeZone),
      ...findMoonIngresses(swe, cycleStart, cycleEnd, timeZone),
      ...seasonIngresses
    ].sort((first, second) => first.startsAt.localeCompare(second.startsAt))
    : [];
  const exactEvents = detail === "full"
    ? lunarCalendarEvents(swe, gridStart, gridEnd,
      dayCount === 7 ? gridStart : zonedDateTimeToUtc(timeZone, monthAnchor.getFullYear(), monthAnchor.getMonth() + 1, 1),
      timeZone, cycleEvents, true)
    : [];
  const events = exactEvents.filter(event => event.type !== "void");
  const voidEvents = exactEvents.filter(event => event.type === "void");
  const eventsByDateKey = events.reduce((groupedEvents, event) => {
    const groupedDayEvents = groupedEvents.get(event.dateKey);

    if (groupedDayEvents) {
      groupedDayEvents.push(event);
    } else {
      groupedEvents.set(event.dateKey, [event]);
    }

    return groupedEvents;
  }, new Map<string, LunarCalendarEvent[]>());
  const days = Array.from({ length: dayCount }, (_, index) => {
    const dayStart = shiftLocalCalendarDay(gridStart, index, timeZone);
    const dateKey = localDateKey(dayStart, timeZone);
    const noon = localNoon(dayStart, timeZone);
    const moonLongitude = exactPlanetLongitude(swe, swe.SE_MOON, noon);
    const moonSign = signForLongitude(moonLongitude);
    const sunLongitude = exactPlanetLongitude(swe, swe.SE_SUN, noon);
    const phaseAngle = normalizeDegrees(moonLongitude - sunLongitude);
    const dayEnd = shiftLocalCalendarDay(dayStart, 1, timeZone);
    const voidOfCoursePeriods = voidEvents.flatMap(event => {
      const from = new Date(event.startsAt);
      const until = event.endsAt ? new Date(event.endsAt) : null;
      if (!until || from >= dayEnd || until <= dayStart) return [];
      return [{
        eventId: event.id, startsAt: event.startsAt, until: event.endsAt, nextSign: event.toSign, sign: event.fromSign,
        durationLabel: compactCalendarVoidLabel(compactHoursRemaining(from, until)),
        remainingLabel: compactCalendarVoidLabel(compactHoursRemaining(new Date(Math.max(+from, +dayStart)), until))
      }];
    });
    const localParts = localDateParts(dayStart, timeZone);

    return {
      date: dayStart.toISOString(),
      dateKey,
      inMonth: localParts.month === monthAnchor.getMonth() + 1 && localParts.year === monthAnchor.getFullYear(),
      moonSign: moonSign.sign,
      moonSignGlyph: moonSign.signGlyph,
      moonPhase: moonPhaseName(sunLongitude, moonLongitude),
      illumination: illuminationFromPhaseAngle(phaseAngle),
      voidOfCourse: voidOfCoursePeriods[0] ?? null,
      ...(detail === "full" ? { voidOfCoursePeriods } : {}),
      activeAspects: detail === "full" ? activeSkyAspectsForDay(swe, noon) : [],
      events: eventsByDateKey.get(dateKey) ?? []
    };
  });

  return {
    month: monthAnchor.toISOString(),
    timeZone,
    location,
    days,
    events: [
      ...events.filter((event) => event.planet !== "Sun" || event.type !== "ingress")
        .filter((event) => days.some((day) => day.dateKey === event.dateKey)),
      ...seasonIngresses
    ].sort((first, second) => first.startsAt.localeCompare(second.startsAt)),
    cycleEvents
  };
}

async function calculateLunarCalendarMonth(
  location: LocationInput = defaultLocation,
  month: Date = new Date(),
  options: LunarCalendarMonthOptions = {}
): Promise<LunarCalendarMonth> {
  const swe = await getSwissEph(month);
  const detail = options.detail ?? "full";
  const timeZone = location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const parts = localDateParts(month, location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const monthAnchor = new Date(parts.year, parts.month - 1, 15, 12);
  const { gridStart, gridEnd } = monthGridRange(monthAnchor, timeZone);

  return buildLunarCalendarRange(swe, location, monthAnchor, gridStart, gridEnd, 42, timeZone, detail);
}

export function getLunarCalendarMonth(
  location: LocationInput = defaultLocation,
  month: Date = new Date(),
  options: LunarCalendarMonthOptions = {}
): Promise<LunarCalendarMonth> {
  const detail = options.detail ?? "full";
  const parts = localDateParts(month, location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  const monthAnchor = new Date(parts.year, parts.month - 1, 15, 12);
  const key = lunarCalendarMonthCacheKey(location, monthAnchor, detail);
  const cached = lunarCalendarMonthCache.get(key);

  if (cached) {
    return cached;
  }

  const request = calculateLunarCalendarMonth(location, monthAnchor, { detail });

  lunarCalendarMonthCache.set(key, request);

  if (lunarCalendarMonthCache.size > maxLunarCalendarMonthCacheEntries) {
    const oldestKey = lunarCalendarMonthCache.keys().next().value;

    if (oldestKey) {
      lunarCalendarMonthCache.delete(oldestKey);
    }
  }

  return request;
}

async function calculateLunarCalendarWeek(
  location: LocationInput = defaultLocation,
  anchor: Date = new Date(),
  options: LunarCalendarMonthOptions = {}
): Promise<LunarCalendarMonth> {
  const swe = await getSwissEph(anchor);
  const detail = options.detail ?? "full";
  const timeZone = location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const parts = localDateParts(anchor, timeZone);
  const monthAnchor = new Date(parts.year, parts.month - 1, 15, 12);
  const { gridStart, gridEnd } = weekGridRange(anchor, timeZone);

  return buildLunarCalendarRange(swe, location, monthAnchor, gridStart, gridEnd, 7, timeZone, detail);
}

export function getLunarCalendarWeek(
  location: LocationInput = defaultLocation,
  anchor: Date = new Date(),
  options: LunarCalendarMonthOptions = {}
): Promise<LunarCalendarMonth> {
  const detail = options.detail ?? "full";
  const timeZone = location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const { gridStart } = weekGridRange(anchor, timeZone);
  const key = lunarCalendarMonthCacheKey(location, gridStart, detail, "week");
  const cached = lunarCalendarMonthCache.get(key);

  if (cached) {
    return cached;
  }

  const request = calculateLunarCalendarWeek(location, anchor, { detail });

  lunarCalendarMonthCache.set(key, request);

  if (lunarCalendarMonthCache.size > maxLunarCalendarMonthCacheEntries) {
    const oldestKey = lunarCalendarMonthCache.keys().next().value;

    if (oldestKey) {
      lunarCalendarMonthCache.delete(oldestKey);
    }
  }

  return request;
}

/** Shared event calculations for subscriptions; omits the visual day grid. */
export async function getCalendarSubscriptionEvents(year: number, { includeVoidOfCourse = false } = {}): Promise<LunarCalendarEvent[]> {
  if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new Error("Unsupported calendar year.");
  const swe = await getSwissEph();
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year + 1, 0, 1));
  const contextStart = new Date(start.getTime() - 2 * 86_400_000);
  const contextEnd = new Date(end.getTime() + 2 * 86_400_000);
  const scanStart = includeVoidOfCourse ? new Date(start.getTime() - 4 * 86_400_000) : contextStart;
  const scanEnd = includeVoidOfCourse ? new Date(end.getTime() + 4 * 86_400_000) : contextEnd;
  const moonIngresses = findMoonIngresses(swe, includeVoidOfCourse ? scanStart : start, includeVoidOfCourse ? scanEnd : end, "UTC");
  const aspects = findSkyAspects(swe, scanStart, scanEnd, "UTC");
  const events = withLunationAspectKeys(swe, [
    ...findLunations(swe, contextStart, contextEnd, "UTC"),
    ...moonIngresses,
    ...findIngresses(swe, start, end, "UTC"),
    ...findStations(swe, start, end, "UTC"),
    ...aspects.filter(event => !includeVoidOfCourse || event.startsAt >= contextStart.toISOString() && event.startsAt <= contextEnd.toISOString())
  ]).filter(event => event.startsAt >= start.toISOString() && event.startsAt < end.toISOString());
  if (includeVoidOfCourse) {
    events.push(...calendarMoonVoidEvents(moonIngresses, aspects, "UTC")
      .filter(event => event.startsAt < end.toISOString() && event.endsAt > start.toISOString()));
  }
  return events.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/**
 * Lean event feed for horoscope assembly. Unlike the visual calendar builders,
 * this skips aspect scans, daily moon status, void-of-course searches,
 * illumination, and the 42-day month grid. Existing consumers retain lunar
 * coverage; horoscope briefs add ingresses through their separate adapter.
 */
export function getLunarCalendarRangeEvents(
  location: LocationInput = defaultLocation,
  start: Date,
  end: Date
): Promise<LunarCalendarEvent[]> {
  const timeZone = location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const key = [
    "range-events",
    start.toISOString(),
    end.toISOString(),
    location.latitude.toFixed(4),
    location.longitude.toFixed(4),
    timeZone
  ].join("|");
  const cached = lunarCalendarRangeEventsCache.get(key);

  if (cached) return cached;

  const request = getSwissEph(start, end).then((swe) => {
    const searchStart = new Date(start.getTime() - 2 * 86_400_000);
    const searchEnd = new Date(end.getTime() + 2 * 86_400_000);

    return [
      ...findLunations(swe, searchStart, searchEnd, timeZone),
      ...findStations(swe, searchStart, searchEnd, timeZone)
    ].sort((first, second) => first.startsAt.localeCompare(second.startsAt));
  });

  lunarCalendarRangeEventsCache.set(key, request);
  void request.catch(() => {
    if (lunarCalendarRangeEventsCache.get(key) === request) {
      lunarCalendarRangeEventsCache.delete(key);
    }
  });

  if (lunarCalendarRangeEventsCache.size > maxLunarCalendarRangeEventsCacheEntries) {
    const oldestKey = lunarCalendarRangeEventsCache.keys().next().value;
    if (oldestKey) lunarCalendarRangeEventsCache.delete(oldestKey);
  }

  return request;
}

/** Studio-only range assembly; unused browser consumers tree-shake this adapter. */
export async function getHoroscopeCalendarRangeEvents(
  location: LocationInput,
  start: Date,
  end: Date,
  options: {includeAspects?: boolean} = {}
): Promise<LunarCalendarEvent[]> {
  const [lunar, swe] = await Promise.all([getLunarCalendarRangeEvents(location, start, end), getSwissEph(start, end)]);
  const timeZone = location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const searchStart = new Date(start.getTime() - 2 * 86_400_000);
  const searchEnd = new Date(end.getTime() + 2 * 86_400_000);
  return [...lunar, ...findIngresses(swe, searchStart, searchEnd, timeZone),
    ...findMoonIngresses(swe, searchStart, searchEnd, timeZone),
    ...(options.includeAspects ? findSkyAspects(swe, searchStart, searchEnd, timeZone)
      .filter(event => event.planets?.every(planet => ["Sun","Mercury","Venus","Mars","Jupiter","Saturn","Uranus","Neptune","Pluto"].includes(planet))
        && ["conjunction", "sextile", "square", "trine", "opposition"].includes(event.aspect ?? "")) : [])]
    .sort((first, second) => first.startsAt.localeCompare(second.startsAt));
}

/** Studio-only snapshots. These do not alter Calendar events or reader timings. */
export async function getHoroscopeRelationalContext(start: Date, seasonSign: string, events: LunarCalendarEvent[]) {
  const swe = await getSwissEph(start);
  const ids = [swe.SE_SUN,swe.SE_MOON,swe.SE_MERCURY,swe.SE_VENUS,swe.SE_MARS,swe.SE_JUPITER,swe.SE_SATURN,swe.SE_URANUS,swe.SE_NEPTUNE,swe.SE_PLUTO];
  const vectorAt = (id:number,date:Date) => calculateSwissUt(swe,
    swe.julday(date.getUTCFullYear(),date.getUTCMonth()+1,date.getUTCDate(),utcHour(date)+date.getUTCMilliseconds()/3600000),
    id,swe.SEFLG_SWIEPH|swe.SEFLG_SPEED).values;
  const major = new Set(['conjunction','sextile','square','trine','opposition']);
  // Tight, declared coverage, not an assertion that other aspects do not exist.
  const orbLimit = 3;
  const anchors = new Map<string,LunarCalendarEvent[]>();
  anchors.set(start.toISOString(), []);
  for (const event of events) {
    if (event.type !== 'station' && event.type !== 'aspect'
      && !(event.type === 'lunation' && /^(?:New|Full) Moon/iu.test(event.title))) continue;
    anchors.set(event.startsAt, [...(anchors.get(event.startsAt) ?? []),event]);
  }
  const snapshots = [...anchors].sort(([a],[b])=>a.localeCompare(b)).map(([at,anchors])=>{
    const date = new Date(at);
    const positions = planets.slice(0,10).map(([planet],i)=>{
      const vector = vectorAt(ids[i],date);
      const longitude = normalizeDegrees(vector[0]), speed = vector[3];
      return {planet,sign:signForLongitude(longitude).sign,longitude,degree:longitude%30,speed,
        motion:speed<0?'retrograde':'direct'};
    });
    const aspects:{planets:string[];aspect:string;orb:number;phase:string}[] = [];
    const later = ids.map(id=>normalizeDegrees(vectorAt(id,new Date(date.getTime()+3600000))[0]));
    positions.forEach((a,i)=>positions.slice(i+1).forEach((b,offset)=>{
      const j=i+offset+1;
      for(const [aspect,angle] of calendarAspectDefinitions){
        if(!major.has(aspect))continue;
        const orb=Math.abs(angularSeparation(a.longitude,b.longitude)-angle);
        if(orb>orbLimit)continue;
        const laterOrb=Math.abs(angularSeparation(later[i],later[j])-angle);
        aspects.push({planets:[a.planet,b.planet],aspect,orb,
          phase:orb<=0.01?'exact':laterOrb<orb?'applying':'separating'});
      }
    }));
    const configurations:{type:string;planets:string[];apex:string;aspects:typeof aspects}[] = [];
    // An opposition and both squares must coexist in this same snapshot.
    for (const opposition of aspects.filter(a=>a.aspect==='opposition')) {
      for (const {planet:apex} of positions.filter(p=>!opposition.planets.includes(p.planet))) {
        const squares = opposition.planets.map(p=>aspects.find(a=>a.aspect==='square'&&a.planets.includes(p)&&a.planets.includes(apex)));
        if (squares.every(Boolean)) configurations.push({type:'T-square',planets:[...opposition.planets,apex],apex,aspects:[opposition,...squares as typeof aspects]});
      }
    }
    const rulers = [{role:'season',sign:seasonSign,planet:traditionalSignRulers[seasonSign.toLowerCase()]},
      ...anchors.filter(e=>e.type==='lunation'&&e.sign).map(e=>({role:'lunation',eventId:e.id,sign:e.sign!,planet:traditionalSignRulers[e.sign!.toLowerCase()]}))];
    return {at,eventIds:anchors.map(e=>e.id),positions,aspects,configurations,rulers};
  });
  return {schema:'horoscope-relations/v1',orbLimitDegrees:orbLimit,
    coverage:'Swiss Ephemeris event-time snapshots at season opening, supplied major exact aspects, stations and New/Full Moons. Major aspects within 3 degrees include the Moon. Applying/separating compares the orb one hour later; within 0.01 degree is labelled exact. T-squares require a simultaneous opposition and both squares. Traditional rulers use the canonical sign-ruler map. Other configurations, historical recurrences and earlier cycle passes are not calculated.',snapshots};
}

export function matchingNewMoonForFullMoon(
  events: LunarCalendarEvent[],
  fullMoonStartsAt: string,
  fullMoonSign: string
): MatchingNewMoonFact | null {
  const fullMoonTime = Date.parse(fullMoonStartsAt);
  const normalizedSign = fullMoonSign.trim().toLowerCase();
  if (!Number.isFinite(fullMoonTime) || !normalizedSign) return null;

  const match = events
    .filter((event) => (
      event.type === "lunation"
      && event.primary !== false
      && event.title.toLowerCase().startsWith("new moon")
      && event.sign?.trim().toLowerCase() === normalizedSign
      && Date.parse(event.startsAt) < fullMoonTime
    ))
    .sort((first, second) => second.startsAt.localeCompare(first.startsAt))[0];

  return match?.sign
    ? { exactAt: match.startsAt, sign: match.sign }
    : null;
}

export async function getMatchingNewMoonForFullMoon(
  location: LocationInput,
  fullMoonStartsAt: string,
  fullMoonSign: string
): Promise<MatchingNewMoonFact | null> {
  const fullMoonTime = Date.parse(fullMoonStartsAt);
  if (!Number.isFinite(fullMoonTime)) return null;

  const dayMs = 86_400_000;
  const candidates = await getLunarCalendarRangeEvents(
    location,
    new Date(fullMoonTime - 220 * dayMs),
    new Date(fullMoonTime - 120 * dayMs)
  );
  return matchingNewMoonForFullMoon(candidates, fullMoonStartsAt, fullMoonSign);
}

const solarDaylightCache = new Map<string, Promise<SolarDaylight>>();
const maxSolarDaylightCacheEntries = 24;

function solarDaylightCacheKey(location: LocationInput, date: Date) {
  const timeZone = location.timeZone || "UTC";

  return [
    localDateKey(date, timeZone),
    location.latitude.toFixed(4),
    location.longitude.toFixed(4),
    timeZone
  ].join("|");
}

export async function getSolarDaylight(
  location: LocationInput = defaultLocation,
  date: Date = new Date()
): Promise<SolarDaylight> {
  const key = solarDaylightCacheKey(location, date);
  const cached = solarDaylightCache.get(key);

  if (cached) {
    return cached;
  }

  const request = getSwissEph(date).then((swe) => solarDaylightForDay(swe, location, date));

  solarDaylightCache.set(key, request);

  if (solarDaylightCache.size > maxSolarDaylightCacheEntries) {
    const oldestKey = solarDaylightCache.keys().next().value;

    if (oldestKey) {
      solarDaylightCache.delete(oldestKey);
    }
  }

  return request;
}

function angularSeparation(first: number, second: number) {
  const difference = Math.abs(normalizeDegrees(first - second));
  return difference > 180 ? 360 - difference : difference;
}

export const defaultLocation: LocationInput = {
  label: "New York City, NY",
  latitude: 40.7128,
  longitude: -74.006,
  timeZone: "America/New_York"
};

export type SkyPlacementTransitFacts = {
  planet: string;
  sign: string;
  referenceDate: string;
  timeZone: string;
  transitStart: string;
  transitEnd: string;
  residencyPasses: SignResidencyPass[];
  residencyStations: SignResidencyStation[];
  priorSign: string;
  priorSignEntryDate: string;
  priorSignExitDate: string;
  previousResidency: {
    sign: string;
    entryDate: string;
    exitDate: string;
  } | null;
  rankedEventsDuringTransit: Array<SkyPlacementAspectEvent & {
    id: string;
    eventType: "exact-aspect";
    planet: string;
    otherPlanet: string;
    planets: [string, string];
    aspect: string;
    occursAt: string;
    dateKey: string;
    rank: number;
  }>;
  calculationSource: string;
  zodiac: "tropical" | "sidereal";
  lilithType: "mean" | "true";
};

function placementPlanet(swe: SwissEphInstance, requestedPlanet: string) {
  const key = requestedPlanet.trim().toLowerCase().replace(/[_\s]+/gu, "-");
  const planet = key === "south-node" ? "South Node"
    : planets.find(([name]) => name.toLowerCase().replaceAll(" ", "-") === key)?.[0];
  const planetId = skyPointPlanetId(swe, planet === "South Node" ? "North Node" : planet ?? "");
  if (!planet || planetId === null) throw new Error(`Unsupported Sky Placement planet '${requestedPlanet}'.`);
  return { planet, planetId, longitudeOffset: key === "south-node" ? 180 : 0 };
}

function placementSign(requestedSign: string) {
  const match = signs.find(([name]) => name.toLowerCase() === requestedSign.trim().toLowerCase());
  if (!match) throw new Error(`Unsupported Sky Placement sign '${requestedSign}'.`);
  return match[0];
}

function placementSearchYears(planet: string) {
  if (["Sun", "Mercury", "Venus", "Mars"].includes(planet)) return 3;
  if (planet === "Jupiter") return 15;
  if (planet === "Saturn") return 32;
  if (planet === "Uranus") return 90;
  if (planet === "Neptune") return 170;
  if (planet === "Chiron") return 60;
  if (planet === "Lilith") return 12;
  if (["North Node", "South Node"].includes(planet)) return 22;
  return 260;
}

function findNextPlacementSample(
  swe: SwissEphInstance,
  planet: string,
  planetId: number,
  sign: string,
  referenceDate: Date,
  longitudeOffset = 0
) {
  if (exactPlanetSign(swe, planetId, referenceDate, longitudeOffset) === sign) return referenceDate;
  const stepDays = transitSearchStepDays(planet);
  const maxIterations = Math.ceil((placementSearchYears(planet) * 365.25) / stepDays);
  let sample = addDays(referenceDate, stepDays);
  for (let index = 0; index < maxIterations; index += 1) {
    if (exactPlanetSign(swe, planetId, sample, longitudeOffset) === sign) return sample;
    sample = addDays(sample, stepDays);
  }
  throw new Error(`Could not locate the next ${planet} in ${sign} transit from ${referenceDate.toISOString()}.`);
}

function findSkyPlacementResidencyAspects(
  swe: SwissEphInstance,
  start: Date,
  end: Date,
  timeZone: string,
  planet: string
): LunarCalendarEvent[] {
  const planetId = planet === "South Node" ? swe.SE_TRUE_NODE : skyPointPlanetId(swe, planet);
  if (planetId === null) throw new Error(`Unsupported aspect subject: ${planet}`);

  const otherPlanets = SKY_PLACEMENT_ASPECT_TARGETS.filter((candidate) => candidate !== planet);
  const glyphByPlanet = new Map<string, string>(planets.map(([name, glyph]) => [name, glyph]));
  const events: LunarCalendarEvent[] = [];

  // Each aspect scans the same six-hour samples. Reuse exact Swiss results
  // within this calculation, including shared refinement instants. Keep the
  // sampling interval and root refinement unchanged; discard samples afterward.
  const longitudeSamples = new Map<number, Map<number, number>>();
  const longitudeAt: typeof exactPlanetLongitude = (instance, id, date) => {
    let samples = longitudeSamples.get(id);
    if (!samples) longitudeSamples.set(id, samples = new Map());
    const time = date.getTime();
    const cached = samples.get(time);
    if (cached !== undefined) return cached;
    const value = exactPlanetLongitude(instance, id, date);
    samples.set(time, value);
    return value;
  };

  for (const otherPlanet of otherPlanets) {
    const otherPlanetId = skyPointPlanetId(swe, otherPlanet);
    if (otherPlanetId === null) continue;

    for (const [aspect, degrees] of calendarAspectDefinitions) {
      const passes = scanExactAspectPasses(
        swe,
        planetId,
        otherPlanetId,
        planet === "South Node" ? 180 - degrees : degrees,
        start,
        end,
        0.25,
        null,
        longitudeAt
      );

      for (const occursAt of passes) {
        if (occursAt < start || occursAt >= end) continue;
        const id = `aspect-${planet}-${aspect}-${otherPlanet}-${occursAt.toISOString()}`
          .toLowerCase()
          .replace(/\s+/g, "-");
        if (events.some((event) => event.id === id)) continue;

        events.push({
          id,
          type: "aspect",
          title: `${planet} ${aspect} ${otherPlanet}`,
          startsAt: occursAt.toISOString(),
          dateKey: localDateKey(occursAt, timeZone),
          glyph: `${glyphByPlanet.get(planet) ?? ""}${glyphByPlanet.get(otherPlanet) ?? ""}`,
          primary: true,
          planets: [planet, otherPlanet],
          aspect,
          fromSign: exactPlanetSign(swe, planetId, occursAt, planet === "South Node" ? 180 : 0),
          toSign: exactPlanetSign(swe, otherPlanetId, occursAt),
          fromMotion: exactPlanetSpeed(swe, planetId, occursAt) < 0 ? "retrograde" : "direct",
          toMotion: exactPlanetSpeed(swe, otherPlanetId, occursAt) < 0 ? "retrograde" : "direct"
        });
      }
    }
  }

  return events.sort((first, second) => first.startsAt.localeCompare(second.startsAt));
}

/** Exact, bounded evidence for the dated ingress writer, using the same Swiss
 * roots as Sky and Calendar. A long residency is explicitly a partial search. */
export async function getSkyIngressArticleEvents(planet: string, start: Date, end: Date, timeZone: string) {
  const swe = await getSwissEph(start, end);
  const subject = placementPlanet(swe, planet);
  const searchEnd = new Date(Math.min(end.getTime(), start.getTime() + 366 * 86_400_000));
  const complete = searchEnd.getTime() === end.getTime();
  const followThroughEnd = new Date(searchEnd.getTime() + (complete ? 30 : 0) * 86_400_000);
  const aspects = findSkyPlacementResidencyAspects(swe, start, searchEnd, timeZone, subject.planet);
  const other = await getHoroscopeCalendarRangeEvents({ ...defaultLocation, timeZone }, start, followThroughEnd);
  const events = [...aspects, ...other.filter(event => event.type !== "aspect" && event.planet !== "Moon")]
    .filter(event => Date.parse(event.startsAt) >= start.getTime() && Date.parse(event.startsAt) < followThroughEnd.getTime())
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return {
    eventCoverage: { start: start.toISOString(), end: searchEnd.toISOString(), complete,
      followThroughEnd: followThroughEnd.toISOString(), recurrenceSearch: "not-performed" },
    events: events.map(event => ({ ...event,
      period: Date.parse(event.startsAt) >= end.getTime() ? "after-ingress-window" : "during-ingress-window",
      participants: (event.planets ?? (event.type === "lunation" ? ["Sun", "Moon"] : event.planet ? [event.planet] : [])).map(name => {
        const point = name === "Moon" ? { planetId: swe.SE_MOON, longitudeOffset: 0 } : placementPlanet(swe, name);
        const instant = new Date(event.startsAt);
        const longitude = normalizeDegrees(exactPlanetLongitude(swe, point.planetId, instant) + point.longitudeOffset);
        return { planet: name, longitude, sign: exactPlanetSign(swe, point.planetId, instant, point.longitudeOffset),
          degree: longitude % 30, motion: exactPlanetSpeed(swe, point.planetId, instant) < 0 ? "retrograde" : "direct" };
      })
    }))
  };
}

function rankPlacementEvents(events: LunarCalendarEvent[], planet: string) {
  const bodyPriority = ["Pluto", "Neptune", "Uranus", "Saturn", "Jupiter", "Mars", "Venus", "Mercury", "Sun"];
  const aspectPriority = ["conjunction", "opposition", "square", "trine", "sextile"];
  return events
    .filter((event) => event.type === "aspect" && event.primary && event.planets?.includes(planet))
    .map((event) => {
      const pair = event.planets as [string, string];
      const otherPlanet = pair[0] === planet ? pair[1] : pair[0];
      return {
        event,
        otherPlanet,
        bodyRank: bodyPriority.indexOf(otherPlanet),
        aspectRank: aspectPriority.indexOf(event.aspect || "")
      };
    })
    .sort((left, right) => (
      (left.bodyRank < 0 ? bodyPriority.length : left.bodyRank) - (right.bodyRank < 0 ? bodyPriority.length : right.bodyRank)
      || (left.aspectRank < 0 ? aspectPriority.length : left.aspectRank) - (right.aspectRank < 0 ? aspectPriority.length : right.aspectRank)
      || left.event.startsAt.localeCompare(right.event.startsAt)
    ))
    .map(({ event, otherPlanet }, index) => ({
      id: event.id,
      eventType: "exact-aspect" as const,
      planet,
      otherPlanet,
      planets: event.planets as [string, string],
      aspect: event.aspect || "",
      occursAt: event.startsAt,
      dateKey: event.dateKey,
      fromSign: event.planets?.[0] === planet ? event.fromSign : event.toSign,
      toSign: event.planets?.[0] === planet ? event.toSign : event.fromSign,
      fromMotion: event.planets?.[0] === planet ? event.fromMotion : event.toMotion,
      toMotion: event.planets?.[0] === planet ? event.toMotion : event.fromMotion,
      rank: index + 1
    }));
}

/** Calculate a coherent snapshot for the requested placement, using its next
 * residency when the reference date is in another sign. Never relabel a live
 * position while retaining that other sign's dates, motion, or aspects.
 */
export async function getSkyPlacementSnapshot(
  location: LocationInput,
  requestedPlanet: string,
  requestedSign: string,
  referenceDate: Date,
  includeAspectLists = false,
  timingScope: "all" | "placement" = "all"
): Promise<SkySnapshot> {
  if (Number.isNaN(referenceDate.getTime())) throw new Error("Sky Placement referenceDate must be valid.");
  const swe = await getSwissEph(referenceDate);
  // Moon placement pages share this route boundary but have a much shorter
  // residency than the continuous-placement article families.
  const requested = requestedPlanet.trim().toLowerCase();
  const { planet, planetId, longitudeOffset } = requested === "moon"
    ? { planet: "Moon", planetId: swe.SE_MOON, longitudeOffset: 0 }
    : placementPlanet(swe, requested === "true-node" ? "north-node" : requested);
  const sign = placementSign(requestedSign);
  const sample = findNextPlacementSample(swe, planet, planetId, sign, referenceDate, longitudeOffset);
  const snapshot = await getAstrodienstSky(location, sample, { includeTransitWindows: true,
    ...(timingScope === "placement" ? { transitWindowPlanets: [planet === "South Node" ? "North Node" : planet] } : {}) });
  if (!includeAspectLists) return snapshot;
  const window = signResidencyWindowFor(swe, planet, planetId, sample, sign, longitudeOffset);
  if (!window.transitStart || !window.transitEnd) throw new Error("Missing placement aspect boundaries.");
  const timeZone = location.timeZone || "UTC";
  const eventsIn = (start: string, end: string) => rankPlacementEvents(
    findSkyPlacementResidencyAspects(swe, new Date(start), new Date(end), timeZone, planet), planet
  );
  const passes = window.residencyPasses ?? [{ entryDate: window.transitStart, exitDate: window.transitEnd }];
  const inSign = passes.flatMap(pass => eventsIn(pass.entryDate, pass.exitDate));
  const retrograde = ["Sun", "Moon", "North Node", "South Node", "Lilith"].includes(planet) ? {} : retrogradeCycleFactsFor(
    swe, planet, planetId, sample, exactPlanetSpeed(swe, planetId, sample) < 0 ? "retrograde" : "direct"
  );
  return { ...snapshot, placementAspectFacts: {
    planet, sign, timeZone, inSign,
    ...(retrograde.retrogradeStart && retrograde.retrogradeEnd ? {
      retrogradeStart: retrograde.retrogradeStart, retrogradeEnd: retrograde.retrogradeEnd,
      retrograde: eventsIn(retrograde.retrogradeStart, retrograde.retrogradeEnd)
    } : {})
  } };
}

export async function getSkyPlacementTransitFacts({
  planet: requestedPlanet,
  sign: requestedSign,
  referenceDate = new Date(),
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
}: {
  planet: string;
  sign: string;
  referenceDate?: Date;
  timeZone?: string;
}): Promise<SkyPlacementTransitFacts> {
  if (Number.isNaN(referenceDate.getTime())) throw new Error("Sky Placement referenceDate must be valid.");
  new Intl.DateTimeFormat("en-US", { timeZone }).format(referenceDate);
  const swe = await getSwissEph(referenceDate);
  const { planet, planetId, longitudeOffset } = placementPlanet(swe, requestedPlanet);
  const sign = placementSign(requestedSign);
  const sample = findNextPlacementSample(swe, planet, planetId, sign, referenceDate, longitudeOffset);
  const window = signResidencyWindowFor(swe, planet, planetId, sample, sign, longitudeOffset);
  if (!window.transitStart || !window.transitEnd) {
    throw new Error(`Could not resolve the ${planet} in ${sign} transit boundaries.`);
  }
  const transitStart = new Date(window.transitStart);
  const transitEnd = new Date(window.transitEnd);
  const priorReference = new Date(transitStart.getTime() - 5 * 60_000);
  const priorSign = exactPlanetSign(swe, planetId, priorReference, longitudeOffset);
  const priorWindow = signTransitWindowFor(swe, planet, planetId, priorReference, priorSign, longitudeOffset);
  if (!priorWindow.transitStart || !priorWindow.transitEnd) {
    throw new Error(`Could not resolve the prior ${planet} in ${priorSign} transit boundaries.`);
  }
  const previous = previousSameSignResidencyFor(swe, planet, planetId, sign, transitStart, longitudeOffset);
  const eventPasses = window.residencyPasses ?? [{
    entryDate: window.transitStart,
    exitDate: window.transitEnd
  }];
  const residencyStations = residencyStationsFor(swe, planet, planetId, eventPasses);
  const rankedEventsDuringTransit = ["Chiron", "North Node", "South Node"].includes(planet)
    ? []
    : rankPlacementEvents(
      eventPasses.flatMap((pass) => (planet === "Sun"
        ? findSkyPlacementResidencyAspects(
            swe,
            new Date(pass.entryDate),
            new Date(pass.exitDate),
            timeZone,
            planet
          )
        : findSkyAspects(
            swe,
            new Date(pass.entryDate),
            new Date(pass.exitDate),
            timeZone
          ))),
      planet
    );

  return {
    planet,
    sign,
    referenceDate: referenceDate.toISOString(),
    timeZone,
    transitStart: window.transitStart,
    transitEnd: window.transitEnd,
    residencyPasses: eventPasses,
    residencyStations,
    priorSign,
    priorSignEntryDate: priorWindow.transitStart,
    priorSignExitDate: priorWindow.transitEnd,
    previousResidency: previous?.transitStart && previous.transitEnd
      ? { sign, entryDate: previous.transitStart, exitDate: previous.transitEnd }
      : null,
    rankedEventsDuringTransit,
    calculationSource: ASTROLOGY_CALCULATION_CONTRACT.source,
    zodiac: ASTROLOGY_CALCULATION_CONTRACT.zodiac,
    lilithType: ASTROLOGY_CALCULATION_CONTRACT.lilithType
  };
}

export async function getAstrodienstSky(
  location: LocationInput = defaultLocation,
  date: Date = new Date(),
  options: SkyCalculationOptions = {}
): Promise<SkySnapshot> {
  const swe = await getSwissEph(date);
  const jd = swe.julday(
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    utcHour(date)
  );
  const timeConversionDebug = debugInfoForZonedDateTime(date);

  if (timeConversionDebug) {
    console.debug("[natal-time-to-julian-day]", {
      parsedLocalDateTime: timeConversionDebug.parsedLocalDateTime,
      resolvedTimeZone: timeConversionDebug.resolvedTimeZone,
      utcOffsetMinutes: timeConversionDebug.utcOffsetMinutes,
      finalUtc: timeConversionDebug.finalUtc,
      julianDay: jd
    });
  }

  const flags = swe.SEFLG_SWIEPH | swe.SEFLG_SPEED;
  const houses = swe.houses(jd, location.latitude, location.longitude, "W") as unknown as {
    cusps: Float64Array;
    ascmc: Float64Array;
  };
  const ascendantLongitude = normalizeDegrees(houses.ascmc[0]);
  const midheavenLongitude = normalizeDegrees(houses.ascmc[1]);
  const ascendant = signNameForLongitude(ascendantLongitude);
  const midheaven = signNameForLongitude(midheavenLongitude);
  const returnedEphemerisFlags = new Set<number>();
  const positions: CalculatedPlanet[] = skyPointBodies(swe).map(([planet, glyph, planetId]) => {
    const calculation = calculateSwissUt(swe, jd, planetId, flags);
    returnedEphemerisFlags.add(calculation.returnedFlags);
    const result = calculation.values;
    const longitude = normalizeDegrees(result[0]);
    const latitude = Number(result[1].toFixed(4));
    const { sign, signGlyph, degree } = signForLongitude(longitude);
    const motion = result[3] < -0.0001 ? "retrograde" : "direct";
    const includePositionWindows = options.includeTransitWindows
      && (!options.transitWindowPlanets || options.transitWindowPlanets.includes(planet));
    const transitWindow = includePositionWindows
      ? signResidencyWindowFor(swe, planet, planetId, date, sign)
      : {};
    const residencyStations = includePositionWindows && transitWindow.residencyPasses
      ? residencyStationsFor(swe, planet, planetId, transitWindow.residencyPasses)
      : undefined;
    const structuralTransitFacts = includePositionWindows && !(options.deferPlacementHistory && options.includeAspectTiming === false)
      ? withinCoverage(() => skyPlacementStructuralTransitFacts(swe, planet, planetId, sign, transitWindow, date)) ?? {}
      : {};
    const retrogradeWindow = includePositionWindows
      ? withinCoverage(() => retrogradeCycleFactsFor(swe, planet, planetId, date, motion)) ?? {}
      : {};

    return {
      planet,
      glyph,
      longitude: Number(longitude.toFixed(4)),
      latitude,
      speed: Number(result[3].toFixed(6)),
      sign,
      signGlyph,
      degree,
      house: wholeSignHouse(sign, ascendant),
      houseSystem: "whole_sign",
      motion,
      theme: themeForPoint(planet),
      transitTimeZone: location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      ...transitWindow,
      residencyStations,
      ...structuralTransitFacts,
      ...retrogradeWindow
    };
  });
  const northNode = positions.find((position) => position.planet === "North Node");
  const displayPositions = northNode ? [...positions, southNodePositionFromNorthNode(northNode, ascendant)] : positions;
  const sun = displayPositions.find((position) => position.planet === "Sun") ?? displayPositions[0];
  const moon = displayPositions.find((position) => position.planet === "Moon") ?? displayPositions[1];
  const houseCusps = wholeSignHouseCusps(ascendant);
  const calculatedAspects = canonicalizeNodeAxisAspects(calculateSkyAspects(displayPositions));
  const timedAspects = options.includeTransitWindows && options.includeAspectTiming !== false
    ? enrichSkyAspectTiming(swe, calculatedAspects, positions, date, location.timeZone)
    : calculatedAspects;
  const snapshot: SkySnapshot = {
    calculationDetail: options.includeTransitWindows ? options.includeAspectTiming === false ? "placements" : "full" : "core",
    ...(options.includeTransitWindows && options.deferPlacementHistory && options.includeAspectTiming === false
      ? { placementHistoryDetail: "deferred" as const } : {}),
    location,
    generatedAt: date.toISOString(),
    solarHorizon: {
      version: SOLAR_HORIZON_VERSION,
      instant: date.toISOString(),
      // Reuse the Sun's memoized calculation and already-recorded provenance.
      // Sect uses the geometric solar centre, without atmospheric refraction.
      altitude: swe.azalt(jd, swe.SE_ECL2HOR, [location.longitude, location.latitude, 0],
        0, 15, calculateSwissUt(swe, jd, swe.SE_SUN, flags).values).trueAltitude
    },
    calculationProvenance: astrologyCalculationProvenance(returnedEphemerisFlags),
    ascendant,
    ascendantLongitude,
    midheaven,
    midheavenLongitude,
    houseCusps,
    moonPhase: moonPhaseName(sun.longitude, moon.longitude),
    moonStatus: options.includeDailyEvents === false ? undefined : withinCoverage(() => moonStatusFor(swe, date)),
    moonSignTransition: options.includeDailyEvents === false ? undefined : withinCoverage(() => moonSignTransitionForDay(swe, date, location.timeZone)),
    moonEvent: options.includeDailyEvents === false ? undefined : withinCoverage(() => moonEventForLocalDayOrNext(
      swe,
      date,
      location.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
    )),
    solarDaylight: options.includeDailyEvents === false ? undefined : withinCoverage(() => solarDaylightForDay(swe, location, date)),
    dominantElement: elementForSign(sun.sign),
    positions: displayPositions.map((position) => ({ ...position })),
    aspects: timedAspects
  };

  return {
    ...snapshot,
    facts: factsFromSkySnapshot(snapshot)
  };
}
