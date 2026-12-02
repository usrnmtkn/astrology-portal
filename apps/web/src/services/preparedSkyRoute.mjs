/** Only the ordinary anonymous Sky opening can use the prepared entry.
 * Unfamiliar query, auth, profile and recovery state keeps the normal portal.
 */
export function canOpenPreparedSky() {
  if (location.pathname !== "/" || location.hash && !/^#\/?sky\/?$/u.test(location.hash)) return false;
  const query = new URL(location.href).searchParams;
  for (const key of query.keys()) if (key !== "date") return false;
  try {
    const mode = localStorage.getItem("tldrastro:portalMode");
    if (mode && mode !== "guest" || localStorage.getItem("tldrastro:userProfile")) return false;
    if (["tldrastro:theme", "tldrastro:sunriseOrb", "tldrastro:dyslexiaFont"].some(key => localStorage.getItem(key))) return false;
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith("sb-") && key.endsWith("-auth-token")) return false;
      if (key?.startsWith("tldrastro:") && /auth|signup|invitat|recovery|preview/i.test(key)) return false;
    }
    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index);
      if (key?.startsWith("tldrastro:") && /auth|signup|invitat|recovery|preview/i.test(key)) return false;
    }
    return true;
  } catch {
    return false;
  }
}
