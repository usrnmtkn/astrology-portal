import type { SkySnapshot } from "../types";

/** Initial and fully hydrated lunar articles use the same calculated ordering. */
export function lunationAspectCandidates(aspects: SkySnapshot["aspects"]) {
  const orb = (aspect: SkySnapshot["aspects"][number]) => typeof aspect.separation === 'number' && typeof aspect.exactAngle === 'number'
    ? Math.abs(aspect.separation - aspect.exactAngle) : aspect.orb;
  // At opposition both luminaries square the same body at exactly equal orbs.
  // Whole-second sampling plus four-decimal positions can split that tie by
  // up to 0.0004°. Rank the pair together without changing the measured facts.
  const squares = new Map<string, number>();
  const other = (a: SkySnapshot["aspects"][number], body: string) =>
    a.from === body ? a.to : a.to === body ? a.from : undefined;
  if (aspects.some(a => other(a, "Moon") === "Sun" && a.exactAngle === 180 && orb(a) <= 0.0004)) {
    for (const a of aspects) {
      const planet = other(a, "Moon");
      if (planet && a.exactAngle === 90) squares.set(planet, orb(a));
    }
  }
  const rank = (a: SkySnapshot["aspects"][number]) => {
    const lunar = a.exactAngle === 90 ? squares.get(other(a, "Sun") ?? "") : undefined;
    return lunar !== undefined && Math.abs(lunar - orb(a)) <= 0.0004 ? lunar : orb(a);
  };
  return aspects.filter(aspect => [aspect.from, aspect.to].some(planet => planet === 'Moon' || planet === 'Sun'))
    .sort((first, second) => rank(first) - rank(second)
      || Number(second.from === 'Moon' || second.to === 'Moon') - Number(first.from === 'Moon' || first.to === 'Moon'));
}
