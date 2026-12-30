import type { Category, createNewsMatcher } from "./news-search";

type Region = "KR" | "INTL";
type FeedFormat = "chosun-section";
type Source = {
  name: string;
  url: string;
  region: Region;
  category?: Category;
  securityFeed?: boolean;
  focus?: "korea" | "nk";
  fallbackQuery?: string;
  publisherDomain?: string;
  format?: FeedFormat;
};
type SupplementalFeed = { url: string; label: string; category?: Category; securityFeed?: boolean; format?: FeedFormat };
type PublisherSource = Source & { supplementalFeeds?: SupplementalFeed[]; registeredFeedUrl?: string };
export type CollectionSource = PublisherSource & { id: string };

export function bingUrl(query: string, region: Region) {
  return `https://www.bing.com/news/search?${new URLSearchParams({ q: query, format: "rss", setlang: region === "KR" ? "ko-KR" : "en-US" })}`;
}

function publisherSearch(domain: string, keyword: string, securityFeed?: boolean): SupplementalFeed {
  return { url: bingUrl(`site:${domain} ${keyword}`, "KR"), label: "Bing 뉴스", securityFeed };
}

export const defaultFeeds: PublisherSource[] = [
  { name: "보안뉴스", url: "https://cdn.boannews.com/rss/gn_rss_allArticle.xml", region: "KR", securityFeed: true,
    registeredFeedUrl: "https://www.boannews.com/rss/allArticle.xml" },
  { name: "데일리시큐", url: "https://www.dailysecu.com/rss/allArticle.xml", region: "KR", securityFeed: true },
  { name: "안랩 ASEC", url: "https://asec.ahnlab.com/ko/feed/", region: "KR", securityFeed: true },
  { name: "KISA 보호나라", url: "https://www.boho.or.kr/kr/rss.do?bbsId=B0000133", region: "KR", securityFeed: true, category: "hacking" },
  { name: "이스트시큐리티 알약 블로그", url: "https://blog.alyac.co.kr/rss", region: "KR", securityFeed: true },
  { name: "경향신문", url: "https://www.khan.co.kr/rss/rssdata/total_news.xml", region: "KR", publisherDomain: "khan.co.kr",
    supplementalFeeds: [publisherSearch("khan.co.kr", "해킹")] },
  { name: "조선일보", url: "https://www.chosun.com/arc/outboundfeeds/rss/?outputType=xml", region: "KR", publisherDomain: "chosun.com",
    supplementalFeeds: [
      { url: "https://www.chosun.com/arc/outboundfeeds/rss/category/national/?outputType=xml", label: "사회 RSS" },
      { url: "https://www.chosun.com/arc/outboundfeeds/rss/category/economy/?outputType=xml", label: "경제 RSS" },
      { url: "https://www.chosun.com/national/incident/", label: "사건사고 목록", format: "chosun-section" },
      publisherSearch("chosun.com", "개인정보 유출"),
    ] },
  { name: "매일경제", url: "https://www.mk.co.kr/rss/40300001/", region: "KR", publisherDomain: "mk.co.kr",
    supplementalFeeds: [publisherSearch("mk.co.kr", "해킹"), publisherSearch("mk.co.kr", "개인정보 유출")] },
  { name: "동아일보 · IT/의학", url: "https://rss.donga.com/science.xml", region: "KR" },
  { name: "한국경제 · IT", url: "https://www.hankyung.com/feed/it", region: "KR", publisherDomain: "hankyung.com",
    supplementalFeeds: [
      { url: "https://www.hankyung.com/feed/economy", label: "경제 RSS" },
      publisherSearch("hankyung.com", "개인정보 유출"),
    ] },
  { name: "국민일보", url: "https://www.kmib.co.kr/rss/data/kmibRssAll.xml", region: "KR", publisherDomain: "kmib.co.kr",
    supplementalFeeds: [
      { url: "https://www.kmib.co.kr/rss/data/kmibEcoRss.xml", label: "경제 RSS" },
      publisherSearch("kmib.co.kr", "해킹 개인정보 유출"),
    ] },
  { name: "전자신문", url: "https://rss.etnews.com/Section901.xml", region: "KR" },
  { name: "연합뉴스", url: "https://www.yna.co.kr/rss/news.xml", region: "KR", publisherDomain: "yna.co.kr",
    supplementalFeeds: [
      { url: "https://www.yna.co.kr/rss/industry.xml", label: "산업 RSS" },
      { url: "https://www.yna.co.kr/rss/economy.xml", label: "경제 RSS" },
      { url: "https://www.yna.co.kr/rss/society.xml", label: "사회 RSS" },
      { url: "https://www.yna.co.kr/rss/northkorea.xml", label: "북한 RSS" },
    ] },
  { name: "뉴시스 · IT·바이오", url: "https://www.newsis.com/RSS/health.xml", region: "KR" },
  { name: "데이터넷", url: "https://www.datanet.co.kr/rss/allArticle.xml", region: "KR" },
  { name: "테크M", url: "https://www.techm.kr/rss/allArticle.xml", region: "KR" },
  { name: "블로터", url: "https://cdn.bloter.net/rss/gns_allArticle.xml", region: "KR" },
  { name: "AI타임스", url: "https://cdn.aitimes.com/rss/gn_rss_allArticle.xml", region: "KR" },
  { name: "디지털타임스 · IT·바이오", url: "https://www.dt.co.kr/rss/google/ict", region: "KR", publisherDomain: "dt.co.kr",
    fallbackQuery: "site:dt.co.kr 해킹", supplementalFeeds: [
      publisherSearch("dt.co.kr", "개인정보 유출"),
      publisherSearch("dt.co.kr", "회원정보 해킹"),
      publisherSearch("dt.co.kr", "랜섬웨어"),
      publisherSearch("dt.co.kr", "보안주 해킹", true),
    ] },
  { name: "디지털데일리", url: "https://www.ddaily.co.kr/rss.xml", region: "KR" },
  { name: "아이뉴스24 · IT", url: "https://rss.inews24.com/rss/news_it.xml", region: "KR" },
  { name: "지디넷코리아", url: "https://zdnet.co.kr/feed/", region: "KR" },
  { name: "BleepingComputer", url: "https://www.bleepingcomputer.com/feed/", region: "INTL", securityFeed: true, fallbackQuery: "site:bleepingcomputer.com", publisherDomain: "bleepingcomputer.com" },
  { name: "The Hacker News", url: "https://thehackernews.com/feeds/posts/default?alt=rss&redirect=false", region: "INTL", securityFeed: true },
  { name: "SecurityWeek", url: "https://www.securityweek.com/feed/", region: "INTL", securityFeed: true },
  { name: "The Record", url: "https://therecord.media/feed", region: "INTL", securityFeed: true },
  { name: "Dark Reading", url: "https://www.darkreading.com/rss.xml", region: "INTL", securityFeed: true },
  { name: "Infosecurity Magazine", url: "https://www.infosecurity-magazine.com/rss/news/", region: "INTL", securityFeed: true },
  { name: "미국 CISA", url: "https://www.cisa.gov/cybersecurity-advisories/all.xml", region: "INTL", securityFeed: true, category: "hacking" },
  { name: "Krebs on Security", url: "https://krebsonsecurity.com/feed/", region: "INTL", securityFeed: true },
  { name: "Cisco Talos", url: "https://blog.talosintelligence.com/rss/", region: "INTL", securityFeed: true },
  { name: "Microsoft Security Blog", url: "https://www.microsoft.com/en-us/security/blog/feed/", region: "INTL", securityFeed: true },
  { name: "Palo Alto Networks Unit 42", url: "https://unit42.paloaltonetworks.com/feed/", region: "INTL", securityFeed: true },
  { name: "Kaspersky Securelist", url: "https://securelist.com/feed/", region: "INTL", securityFeed: true },
];

