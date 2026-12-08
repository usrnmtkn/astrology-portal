import { getSupabaseClient } from "./auth";
import { publicationLedgerColumns, publicationLedgerPageSize } from "../content/contentPublicationState";

export type PublicationLedgerPage = {
  lower: string | null;
  upper: string | null;
  cursor: string | null;
};

export async function createPublicationLedgerPageReader() {
  const client = await getSupabaseClient();
  if (!client) return null;
  return async ({ lower, upper, cursor }: PublicationLedgerPage): Promise<unknown> => {
    // Let the caller reach offline recovery promptly on failures.
    let query = client.from("content_publications").select(publicationLedgerColumns)
      .order("content_key").limit(publicationLedgerPageSize).retry(false);
    if (lower) query = query.gte("content_key", lower);
    if (upper) query = query.lt("content_key", upper);
    if (cursor) query = query.gt("content_key", cursor);
    const { data, error } = await query.abortSignal(AbortSignal.timeout(8000));
    if (error) throw new Error("Incomplete publication ledger.");
    return data;
  };
}
