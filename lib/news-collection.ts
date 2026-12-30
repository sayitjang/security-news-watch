import { collect, defaultFeeds, FeedReadError, focusFeeds, isCollectionFeedUrl, type CollectionSource } from "@/lib/news-feeds";
import { kmibArticleUrl, kmibPublicationDates } from "@/lib/news-publication";
import { createNewsMatcher, defaultNewsSearch, type Category } from "@/lib/news-search";

export const activeCollectionIntervalMs = 3 * 60 * 1000;
export const collectionIntervalMs = 60 * 60 * 1000;
const leaseDurationMs = 90_000;
export const newsWindowMs = 4 * 24 * 60 * 60 * 1000;

type CollectionResult = Awaited<ReturnType<typeof collect>>;
type FeedMetadata = { checkedAt: string; label?: string };
export type CollectedFeed = CollectionResult & FeedMetadata;
export type FeedResult = CollectedFeed | ({
  articles: CollectionResult["articles"];
  error: string;
  httpStatus?: number;
  collectedAt?: string;
} & FeedMetadata);
type CollectionRun = { checked_at: string | null; completed_key: string | null; lease_until: number; collecting: number };
type CollectionRow = { feed_key: string; result: string };

export async function readCollectionPlan(db: D1Database) {
  type ConfiguredFeed = { id: number; name: string; url: string; category: string };
  const [rows, records] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT key,value FROM monitor_settings WHERE key IN ('hacking','malware','privacy') ORDER BY key"),
    db.prepare("SELECT id,name,url,category FROM feed_sources WHERE active = 1 ORDER BY id LIMIT 12"),
  ]);
  const settings = Object.fromEntries(rows.results.map((row) => [String(row.key), String(row.value)]));
  const feeds = records.results as ConfiguredFeed[];
  const sources: CollectionSource[] = defaultFeeds.map((feed) => ({ ...feed, id: `feed:${feed.name}` }));
  const urls = new Set(sources.flatMap((source) => [source.url, ...(source.supplementalFeeds ?? []).map(({ url }) => url)]));
  for (const feed of feeds) {
    if (!Object.hasOwn(defaultNewsSearch, feed.category)) continue;
    const url = URL.parse(feed.url);
    if (!url || !isCollectionFeedUrl(url) || urls.has(url.href)) continue;
    const category = feed.category as Category;
    const publisher = sources.find((source) => source.registeredFeedUrl === url.href);
    if (publisher) {
      publisher.supplementalFeeds = [
        ...(publisher.supplementalFeeds ?? []),
        { url: url.href, label: "추가 RSS", category, securityFeed: false },
      ];
    } else {
      sources.push({ id: `custom:${feed.id}`, name: feed.name, category, region: "KR", url: url.href });
    }
    urls.add(url.href);
  }
  sources.push(...focusFeeds);

  const jobs = sources.flatMap((source, sourceIndex) => [
    { source, sourceIndex, label: undefined },
    ...(source.supplementalFeeds ?? []).map(({ url, label, category, securityFeed, format }) => ({
      source: { ...source, url, format, category: category ?? source.category, securityFeed: securityFeed ?? source.securityFeed, fallbackQuery: undefined }, sourceIndex, label,
    })),
  ]);
  const feedsByJob = jobs.map((job) => ({
    ...job,
    key: JSON.stringify([job.source.id, job.source.url, job.source.category ?? null,
      job.source.securityFeed ?? false, job.source.format ?? null, job.label ?? null]),
  }));
  const key = JSON.stringify([settings, feedsByJob.map((job) => job.key)]);
  return { settings, sources, jobs: feedsByJob, key };
}

export async function readCollectionSnapshot(db: D1Database) {
  const [storedRun, storedFeeds] = await db.batch([
    db.prepare("SELECT checked_at, completed_key, lease_until, lease_token IS NOT NULL AS collecting FROM news_collection_run WHERE id = 1"),
    db.prepare("SELECT feed_key, result FROM news_collection_feeds"),
  ]);
  const run = storedRun.results[0] as CollectionRun | undefined;
  const feeds = new Map((storedFeeds.results as CollectionRow[]).map((row) =>
    [row.feed_key, JSON.parse(row.result) as FeedResult]));
  return { run, feeds };
}

type CollectionOptions = { backgroundPlan?: Awaited<ReturnType<typeof readCollectionPlan>> };

