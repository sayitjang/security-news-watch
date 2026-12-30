export type ArticleSummary =
  | { bullets: string[]; basis: "original" | "rss" }
  | { bullets: string[]; basis: "related"; source: { name: string; url: string } }
  | { translatedTitle: string; basis: "title" };

export async function readArticleSummary(db: D1Database, url: string) {
  const row = await db.prepare("SELECT result, lease_until FROM article_summaries WHERE url = ?")
    .bind(url).first<{ result: string | null; lease_until: number }>();
  return {
    result: row?.result ? JSON.parse(row.result) as ArticleSummary : null,
    pending: (row?.lease_until ?? 0) > Date.now(),
  };
}

export async function claimArticleSummary(db: D1Database, url: string) {
  const token = crypto.randomUUID();
  const now = Date.now();
  // Reserve generation across Workers before calling the provider.
  const claim = await db.prepare(`INSERT INTO article_summaries (url, lease_token, lease_until)
    VALUES (?, ?, ?)
    ON CONFLICT(url) DO UPDATE SET lease_token = excluded.lease_token, lease_until = excluded.lease_until
    WHERE article_summaries.result IS NULL AND article_summaries.lease_until <= ?
    RETURNING url`).bind(url, token, now + 120_000, now).first();
  return claim ? token : null;
}

export async function saveArticleSummary(db: D1Database, url: string, token: string, summary: ArticleSummary) {
  const result = await db.prepare(`UPDATE article_summaries SET result = ?, lease_token = NULL, lease_until = 0
    WHERE url = ? AND lease_token = ?`).bind(JSON.stringify(summary), url, token).run();
  if (result.meta.changes !== 1) throw new Error("Article summary reservation was lost");
}

export async function releaseArticleSummary(db: D1Database, url: string, token: string) {
  await db.prepare("DELETE FROM article_summaries WHERE url = ? AND lease_token = ? AND result IS NULL")
    .bind(url, token).run();
}
