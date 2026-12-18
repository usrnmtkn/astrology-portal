// The eight astrological phases begin at successive 45° arcs from conjunction.
// An exact lunation is a separate, timed event. Illumination is not a phase key.
const phaseNames = [
  "New Moon", "Waxing Crescent", "First Quarter", "Waxing Gibbous",
  "Full Moon", "Waning Gibbous", "Last Quarter", "Waning Crescent"
] as const;

export function lunarPhaseAt(sun: number, moon: number) {
  if (!Number.isFinite(sun) || !Number.isFinite(moon)) throw new RangeError("Missing Sun or Moon longitude");
  const delta = (moon - sun) % 360;
  const angle = delta < 0 ? delta + 360 : delta;
  return {
    angle,
    name: phaseNames[Math.floor(angle / 45) % 8]!,
    illumination: Math.round(50 * (1 - Math.cos(angle * Math.PI / 180)))
  };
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
