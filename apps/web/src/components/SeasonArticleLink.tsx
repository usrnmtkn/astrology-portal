import { useEffect, useState } from "react";
import { seasonArticleForIngress } from "../../../../src/shared/seasonArticle";
import { loadReaderRows } from "../services/readerContentClient";
import { subscribeToContentUpdates, subscribeToContentRevalidation } from "../services/contentUpdateSignal";
import { subscribeToContentPublications } from "../content/contentPublicationState";
import { articlePublicationIsDue } from "../../../../src/shared/articleLibrary";

export function useSeasonArticle(sign: string, startsAt?: string, timeZone?: string) {
  const article = startsAt && timeZone ? seasonArticleForIngress(sign, startsAt, timeZone) : null;
  const [revision, setRevision] = useState(0);
  const [reading, setReading] = useState<{ key: string; body: string } | null>(null);
  useEffect(() => {
    if (!article) return;
    const refresh = () => { setReading(null); setRevision(value => value + 1); };
    const stops = [subscribeToContentUpdates(refresh), subscribeToContentRevalidation(refresh), subscribeToContentPublications(refresh)];
    return () => stops.forEach(stop => stop());
  }, [article?.key]);
  useEffect(() => {
    if (!article) return;
    const controller = new AbortController();
    const deadline = AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]);
    void loadReaderRows({ keys: [article.key] }, deadline).then(result => {
      if (controller.signal.aborted) return;
      const row = !result.error && result.data?.find(row => row.content_key === article.key && row.status === "LIVE"
        && row.lane === "serving" && !row.review_state && articlePublicationIsDue(row)
        && row.headline?.trim() && row.body?.trim());
      setReading(row && row.body ? { key: article.key, body: row.body } : null);
    }).catch(() => { if (!controller.signal.aborted) setReading(null); });
    return () => controller.abort();
  }, [article?.key, revision]);
  return article && reading?.key === article.key ? { ...article, body: reading.body } : null;
}

export function SeasonArticleLink({ sign, startsAt, timeZone, className = "learn-jump__link" }: {
  sign: string; startsAt: string; timeZone: string; className?: string;
}) {
  const article = useSeasonArticle(sign, startsAt, timeZone);
  if (!article) return null;
  return <a className={className} href={article.href}>Read {sign[0].toUpperCase() + sign.slice(1).toLowerCase()} Season {article.year}</a>;
}
