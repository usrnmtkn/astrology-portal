import { loadOwnerSessionAccessToken } from "./ownerSession";
import { wheelTooltipPreviewCharts } from "./wheelTooltipPreviewCharts";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/u, "");
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;
const signInMessage = "Sign in through the app’s Login option to preview your chart and saved friends.";
const readError = "Your charts could not be loaded. Please retry.";

export async function readWheelTooltipCharts(signal: AbortSignal) {
  if (!supabaseUrl || !publishableKey) throw new Error(signInMessage);
  const token = await loadOwnerSessionAccessToken(undefined, true);
  if (!token) throw new Error(signInMessage);
  signal.throwIfAborted();

  const options = {
    headers: { apikey: publishableKey, Authorization: `Bearer ${token}` },
    cache: "no-store" as const,
    signal
  };
  const verified = await fetch(`${supabaseUrl}/auth/v1/user`, options);
  if (verified.status === 401 || verified.status === 403) throw new Error(signInMessage);
  if (!verified.ok) throw new Error(readError);
  const user = await verified.json() as { id?: unknown } | null;
  if (typeof user?.id !== "string" || !user.id) throw new Error(signInMessage);

  // Both Data API reads use the verified user's token, ownership filters and RLS.
  const profileParams = new URLSearchParams({ select: "data", user_id: `eq.${user.id}` });
  const friendParams = new URLSearchParams({
    select: "id,owner_user_id,display_name,birth_date,birth_time,birth_time_unknown,birth_place,birth_latitude,birth_longitude,birth_timezone",
    owner_user_id: `eq.${user.id}`,
    order: "display_name.asc"
  });
  const [profile, friends] = await Promise.all([
    fetch(`${supabaseUrl}/rest/v1/user_profiles?${profileParams}`, options),
    fetch(`${supabaseUrl}/rest/v1/manual_charts?${friendParams}`, options)
  ]);
  if (!profile.ok || !friends.ok) throw new Error(readError);
  const [profiles, friendRows] = await Promise.all([profile.json(), friends.json()]);
  if (!Array.isArray(profiles) || profiles.length > 1 || !Array.isArray(friendRows)) throw new Error(readError);
  return wheelTooltipPreviewCharts(profiles[0]?.data, friendRows, user.id);
}
