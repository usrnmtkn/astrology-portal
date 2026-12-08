import type { PublicationLedgerPage } from "../../web/src/services/publicationLedgerPageReader";
import { publicationLedgerColumns, publicationLedgerPageSize } from "../../web/src/content/contentPublicationState";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/u, "");
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

// The same ledger is public under RLS. Standalone Studio needs only its read API.
export function createPublicationLedgerPageReader() {
  if (!supabaseUrl || !publishableKey) return null;
  const headers: Record<string, string> = { apikey: publishableKey };
  if (!publishableKey.startsWith("sb_publishable_")) headers.authorization = `Bearer ${publishableKey}`;
  return async ({ lower, upper, cursor }: PublicationLedgerPage): Promise<unknown> => {
    const params = new URLSearchParams({ select: publicationLedgerColumns, order: "content_key.asc", limit: String(publicationLedgerPageSize) });
    if (lower) params.append("content_key", `gte.${lower}`);
    if (upper) params.append("content_key", `lt.${upper}`);
    if (cursor) params.append("content_key", `gt.${cursor}`);
    const response = await fetch(`${supabaseUrl}/rest/v1/content_publications?${params}`, {
      headers,
      signal: AbortSignal.timeout(8000),
      cache: "no-store"
    });
    if (!response.ok) throw new Error("Incomplete publication ledger.");
    return response.json();
  };
}
