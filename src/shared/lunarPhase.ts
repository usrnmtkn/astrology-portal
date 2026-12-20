// The angle tells us which event has already occurred. Rounding the lit
// percentage alone would announce a Full Moon before opposition, for example.
const lunarArcs = [
  { event: "New Moon", lit: 0, after: "Waxing Crescent" },
  { event: "First Quarter", lit: 50, after: "Waxing Gibbous" },
  { event: "Full Moon", lit: 100, after: "Waning Gibbous" },
  { event: "Last Quarter", lit: 50, after: "Waning Crescent" }
] as const;

// A saved calendar can still contain a principal phase from the old 45°
// sectors. Keep its event name only while its displayed illumination matches.
export function visibleMoonPhase(name: string, illumination: number) {
  const arc = lunarArcs.find(entry => entry.event === name);
  return arc && Number.isFinite(illumination) && illumination !== arc.lit ? arc.after : name;
}

export function lunarPhaseAt(sun: number, moon: number) {
  if (!Number.isFinite(sun) || !Number.isFinite(moon)) throw new RangeError("Missing Sun or Moon longitude");
  const delta = (moon - sun) % 360;
  const angle = delta < 0 ? delta + 360 : delta;
  const illumination = Math.round(50 * (1 - Math.cos(angle * Math.PI / 180)));
  const arc = lunarArcs[Math.floor(angle / 90) % 4]!;
  return { angle, name: illumination === arc.lit ? arc.event : arc.after, illumination };
}

export function lunarSnapshot({ positions, lunarPhaseAngle }: {
  positions: readonly { planet: string; sign: string; longitude?: number }[];
  lunarPhaseAngle?: number;
}) {
  const sun = positions.find(p => p.planet === "Sun");
  const moon = positions.find(p => p.planet === "Moon");
  if (!sun?.sign || !moon?.sign || typeof sun.longitude !== "number" || typeof moon.longitude !== "number"
    || !Number.isFinite(sun.longitude) || !Number.isFinite(moon.longitude)
    || (lunarPhaseAngle != null && !Number.isFinite(lunarPhaseAngle))) return null;
  const phase = lunarPhaseAngle == null ? lunarPhaseAt(sun.longitude, moon.longitude) : lunarPhaseAt(0, lunarPhaseAngle);
  return { ...phase, sunSign: sun.sign, moonSign: moon.sign };
}