export async function runNewsCollection(db: D1Database, origin: string, { backgroundPlan }: CollectionOptions = {}) {
  const plan = backgroundPlan ?? await readCollectionPlan(db);
  const startedAt = Date.now();
  const threshold = new Date(startedAt - activeCollectionIntervalMs).toISOString();
  const leaseToken = crypto.randomUUID();
  const claim = await db.prepare(`
    INSERT INTO news_collection_run (id, lease_token, lease_until)
    VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET lease_token = excluded.lease_token, lease_until = excluded.lease_until
    WHERE news_collection_run.lease_until <= ?
      AND (news_collection_run.checked_at IS NULL OR news_collection_run.checked_at <= ?
        OR (? = 1 AND news_collection_run.completed_key IS NOT ?))
  `).bind(leaseToken, startedAt + leaseDurationMs, startedAt, threshold, backgroundPlan ? 0 : 1, plan.key).run();
  if (!claim.meta.changes) return { collected: false };

  try {
    const { feeds: previous } = await readCollectionSnapshot(db);
    const matchNews = createNewsMatcher(plan.settings);
    const recentSince = startedAt - newsWindowMs;
    // Leave time for publication metadata and the write within the background runtime limit.
    const signal = AbortSignal.timeout(backgroundPlan ? 20_000 : 32_000);
    const queue = plan.jobs.entries();
    const results: FeedResult[] = [];
    // Keep the collection within the Worker connection limit.
    await Promise.all(Array.from({ length: 5 }, async () => {
      for (const [index, { source, key, label }] of queue) {
        try {
          signal.throwIfAborted();
          const result = await collect(source, matchNews, signal);
          results[index] = {
            ...result, label, checkedAt: result.collectedAt,
            articles: result.articles.filter((article) => Date.parse(article.publishedAt) >= recentSince),
          };
        } catch (error) {
          const message = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
            ? "시간 초과" : error instanceof Error ? error.message : "연결 실패";
          const saved = previous.get(key);
          console.warn("News RSS unavailable", source.name, label, message);
          results[index] = {
            articles: saved?.articles ?? [], label, error: message, checkedAt: new Date().toISOString(),
            collectedAt: saved?.collectedAt, httpStatus: error instanceof FeedReadError ? error.httpStatus : undefined,
          };
        }
      }
    }));

    const kmibCandidates = new Map<string, URL>();
    for (const result of results) {
      if ("error" in result) continue;
      for (const article of result.articles) {
        const url = kmibArticleUrl(article.url);
        if (url) kmibCandidates.set(article.url, url);
      }
    }
    const publicationDates = kmibCandidates.size ? await kmibPublicationDates(kmibCandidates.values(), origin) : undefined;
    const now = Date.now();
    const checkedAt = new Date(now).toISOString();
    const encoder = new TextEncoder();
    const persisted = plan.jobs.map(({ key }, index) => {
      const result = results[index];
      const recent = result.articles.filter((article) => {
        const url = kmibCandidates.get(article.url);
        const publishedAt = url && publicationDates?.get(url.href);
        if (publishedAt) article.publishedAt = publishedAt;
        const timestamp = Date.parse(article.publishedAt);
        return timestamp >= recentSince && timestamp <= now;
      }).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
      // Keep each feed snapshot bounded, including descriptions from custom feeds.
      const articles: typeof recent = [];
      let bytes = 0;
      for (const article of recent) {
        const item = { ...article, summary: article.summary.slice(0, 8000) };
        bytes += encoder.encode(JSON.stringify(item)).length + 1;
        if (bytes > 240_000) break;
        articles.push(item);
      }
      return db.prepare(`
        INSERT INTO news_collection_feeds (feed_key, result)
        SELECT ?, ? WHERE EXISTS (SELECT 1 FROM news_collection_run WHERE id = 1 AND lease_token = ?)
      `).bind(key, JSON.stringify({ ...result, articles }), leaseToken);
    });

    const saved = await db.batch([
      db.prepare("DELETE FROM news_collection_feeds WHERE EXISTS (SELECT 1 FROM news_collection_run WHERE id = 1 AND lease_token = ?)").bind(leaseToken),
      ...persisted,
      db.prepare(`
        UPDATE news_collection_run
        SET checked_at = ?, completed_key = ?, next_run_at = ?, lease_token = NULL, lease_until = 0
        WHERE id = 1 AND lease_token = ?
      `).bind(checkedAt, plan.key, now + activeCollectionIntervalMs, leaseToken),
    ]);
    if (!saved.at(-1)?.meta.changes) return { collected: false };
    const successCount = results.filter((result) => !("error" in result)).length;
    return { collected: true, checkedAt, successCount, failedCount: results.length - successCount };
  } catch (error) {
    await db.prepare("UPDATE news_collection_run SET lease_token = NULL, lease_until = ? WHERE id = 1 AND lease_token = ?")
      .bind(Date.now() + activeCollectionIntervalMs, leaseToken).run();
    throw error;
  }
}
