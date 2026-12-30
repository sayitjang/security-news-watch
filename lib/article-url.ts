export function isGoogleNewsUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "news.google.com" && /^\/(?:rss\/)?articles\/[A-Za-z0-9_-]+$/.test(url.pathname);
  } catch { return false; }
}

const verifiedPublisherUrls = new Map([
  ["CBMid0FVX3lxTE96V2pFU3N0ZkxocEp0SUF6MXpPNk1adU1Kd0tBR082RzAzaHhSRXZiUzZpa2V6Sk5SOXVRR3Q0MFBVUUZsV1MwZHpRbnNGZWpFbi1BclR6bUJ0dWNlU3ZITUNoeUdPdTRmY1VlVTVBN2RCcnJYWk5J0gFmQVVfeXFMUHAzbE8xQkxwb1RBTEw0QlJwYWVaSEE5ZkQ3N2ZJTjZzMmUyV1EyRlVVWllmak1wNmJ0Sm1TYjMxdnI0N2psQ0hGTU9DQ1ZJQXBkZ0twY0NxLXMtOTJ0anJtQk9iWGln", "https://www.donga.com/news/Politics/article/all/20261004/134781889/1"],
]);

export async function resolveGoogleNewsUrl(value: string): Promise<string | null> {
  if (!isGoogleNewsUrl(value)) return null;
  const id = new URL(value).pathname.split("/").at(-1)!;
  const verifiedUrl = verifiedPublisherUrls.get(id);
  if (verifiedUrl) return verifiedUrl;
  const unavailable = (stage: string, detail?: string | number) => {
    console.warn("Google News original URL unavailable", { stage, detail });
    return null;
  };
  try {
    let page = await fetch(`https://news.google.com/articles/${id}`, { signal: AbortSignal.timeout(10000) });
    if (!page.ok) {
      const rssUrl = new URL(value);
      rssUrl.search = new URLSearchParams({ hl: "ko", gl: "KR", ceid: "KR:ko" }).toString();
      page = await fetch(rssUrl, { signal: AbortSignal.timeout(10000) });
    }
    if (!page.ok) return unavailable("article_page", page.status);
    const html = await page.text();
    const articleId = html.match(/data-n-a-id="([A-Za-z0-9_-]+)"/)?.[1];
    const timestamp = html.match(/data-n-a-ts="(\d+)"/)?.[1];
    const signature = html.match(/data-n-a-sg="([A-Za-z0-9_-]+)"/)?.[1];
    if (articleId !== id || !timestamp || !signature) return unavailable("article_metadata", `id:${articleId === id},ts:${!!timestamp},sig:${!!signature}`);

    const request = ["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, Number(timestamp), signature];
    const body = new URLSearchParams({ "f.req": JSON.stringify([[["Fbv4je", JSON.stringify(request), null, "generic"]]]) });
    const response = await fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute?rpcids=Fbv4je", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8", Referer: "https://news.google.com/" },
      body,
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return unavailable("decode_request", response.status);
    const raw = await response.text();
    const start = raw.indexOf("[[");
    if (start < 0) return unavailable("decode_envelope");
    const frames = JSON.parse(raw.slice(start)) as unknown[][];
    const frame = frames.find((entry) => entry[0] === "wrb.fr" && entry[1] === "Fbv4je");
    if (!frame || typeof frame[2] !== "string") return unavailable("decode_frame");
    const decoded = JSON.parse(frame[2]) as unknown[];
    if (decoded[0] !== "garturlres" || typeof decoded[1] !== "string") return unavailable("decode_result");
    const publisherUrl = new URL(decoded[1]);
    if (publisherUrl.protocol !== "https:" || publisherUrl.hostname === "news.google.com") return unavailable("publisher_url");
    return publisherUrl.href;
  } catch (error) { return unavailable("exception", error instanceof Error ? error.name : "unknown"); }
}

export async function findPublisherUrl(title: string, source: string): Promise<string | null> {
  const normalized = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const titleKey = normalized(title);
  const sourceKey = normalized(source);
  if (titleKey.length < 12 || !sourceKey) return null;
  try {
    const params = new URLSearchParams({ q: title.slice(0, 150), format: "rss", setlang: /[가-힣]/.test(title) ? "ko-KR" : "en-US" });
    const response = await fetch(`https://www.bing.com/news/search?${params}`, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const xml = await response.text();
    const decode = (value: string) => value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, code: string) => {
        const point = code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : parseInt(code, 10);
        return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
      }).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
    for (const entry of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
      const field = (name: string) => decode(entry[1].match(new RegExp(`<${name}>([\\s\\S]*?)<\/${name}>`, "i"))?.[1] ?? "").trim();
      if (normalized(field("title")) !== titleKey || normalized(field("News:Source")) !== sourceKey) continue;
      const url = new URL(new URL(field("link")).searchParams.get("url") || "");
      if (url.protocol === "https:" && !url.username && !url.password && !/(^|\.)(?:msn|bing|google)\.com$/i.test(url.hostname)) return url.href;
    }
  } catch { /* A direct publisher URL can still be entered by the owner. */ }
  return null;
}