export const focusFeeds: CollectionSource[] = ([
  { name: "해외의 한국 관련 검색 · 사이버 보안", query: "South Korea cybersecurity", region: "INTL", focus: "korea" },
  { name: "해외의 한국 관련 검색 · 정보 유출", query: "South Korea data breach", region: "INTL", focus: "korea" },
  { name: "북한 위협 검색 · 해외 해킹", query: "North Korean hackers", region: "INTL", focus: "nk" },
  { name: "북한 위협 검색 · 해외 사이버 공격", query: "North Korea cyber attack", region: "INTL", focus: "nk" },
  { name: "북한 위협 검색 · 국내", query: "북한 해킹", region: "KR", focus: "nk" },
] as const).map(({ query, ...source }) => ({
  ...source,
  id: `focus:${query}`,
  url: bingUrl(query, source.region),
}));

export const readerHeaders = {
  "User-Agent": "SecurityWatch/1.0 RSS reader",
  Accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8",
};
function classify(title: string): Category | null {
  if (/개인정보|고객정보|회원정보|정보\s*유출|프라이버시|privacy|data\s*(?:breach|leak|sharing)|personal\s*data|gdpr/i.test(title)) return "privacy";
  if (/악성코드|멀웨어|랜섬웨어|스미싱|피싱|트로이목마|백도어|malware|ransomware|phishing|infostealer|spyware|trojan|backdoor|botnet/i.test(title)) return "malware";
  if (/해킹|해커|사이버|침해|취약점|보안|공격|hacking|hackers?|cyber|security|vulnerabilit|exploit|zero.day|0.day|cve-\d{4}-\d{4,}/i.test(title)) return "hacking";
  return null;
}
function decode(value: string) {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code: string) => {
      const point = code[0].toLowerCase() === "x" ? Number.parseInt(code.slice(1), 16) : Number.parseInt(code, 10);
      return Number.isInteger(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
    })
    .replace(/&(?:amp|quot|apos|lt|gt|nbsp);/gi, (entity) => ({ "&amp;": "&", "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">", "&nbsp;": " " })[entity.toLowerCase()] || entity)
    .trim();
}
function field(xml: string, tag: string) { return decode(xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"))?.[1] ?? ""); }
function clean(value: string, limit?: number) { return decode(value.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, limit); }
function parseDate(value: string, region: Region) {
  const raw = /^\d{4}-\d{2}-\d{2}$/.test(value) && region === "KR" ? `${value}T00:00:00+09:00`
    : region === "KR" && value && !/(?:[+-]\d{2}:?\d{2}|Z|GMT|UTC)\s*$/i.test(value) ? `${value} +0900` : value;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
function articleTags(title: string, excerpt: string, region: Region) {
  const text = `${title} ${excerpt}`;
  const northNames = /\b(?:north(?:\s+|-)korea(?:n)?|n\.\s*korea(?:n)?|dprk|pyongyang)\b|북한|북조선|평양|(?:^|\s)北(?=\s|의|과|도)/i;
  const northGroups = /\b(?:lazarus|kimsuky|andariel|apt\s*3[78]|scarcruft|konni|diamond sleet|ruby sleet|sapphire sleet|jade sleet|moonstone sleet|famous chollima|labyrinth chollima|contagious interview)\b|라자루스|김수키|안다리엘|스카크러프트/i;
  const cyberThreat = /해킹|해커|악성코드|랜섬웨어|사이버|침해|피싱|스미싱|공급망\s*공격|정보\s*유출|(?:\bhack\w*|\bcyber\w*|malware|ransomware|phishing|data breach|credential theft|threat actor|crypto theft|IT workers?|crypto\w*\s+heist)/i;
  const northKorea = cyberThreat.test(text) && (northNames.test(text) || northGroups.test(text));
  const southText = text.replace(new RegExp(northNames.source, "gi"), " ");
  const koreaRelated = region === "INTL" && /대한민국|한국|남한|서울|부산|삼성|안랩|카카오|쿠팡|\b(?:south\s+korea(?:n)?|republic\s+of\s+korea|seoul|busan|kisa|krcert|samsung|ahnlab|naver|kakao|coupang|shinhan|kookmin|hyundai|hancom|raon\s?secure|lg\s+(?:energy\s+solution|electronics|uplus)|sk\s+(?:telecom|hynix))\b|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.kr\b/i.test(southText);
  const cves = [...new Set((text.match(/CVE-\d{4}-\d{4,}/gi) || []).map((id) => id.toUpperCase()))].slice(0, 3);
  return { koreaRelated, northKorea, cves };
}
function isDomain(hostname: string, domain: string) {
  const host = hostname.replace(/\.$/, "");
  return host === domain || host.endsWith(`.${domain}`);
}

export function isCollectionFeedUrl(url: URL) {
  return url.protocol === "https:" && !isDomain(url.hostname, "news.google.com");
}

function isBingRss(url: URL) {
  return isDomain(url.hostname, "bing.com") && url.pathname === "/news/search" && url.searchParams.get("format") === "rss";
}

function publisherRegion(publisher: string, url: URL, title: string, fallback: Region): Region {
  if (url.hostname.endsWith(".kr") || /연합뉴스|코리아헤럴드|매일경제|헤럴드경제|머니투데이|파이낸셜뉴스|조선일보|중앙일보|동아일보|한겨레|\b(?:yonhap|korea herald|korea times|korea joongang daily|herald business|money today|chosun|korea economic daily)\b/i.test(publisher)
    || ["koreaherald.com", "koreajoongangdaily.joins.com", "fnnews.com", "heraldcorp.com", "mt.co.kr", "chosun.com", "hani.co.kr", "donga.com", "etnews.com"].some((domain) => isDomain(url.hostname, domain))) return "KR";
  return /[가-힣]/.test(publisher) && /[가-힣]/.test(title) ? "KR" : fallback;
}

export function isNewsFeedXml(xml: string) {
  return /^\s*(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<(?:rss|feed|rdf:RDF)(?:\s|>)/i.test(xml);
}

type NewsMatcher = ReturnType<typeof createNewsMatcher>;

function feedArticle(source: Source, matchNews: NewsMatcher, title: string, url: string, publishedAt: string, summary: string, publisher: string, region: Region) {
  const description = summary.slice(0, 8000);
  const matches = matchNews(title, description);
  const category = source.securityFeed || source.focus
    ? matches[0] || classify(title) || classify(description) || source.category
    : source.category && matches.includes(source.category) ? source.category : matches[0];
  if (!category) return [];
  const tags = articleTags(title, description, region);
  if ((source.focus === "korea" && !tags.koreaRelated) || (source.focus === "nk" && !tags.northKorea)) return [];
  return [{ title, url, source: publisher, publishedAt, category, region, excerpt: description.slice(0, 260), summary, ...tags }];
}

function parseFeed(xml: string, source: Source, feedUrl: URL, fromBing: boolean, matchNews: NewsMatcher) {
  if (!isNewsFeedXml(xml)) throw new Error("RSS 형식 오류");
  return [...xml.matchAll(/<(?:item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/(?:item|entry)>/gi)].slice(0, 250).flatMap((match) => {
    const item = match[1];
    const publisher = fromBing && !source.publisherDomain ? clean(field(item, "News:Source"), 100) || "언론사" : source.name;
    const fullTitle = clean(field(item, "title"), 500);
    const title = fullTitle.endsWith(` - ${publisher}`) ? fullTitle.slice(0, -publisher.length - 3) : fullTitle;
    if (!title) return [];
    const link = field(item, "link") || decode([...item.matchAll(/<link\b([^>]+)>/gi)]
      .map((entry) => entry[1]).find((attributes) => !/\brel=["'](?!alternate["'])/i.test(attributes) && /\bhref=/i.test(attributes))
      ?.match(/\bhref=["']([^"']+)["']/i)?.[1] || "");
    if (!link) return [];
    let articleUrl: URL;
    try {
      const wrapper = new URL(link, feedUrl);
      articleUrl = fromBing && isDomain(wrapper.hostname, "bing.com") ? new URL(wrapper.searchParams.get("url") || "") : wrapper;
      if (articleUrl.protocol === "http:") articleUrl.protocol = "https:";
      if (!isCollectionFeedUrl(articleUrl) || isDomain(articleUrl.hostname, "bing.com") || isDomain(articleUrl.hostname, "msn.com") || /\bmsn(?:\.com)?\b/i.test(publisher)) return [];
      if (isDomain(articleUrl.hostname, "darkreading.com") && /^\/events(?:\/|$)/i.test(articleUrl.pathname)) return [];
      if (source.publisherDomain && !isDomain(articleUrl.hostname, source.publisherDomain)) return [];
    } catch { return []; }
    const region = fromBing && !source.publisherDomain ? publisherRegion(publisher, articleUrl, title, source.region) : source.region;
    const publishedAt = parseDate(field(item, "pubDate") || field(item, "dc:date") || field(item, "published") || field(item, "updated"), region);
    if (!publishedAt) return [];
    const descriptionText = clean(field(item, "description") || field(item, "summary"));
    const contentText = clean(field(item, "content:encoded") || field(item, "content"));
    const summary = contentText.length > descriptionText.length ? contentText : descriptionText;
    return feedArticle(source, matchNews, title, articleUrl.href, publishedAt, summary, publisher, region);
  });
}

function parseChosunSection(html: string, source: Source, pageUrl: URL, matchNews: NewsMatcher) {
  const metadata = html.match(/<script\b[^>]*\bid=["']fusion-metadata["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  const cacheText = metadata?.match(/Fusion\.contentCache\s*=\s*([\s\S]*?);\s*Fusion\.layout\s*=/)?.[1];
  if (!cacheText || !isDomain(pageUrl.hostname, "chosun.com")) throw new Error("사건사고 목록 형식 오류");
  // Arc PageBuilder embeds the public section's article metadata as JSON.
  type SectionItem = { headlines?: { basic?: unknown }; canonical_url?: unknown; display_date?: unknown; description?: { basic?: unknown } };
  const cache = JSON.parse(cacheText) as { "story-feed"?: Record<string, { data?: { content_elements?: SectionItem[] } }> } | null;
  const lists = Object.values(cache?.["story-feed"] ?? {}).flatMap(({ data }) => Array.isArray(data?.content_elements) ? [data.content_elements] : []);
  if (!lists.length) throw new Error("사건사고 목록 형식 오류");
  return lists.flat().slice(0, 100).flatMap((item) => {
    const { headlines, canonical_url: path, display_date: date, description } = item ?? {};
    if (typeof headlines?.basic !== "string" || typeof path !== "string" || !path.startsWith("/national/incident/") || typeof date !== "string") return [];
    const title = clean(headlines.basic, 500);
    const publishedAt = parseDate(date, source.region);
    const url = URL.parse(path, pageUrl);
    if (!title || !publishedAt || !url || url.origin !== pageUrl.origin || !url.pathname.startsWith("/national/incident/")) return [];
    const summary = typeof description?.basic === "string" ? clean(description.basic, 8000) : "";
    return feedArticle(source, matchNews, title, url.href, publishedAt, summary, source.name, source.region);
  });
}

export class FeedReadError extends Error {
  constructor(message: string, readonly httpStatus?: number) {
    super(message);
  }
}

async function readFeed(source: Source, url: string, matchNews: NewsMatcher, timeout = 9000, signal?: AbortSignal) {
  let httpStatus: number | undefined;
  try {
    const response = await fetch(url, {
      headers: readerHeaders,
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
    httpStatus = response.status;
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`RSS ${response.status}`);
    }
    const feedUrl = new URL(response.url || url);
    const fromBing = isBingRss(new URL(url));
    if (!isCollectionFeedUrl(feedUrl) || (isDomain(feedUrl.hostname, "bing.com") && !fromBing)) {
      await response.body?.cancel();
      throw new Error("원천 RSS 주소를 확인해 주세요.");
    }
    const body = await response.text();
    const articles = source.format === "chosun-section" ? parseChosunSection(body, source, feedUrl, matchNews) : parseFeed(body, source, feedUrl, fromBing, matchNews);
    return { articles, httpStatus, collectedAt: new Date().toISOString() };
  } catch (error) {
    const message = error instanceof Error
      ? (error.name === "TimeoutError" || error.name === "AbortError" ? "시간 초과" : error.message)
      : "연결 실패";
    throw new FeedReadError(message, httpStatus);
  }
}

type FeedResult = Awaited<ReturnType<typeof readFeed>> & { via?: string; primaryError?: string };

export async function collect(source: Source, matchNews: NewsMatcher, signal?: AbortSignal): Promise<FeedResult> {
  try {
    return await readFeed(source, source.url, matchNews, source.fallbackQuery ? 5500 : 9000, signal);
  } catch (error) {
    if (!source.fallbackQuery) throw error;
    const primaryError = error instanceof Error ? error.message : "연결 실패";
    try {
      const result = await readFeed(source, bingUrl(source.fallbackQuery, source.region), matchNews, 9000, signal);
      return { ...result, via: "Bing 뉴스", primaryError };
    } catch (fallbackError) {
      const message = fallbackError instanceof Error ? fallbackError.message : "연결 실패";
      throw new FeedReadError(
        `${primaryError} / ${message}`,
        (fallbackError instanceof FeedReadError ? fallbackError.httpStatus : undefined)
          ?? (error instanceof FeedReadError ? error.httpStatus : undefined),
      );
    }
  }
}
