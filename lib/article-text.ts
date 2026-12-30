const publisherDomains = [
  "asec.ahnlab.com", "bleepingcomputer.com", "boannews.com", "boho.or.kr",
  "cisa.gov", "dailysecu.com", "darkreading.com", "donga.com", "etnews.com",
  "fnnews.com", "hani.co.kr", "infosecurity-magazine.com", "kmib.co.kr",
  "krcert.or.kr", "krebsonsecurity.com", "newsis.com", "securityweek.com",
  "thehackernews.com", "therecord.media", "yna.co.kr", "zdnet.co.kr",
  "news.sbs.co.kr", "news.kbs.co.kr", "imnews.imbc.com", "ytn.co.kr",
  "news1.kr", "einfomax.co.kr", "yna.kr", "hankyung.com", "kyeonggi.com",
  "aitimes.com", "blog.alyac.co.kr", "bloter.net", "blog.talosintelligence.com",
  "chosun.com", "datanet.co.kr", "ddaily.co.kr", "dt.co.kr", "inews24.com",
  "khan.co.kr", "microsoft.com", "mk.co.kr", "securelist.com", "techm.kr",
  "unit42.paloaltonetworks.com",
  "apnews.com", "reuters.com", "techcrunch.com", "cyberscoop.com",
  "cybersecuritynews.com", "msrc.microsoft.com",
];

function allowedPublisher(url: URL) {
  return url.protocol === "https:" && !url.username && !url.password && !url.port
    && publisherDomains.includes(url.hostname.replace(/^www\./, ""));
}

async function fetchPublisher(url: URL, signal: AbortSignal) {
  for (let redirects = 0; redirects < 4 && allowedPublisher(url); redirects++) {
    const result = await fetch(url, {
      redirect: "manual",
      signal,
      headers: { Accept: "text/html", "User-Agent": "Mozilla/5.0" },
    });
    if (result.status >= 300 && result.status < 400) {
      const location = result.headers.get("location");
      await result.body?.cancel();
      if (!location) return null;
      url = new URL(location, url);
    } else if (result.ok && result.headers.get("content-type")?.includes("text/html")) {
      return { result, url: url.href };
    } else {
      await result.body?.cancel();
      return null;
    }
  }
  return null;
}

export async function extractArticleText(articleUrl: string, signal = AbortSignal.timeout(12000)) {
  const url = new URL(articleUrl);
  if (url.hostname.replace(/^www\./, "") === "donga.com") {
    url.pathname = url.pathname.replace(/\/news\/[^/]+\/article\/all\//, "/news/amp/all/");
  }
  const page = await fetchPublisher(url, signal);
  if (!page?.result.body) return null;
  const html = await readArticlePage(page.result.body);
  if (!html) return null;
  const structured = structuredArticleBody(html);
  if (structured) return { text: structured, url: page.url };

  const readableHtml = html.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const publisherSelectors: Record<string, string> = {
    "cisa.gov": ".csaf-imported, .c-field--name-body",
    "dailysecu.com": "#article-view-content-div",
    "boannews.com": "#article-view-content-div",
    "hani.co.kr": ".article-text",
    "kmib.co.kr": "#articleBody",
    "donga.com": ".news_content",
    "kyeonggi.com": ".article_cont_wrap",
    "asec.ahnlab.com": ".entry-content",
    "infosecurity-magazine.com": "#cphContent_pnlArticleBody",
    "securityweek.com": ".zox-post-body, #zox-post-body",
    "therecord.media": ".article__content",
    "bleepingcomputer.com": ".articleBody",
    "thehackernews.com": ".articlebody, .post-body",
    "blog.talosintelligence.com": ".gh-content",
    "securelist.com": ".article__text, .post-content",
  };
  const selector = publisherSelectors[new URL(page.url).hostname.replace(/^www\./, "")];
  const selectors = [
    "[itemprop='articleBody']", "#articleBody", "#article-view-content-div",
    ".article-text", ".news_content", ".article-body", ".article_body",
    ".field--name-body", "#newsct_article",
    "#articleBodyContents", "#articleBodyContent", ".news_end",
    ".article_view", ".article-view-content", ".article-body-content", ".entry-content", ".post-content", ".post-body",
  ];
  const candidates = [...(selector ? [selector] : []), ...selectors, "article p"];
  const buffers = candidates.map((): string[] => []);
  const rewriter = new HTMLRewriter();
  candidates.forEach((candidate, index) => {
    rewriter.on(candidate, {
      text(chunk) { buffers[index].push(chunk.text); },
      element(element) { element.onEndTag(() => { buffers[index].push("\n"); }); },
    });
  });
  const primaryHtml = new URL(page.url).hostname.replace(/^www\./, "") === "cisa.gov"
    ? readableHtml.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? "" : readableHtml;
  const cleanHtml = await new HTMLRewriter().on(
    "nav, footer, aside, .report_box, .article_ad_01, .center_ad, .tag_wrap, .article-writer, .sw-newsletter, .article__categories, .article__pagination",
    { element(element) { element.remove(); } },
  ).transform(new Response(primaryHtml, { headers: { "Content-Type": "text/html; charset=utf-8" } })).text();
  const withParagraphBreaks = cleanHtml.replace(/(<(?:br|\/p|\/li|\/h[1-6])\b[^>]*>)/gi, "$1\n");
  await rewriter.transform(new Response(withParagraphBreaks, { headers: { "Content-Type": "text/html; charset=utf-8" } })).text();
  const text = buffers.map((parts) => normalizeArticleText(parts.join(""))).find(Boolean);
  return text ? { text, url: page.url } : null;
}

export async function readArticlePage(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 2_000_000) {
        await reader.cancel();
        return null;
      }
      chunks.push(decoder.decode(chunk.value, { stream: true }));
    }
  } finally { reader.releaseLock(); }
  return chunks.join("") + decoder.decode();
}

