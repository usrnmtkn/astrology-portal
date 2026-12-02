const cacheKey = "tldrastro:initialSkySourceBundle/v1";
const tagPattern = /^[a-f0-9]{64}$/u;

export function retainInitialSkySourceBundle(tag: unknown, publications: unknown[], sources: unknown[]) {
  if (typeof tag !== "string" || !tagPattern.test(tag)) return;
  const retain = () => {
    try { sessionStorage.setItem(cacheKey, tag + JSON.stringify([publications, sources])); }
    catch { /* An unavailable cache cannot affect reader readiness. */ }
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(retain);
  else setTimeout(retain, 0);
}

export function takeInitialSkySourceBundle() {
  // Only another fully verified response may keep this proof for a later load.
  try {
    const cached = sessionStorage.getItem(cacheKey);
    if (!cached) return null;
    sessionStorage.removeItem(cacheKey);
    const tag = cached.slice(0, 64);
    return tagPattern.test(tag) ? { tag, rows: cached.slice(64) } : null;
  } catch { return null; }
}
