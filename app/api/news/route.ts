import { NextResponse } from "next/server";
import { env, waitUntil } from "cloudflare:workers";
import { articleSummarySigningKey, signArticleSummary, summaryTextLimit, type SummaryHeadline } from "@/lib/article-summary-access";
import { matchingHeadlines } from "@/lib/article-summary-evidence";
import { activeCollectionIntervalMs, collectionIntervalMs, newsWindowMs, readCollectionPlan, readCollectionSnapshot, runNewsCollection, type CollectedFeed, type FeedResult } from "@/lib/news-collection";

export async function GET(request: Request) {
  const db = env.DB;
  if (!db) return NextResponse.json({ error: "뉴스 저장소에 연결하지 못했습니다." }, { status: 503 });
  const [plan, { run, feeds }] = await Promise.all([readCollectionPlan(db), readCollectionSnapshot(db)]);
  const { sources, jobs, key: planKey } = plan;
  const now = Date.now();
  let refreshAfterMs: number | undefined;
  if (new URL(request.url).searchParams.get("watch") === "1") {
    const dueAt = run?.checked_at ? Date.parse(run.checked_at) + activeCollectionIntervalMs : now;
    const availableAt = Math.max(dueAt, run?.lease_until ?? 0);
    refreshAfterMs = Math.max(1000, Math.min(activeCollectionIntervalMs, availableAt - now));

    if (availableAt <= now) {
      refreshAfterMs = 5000;
      waitUntil(runNewsCollection(db, new URL(request.url).origin, { backgroundPlan: plan }).then((result) => {
        if (result.collected) console.info("Viewer-triggered RSS collection saved", result.checkedAt, result.successCount, result.failedCount);
      }).catch((error) => {
        console.error("Viewer-triggered RSS collection failed", error instanceof Error ? error.message : "Unknown error");
      }));
    } else if (run?.collecting && run.lease_until > now) {
      refreshAfterMs = 5000;
    }
  }
  const recentSince = now - newsWindowMs;
  const feedResults = jobs.map(({ key, label }): FeedResult => {
    const saved = feeds.get(key);
    if (!saved) return { articles: [], label, error: "첫 수집 대기", checkedAt: "" };
    return { ...saved, articles: saved.articles.filter(({ publishedAt }) => {
      const timestamp = Date.parse(publishedAt);
      return timestamp >= recentSince && timestamp <= now;
    }) };
  });
  const grouped = sources.map((): FeedResult[] => []);
  jobs.forEach(({ sourceIndex }, index) => grouped[sourceIndex].push(feedResults[index]));
  const results = grouped.map(([primary, ...additional]) => {
    const usable = [primary, ...additional].filter((result): result is CollectedFeed => !("error" in result));
    const selected = usable.find((result) => result.articles.length) ?? usable[0];
    const supplemental = [...new Set(additional.filter(({ articles }) => articles.length > 0).map(({ label }) => label))];
    const allResults = [primary, ...additional];
    const collectedAt = allResults.map((result) => result.collectedAt ?? "").sort().at(-1) || undefined;
    const articles = allResults.flatMap((result) => result.articles);
    const stale = allResults.some((result) => "error" in result && result.articles.length > 0);
    if (!selected) return { ...primary, articles, supplemental, collectedAt, stale };
    return {
      ...selected,
      via: selected.via ?? ("error" in primary ? selected.label : undefined),
      primaryError: "error" in primary ? primary.error : primary.primaryError,
      articles,
      collectedAt: collectedAt ?? selected.collectedAt,
      stale,
      supplemental,
    };
  });

  type Article = (typeof results)[number]["articles"][number] & { collectionSourceIds: string[]; summaryToken?: string; related?: SummaryHeadline[] };
  const byTitle = new Map<string, Article>();
  const byUrl = new Map<string, Article>();
  const uniqueArticles: Article[] = [];
  results.forEach(({ articles: items }, index) => {
    const sourceId = sources[index].id;
    for (const item of items) {
      const titleKey = item.title.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      let article = byTitle.get(titleKey) || byUrl.get(item.url);
      if (!article) {
        article = { ...item, collectionSourceIds: [] };
        uniqueArticles.push(article);
      } else {
        article.koreaRelated ||= item.koreaRelated;
        article.northKorea ||= item.northKorea;
        article.cves = [...new Set([...article.cves, ...item.cves])].slice(0, 3);
      }
      if (!article.collectionSourceIds.includes(sourceId)) article.collectionSourceIds.push(sourceId);
      byTitle.set(titleKey, article);
      byUrl.set(item.url, article);
    }
  });
  const counts = new Map<string, number>();
  for (const article of uniqueArticles) {
    for (const id of article.collectionSourceIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const sourceStatus = results.map((result, index) => {
    const { id, name, region } = sources[index];
    const { httpStatus, checkedAt, supplemental, collectedAt, stale } = result;
    const count = counts.get(id) ?? 0;
    if ("error" in result) return { id, name, region, ok: false, count, error: result.error, httpStatus, checkedAt, collectedAt, stale };
    const { via, primaryError } = result;
    return { id, name, region, ok: true, count, via, primaryError, httpStatus, checkedAt, collectedAt, supplemental, stale };
  });
  const articles = uniqueArticles.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (apiKey && articles.length) {
    const key = await articleSummarySigningKey(apiKey);
    const headlines = results.flatMap(({ articles }) => articles);
    await Promise.all(articles.map(async (article) => {
      const { url, title, source, publishedAt } = article;
      if (!URL.canParse(url) || url.length > 2000) return;
      const rssText = (article.summary || article.excerpt || "").slice(0, summaryTextLimit);
      const related = rssText.length < 160 ? matchingHeadlines(article, headlines) : [];
      if (related.length) article.related = related;
      article.summaryToken = await signArticleSummary(key, { url, title, source, publishedAt, rssText, related });
    }));
  }
  const warning = !run?.checked_at ? "서버의 첫 뉴스 수집을 기다리는 중입니다."
    : now - Date.parse(run.checked_at) >= 2 * collectionIntervalMs ? "최근 서버 수집이 지연되어 마지막으로 저장한 기사를 표시합니다."
    : run.completed_key !== planKey ? "변경한 수집 설정은 다음 서버 수집부터 반영됩니다."
    : articles.length ? "" : sourceStatus.some((source) => source.ok)
      ? "최근 4일 이내의 관련 기사를 찾지 못했습니다."
      : "뉴스 제공처에 연결하지 못했습니다. 다음 서버 수집에서 다시 시도합니다.";
  return NextResponse.json({ articles, sources: sourceStatus, warning, checkedAt: run?.checked_at, refreshAfterMs }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
