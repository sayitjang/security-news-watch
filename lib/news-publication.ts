import { readArticlePage } from "./article-text";

export function kmibArticleUrl(value: string) {
  const url = URL.parse(value);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port
    || !["kmib.co.kr", "www.kmib.co.kr"].includes(url.hostname)
    || !/^\/article\/\d+\/?$/.test(url.pathname)) return null;

  return new URL(url.pathname.replace(/\/$/, ""), "https://www.kmib.co.kr");
}

export async function kmibPublicationDates(articleUrls: Iterable<URL>, origin: string) {
  const dates = new Map<string, string>();
  const unreadable = new Set<string>();
  const queue = Array.from(new Set(Array.from(articleUrls, (url) => url.href))).values();
  // Only inspect recent, matching articles and keep collection within a fixed time budget.
  const signal = AbortSignal.timeout(4000);
  const cache = typeof caches === "undefined" ? undefined : (caches as CacheStorage & { default?: Cache }).default;
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (const href of queue) {
      if (signal.aborted) break;
      const url = new URL(href);
      const cacheKey = new URL(`/api/news/publication-date/v1/kmib/${url.pathname.split("/").pop()}`, origin).href;
      const cached = await cache?.match(cacheKey).catch(() => undefined);
      const publishedAt = cached ? await cached.text().catch(() => null) : await readKmibPublishedAt(url, signal, unreadable);
      const timestamp = publishedAt ? Date.parse(publishedAt) : NaN;
      if (!publishedAt || !Number.isFinite(timestamp) || timestamp > Date.now()) continue;
      dates.set(href, publishedAt);
      if (!cached) {
        await cache?.put(cacheKey, new Response(publishedAt, { headers: { "Cache-Control": "public, max-age=1800" } })).catch(() => undefined);
      }
    }
  }));
  if (unreadable.size) console.warn("KMIB publication metadata unavailable", [...unreadable].join(", "));
  return dates;
}

async function readKmibPublishedAt(url: URL, signal: AbortSignal, unreadable: Set<string>) {
  try {
    const page = await fetch(url, { redirect: "manual", headers: { Accept: "text/html", "Accept-Language": "ko-KR,ko;q=0.9", "User-Agent": "SecurityWatch/1.0 RSS reader" }, signal });
    if (!page.ok || !page.headers.get("content-type")?.includes("text/html")) {
      unreadable.add(page.ok ? "unexpected content type" : `HTTP ${page.status}`);
      await page.body?.cancel();
      return null;
    }
    if (!page.body) {
      unreadable.add("empty response");
      return null;
    }
    const html = await readArticlePage(page.body);
    const head = html?.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1] ?? "";
    for (const [tag] of head.matchAll(/<meta\s+[^>]*>/gi)) {
      if (!/\sproperty\s*=\s*["']article:published_time["']/i.test(tag)) continue;
      const value = tag.match(/\scontent\s*=\s*(["'])(.*?)\1/i)?.[2].trim() ?? "";
      if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) continue;
      const timestamp = Date.parse(value);
      if (Number.isFinite(timestamp)) return new Date(timestamp).toISOString();
    }
    unreadable.add(html ? "missing publication date" : "page too large");
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    unreadable.add(/too many subrequests/i.test(message) ? "worker subrequest limit" : error instanceof Error ? error.name : "request failed");
  }
  return null;
}
