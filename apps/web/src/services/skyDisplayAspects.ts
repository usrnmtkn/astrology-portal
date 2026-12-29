// Keep the full ephemeris available to other charts and verified snapshot caches.
const majorSkyAspects = new Set(["conjunction", "sextile", "square", "trine", "opposition"]);

export function isMajorSkyAspect(type: string) {
  return majorSkyAspects.has(type.toLowerCase());
}

export function skyDisplayAspects<T extends { type: string }>(aspects: T[]) {
  return aspects.filter(aspect => isMajorSkyAspect(aspect.type));
}