function normalizeArticleText(value: string) {
  const entities: Record<string, string> = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—" };
  const text = value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (encoded, code: string) => {
    if (!code.startsWith("#")) return entities[code.toLowerCase()] ?? encoded;
    const point = code.toLowerCase().startsWith("#x") ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
  }).replace(/\r/g, "").replace(/(?:^|\n)\s*(?:©|ⓒ|Copyright\b|무단\s*전재)\s*[^\n]*/gi, "")
    .replace(/[\t ]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim().slice(0, 24000);
  return text.length >= 160 ? text : "";
}

function structuredArticleBody(html: string) {
  for (const entry of html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const root: unknown = JSON.parse(entry[1].trim());
      const queue: unknown[] = Array.isArray(root) ? [...root] : [root];
      for (let i = 0; i < queue.length && i < 100; i++) {
        const node = queue[i];
        if (!node || typeof node !== "object") continue;
        const data = node as Record<string, unknown>;
        if (Array.isArray(data["@graph"])) queue.push(...data["@graph"].slice(0, 100));
        const types = Array.isArray(data["@type"]) ? data["@type"] : [data["@type"]];
        if (!types.some(type => typeof type === "string" && /(?:Article|BlogPosting)$/i.test(type))) continue;
        if (typeof data.articleBody !== "string") continue;
        const text = normalizeArticleText(data.articleBody.replace(/<[^>]+>/g, " "));
        if (text && !/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/i.test(text)) return text;
      }
    } catch { /* Other structured article blocks may still be usable. */ }
  }
  return "";
}

// A second check for common identifiers, in addition to the user's review.
export function hasContactIdentifiers(text: string) {
  return redactContactIdentifiers(text) !== text;
}

function redactContactIdentifiers(text: string) {
  return text.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b\d{6}[- ]?[1-8]\d{6}\b|(?:\+82[- .]?)?(?:0?1[016789]|0(?:2|[3-6]\d|70))[- .]?\d{3,4}[- .]?\d{4}\b|\b(?:\d{4}[- ]){3}\d{4}\b/gi, "[식별 정보 삭제]");
}

export function privacyCheckedArticle(text: string, automaticallyRedact = false) {
  const cleaned = redactContactIdentifiers(text.normalize("NFKC"));
  const attributedNames = new Set<string>();
  const roles = "기자|교장|교감|총장|교수|과장|대표이사|대표|회장|장관|위원장|원장|연구원|변호사|대변인|이사|기술책임자";
  const surname = "[김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노하곽성차주우구민류나진지엄채원천방공현함변염여추도소석선설마길연방봉표탁]";
  const organizationAliases = new Set(Array.from(cleaned.matchAll(/[가-힣]{2,}(?:학교|대학교|진흥원|연구원|위원회|공사|공단)\(([가-힣]{2,6})\)/g), (match) => match[1]));
  const attributed = new RegExp(`(?<![가-힣])(${surname}[가-힣]{1,2})(?=[ \t]+(?:[가-힣A-Za-z0-9-]{2,20}[ \t]+)?(?:${roles})(?=을|를|은|는|이|가|의|과|도|[^가-힣]|$))`, "g");
  for (const match of cleaned.matchAll(attributed)) {
    if (!organizationAliases.has(match[1])) attributedNames.add(match[1]);
  }
  let redacted = cleaned;
  for (const name of attributedNames) {
    redacted = redacted.replace(new RegExp(`(?<![가-힣])${name}(?=(?:은|는|이|가|의|을|를|과|도)?(?:[^가-힣]|$))`, "g"), "[이름 삭제]");
    redacted = redacted.replace(new RegExp(`(?<![가-힣])${name[0]}(?=[ \t]+(?:${roles})(?:[^가-힣]|[은는이가의를과도]|$))`, "g"), "[이름 삭제]");
  }
  if (automaticallyRedact) {
    const identifiers = /(?:실명|성명|이름|주소|생년월일|계좌번호|카드번호)\s*[:：=]\s*[^\n.!?;。]+|\b\d{1,5}\s+\p{L}+(?:\s+\p{L}+){0,3}\s+(?:Street|St\.|Road|Rd\.|Avenue|Ave\.)\b|[가-힣]{2,4}\s*\(\s*\d{1,3}(?:세|살)?\s*\)|(?:서울|경기|부산|인천|대구|대전|광주|울산|세종)\S*\s+[가-힣0-9]+(?:로|길)\s*\d+(?:-\d+)?/gu;
    return {
      text: redacted.replace(identifiers, "[식별 정보 삭제]")
        .replace(/\b[A-Z][a-z]+(?:[-'][A-Z]?[a-z]+)?\s+[A-Z][a-z]+(?=\s*(?:,|\b(?:said|says|told|wrote|explained)\b))/gu, "[이름 삭제]"),
      needsReview: false,
    };
  }
  const uncertain = /(?:실명|성명|이름|주소|생년월일|계좌번호|카드번호)\s*[:：=]\s*[^\s\[]|\b\d{1,5}\s+\p{L}+(?:\s+\p{L}+){0,3}\s+(?:Street|St\.|Road|Rd\.|Avenue|Ave\.)\b|\b[A-Z][a-z]{1,}(?:[-'][A-Z]?[a-z]+)?\s+[A-Z][a-z]{1,}\b|[가-힣]{2,4}\s*\(\s*\d{1,3}(?:세|살)?\s*\)|(?:서울|경기|부산|인천|대구|대전|광주|울산|세종)\S*\s+[가-힣0-9]+(?:로|길)\s*\d/u;
  return { text: redacted, needsReview: uncertain.test(redacted) };
}
