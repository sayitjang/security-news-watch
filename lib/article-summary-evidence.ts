import type { SummaryHeadline, SummaryInput } from "./article-summary-access";
import { extractArticleText } from "./article-text";
import { bingUrl, collect } from "./news-feeds";
import { createNewsMatcher } from "./news-search";

const stopWords = new Set("the a an another and or of to for on in with as by from is are was were has have new after over 에서 대한 관련 대해".split(" "));
const terms = (title: string) => new Set((title.normalize("NFKC").toLowerCase()
  .replace(/\b(?:rce|remote code execution)\b/g, "rce")
  .replace(/\bzero[ -]day\b/g, "vulnerability")
  .replace(/\b(?:exploits?|exploited|exploiting|exploitation)\b/g, "exploited")
  .replace(/\b(?:patches|patched|patching)\b/g, "patch")
  .replace(/\b(?:issues?|issued|releases?|released)\b/g, "release")
  .match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length >= 2 && !stopWords.has(word)));
const cveIds = (title: string) => [...new Set(title.toUpperCase().match(/\bCVE-\d{4}-\d{4,19}\b/g) ?? [])];
const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");

function matchScore(original: SummaryHeadline, candidate: SummaryHeadline) {
  if (host(original.url) === host(candidate.url)) return 0;
  if (!(Math.abs(Date.parse(original.publishedAt) - Date.parse(candidate.publishedAt)) <= 3 * 86400_000)) return 0;
  const originalCves = cveIds(original.title);
  const candidateCves = cveIds(candidate.title);
  if (originalCves.length && candidateCves.length) {
    if (originalCves.length === 1 && candidateCves.length === 1) return originalCves[0] === candidateCves[0] ? 2 : 0;
    return 0;
  }
  const a = terms(original.title);
  const b = terms(candidate.title);
  const overlap = [...a].filter((word) => b.has(word)).length;
  const score = (2 * overlap) / (a.size + b.size);
  return overlap >= 5 && score >= 0.72 ? score : 0;
}

export function matchingHeadlines(original: SummaryHeadline, articles: SummaryHeadline[]) {
  const matched = articles.map((article) => ({ article, score: matchScore(original, article) }))
    .filter(({ score }) => score > 0).sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  return matched.filter(({ article }) => {
    const publisher = host(article.url);
    if (seen.has(publisher)) return false;
    seen.add(publisher);
    return true;
  }).slice(0, 2).map(({ article: { url, title, source, publishedAt } }) => ({ url, title, source, publishedAt }));
}

type Evidence =
  | { basis: "original" | "rss" | "title"; text: string }
  | { basis: "related"; text: string; source: { name: string; url: string } };

async function officialNotice(title: string, signal: AbortSignal) {
  const ids = cveIds(title);
  if (ids.length !== 1) return null;
  const [id] = ids;
  const response = await fetch(`https://cveawg.mitre.org/api/cve/${id}`, { signal, redirect: "error" });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const data = await response.json() as { cveMetadata?: { cveId?: string; state?: string }; containers?: { cna?: { title?: string; descriptions?: { lang: string; value: string }[] } } };
  const cna = data.containers?.cna;
  const description = cna?.descriptions?.find(({ lang }) => /^en(?:-|$)/i.test(lang))?.value;
  if (data.cveMetadata?.cveId !== id || data.cveMetadata.state !== "PUBLISHED" || !description || description.trim().length < 100) return null;
  return { basis: "related", text: `${id}\n${cna?.title ?? ""}\n${description}`, source: { name: `CVE Program 공식 공지 · ${id}`, url: `https://www.cve.org/CVERecord?id=${id}` } } as const;
}

async function relatedArticle(input: SummaryInput, signal: AbortSignal) {
  const originalCves = cveIds(input.title);
  const read = async (sources: SummaryHeadline[]) => {
    const results = await Promise.all(sources.map(async (source) => {
      const article = await extractArticleText(source.url, signal).catch(() => null);
      if (!article || host(input.url) === host(article.url)) return null;
      if (originalCves.length) {
        const articleCves = new Set(cveIds(article.text));
        if (!originalCves.some((id) => articleCves.has(id))) return null;
      }
      return { basis: "related", text: article.text, source: { name: source.source, url: article.url } } as const;
    }));
    return results.find((article) => article !== null) ?? null;
  };
  const fromDashboard = await read(matchingHeadlines(input, input.related));
  if (fromDashboard || signal.aborted) return fromDashboard;
  const region = /[가-힣]/.test(input.title) ? "KR" : "INTL";
  const result = await collect({ name: "관련 보도 검색", region, url: bingUrl(input.title.slice(0, 150), region), securityFeed: true }, createNewsMatcher({}), signal)
    .catch(() => null);
  return result ? read(matchingHeadlines(input, result.articles)) : null;
}

export async function findSummaryEvidence(input: SummaryInput): Promise<Evidence> {
  const article = await extractArticleText(input.url).catch(() => null);
  if (article) return { basis: "original", text: article.text };
  const rssText = input.rssText.trim();
  if (rssText.length >= 160) return { basis: "rss", text: rssText };
  const signal = AbortSignal.timeout(16_000);
  const [official, related] = await Promise.all([
    officialNotice(input.title, signal).catch(() => null),
    relatedArticle(input, signal).catch(() => null),
  ]);
  const fallback = related ?? official;
  return fallback ?? { basis: "title", text: input.title };
}
