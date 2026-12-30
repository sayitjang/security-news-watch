export const summaryTextLimit = 24_000;
export const summariesPerUserPerDay = 10;
export const summariesPerSitePerDay = 100;

export type SummaryHeadline = { url: string; title: string; source: string; publishedAt: string };
export type SummaryInput = SummaryHeadline & { rssText: string; related: SummaryHeadline[] };

export async function articleSummarySigningKey(apiKey: string) {
  const scope = new TextEncoder().encode("security-watch/article-summary/v1:" + apiKey);
  const key = await crypto.subtle.digest("SHA-256", scope);
  return crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

function articleSummaryPayload(input: SummaryInput) {
  const fields = ({ url, title, source, publishedAt }: SummaryHeadline) => [url, title, source, publishedAt];
  return new TextEncoder().encode(JSON.stringify(["article-context/v2", ...fields(input), input.rssText, input.related.map(fields)]));
}

export async function signArticleSummary(key: CryptoKey, input: SummaryInput) {
  const signature = await crypto.subtle.sign("HMAC", key, articleSummaryPayload(input));
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

export async function verifyArticleSummary(key: CryptoKey, input: SummaryInput, signature: string) {
  return /^[A-Za-z0-9+/]{43}=$/.test(signature)
    && crypto.subtle.verify("HMAC", key, Uint8Array.from(atob(signature), (char) => char.charCodeAt(0)), articleSummaryPayload(input));
}

export async function takeArticleSummarySlot(db: D1Database, userId: string | undefined, key: CryptoKey) {
  const timeZone = "Asia/Seoul";
  const now = new Date();
  const day = now.toLocaleDateString("sv-SE", { timeZone });
  const retention = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toLocaleDateString("sv-SE", { timeZone });
  const accountHash = userId
    ? btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("account:" + userId)))))
    : "";
  // The conditional insert checks both counters atomically, including concurrent requests.
  const [claimed] = await db.batch([
    db.prepare(`INSERT INTO article_summary_requests (day, account_hash)
      SELECT ?, ?
      WHERE (SELECT COUNT(*) FROM article_summary_requests WHERE day = ?) < ?
        AND (? = '' OR (SELECT COUNT(*) FROM article_summary_requests WHERE day = ? AND account_hash = ?) < ?)
      RETURNING id`).bind(day, accountHash, day, summariesPerSitePerDay, accountHash, day, accountHash, summariesPerUserPerDay),
    db.prepare("DELETE FROM article_summary_requests WHERE day < ?").bind(retention),
  ]);
  return claimed.results.length === 1;
}
