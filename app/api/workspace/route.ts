import { env } from "cloudflare:workers";
import { NextRequest, NextResponse } from "next/server";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { isNewsSiteOwner } from "@/lib/news-owner";
import { isCollectionFeedUrl, isNewsFeedXml, readerHeaders } from "@/lib/news-feeds";
import { defaultNewsSearch, hasNewsKeywords } from "@/lib/news-search";
const validDate = (value: string) => /^20\d{2}-\d{2}-\d{2}$/.test(value);
const json = (data: unknown, status = 200) => NextResponse.json(data, {
  status,
  headers: { "Cache-Control": "private, no-store" },
});
const ownerRequired = () => json({ error: "관리자만 수집 설정을 변경할 수 있습니다." }, 403);
function db() {
  if (!env.DB) throw new Error("저장소에 연결할 수 없습니다.");
  return env.DB;
}
function message(error: unknown) {
  return error instanceof Error ? error.message : "요청을 처리하지 못했습니다.";
}

export async function GET(request: NextRequest) {
  try {
    if (!(await getChatGPTUser())) return json({ canViewSettings: false, canManageSettings: false });
    const canManageSettings = await isNewsSiteOwner();
    const database = db();
    const [feeds, settings] = await Promise.all([
      database.prepare("SELECT id,name,url,category,active FROM feed_sources ORDER BY id DESC").all<{ id: number; name: string; url: string; category: string; active: number }>(),
      database.prepare("SELECT key,value FROM monitor_settings WHERE key IN ('hacking','malware','privacy')").all(),
    ]);
    const result = {
      canViewSettings: true,
      canManageSettings,
      feeds: feeds.results,
      settings: { ...defaultNewsSearch, ...Object.fromEntries((settings.results || []).map((item) => [item.key, item.value])) },
    };
    if (!canManageSettings) {
      return json({
        ...result,
        feeds: (feeds.results || []).map(({ url, ...feed }) => {
          try {
            return { ...feed, url: new URL(url).origin };
          } catch { return { ...feed, url: "" }; }
        }),
      });
    }
    const date = request.nextUrl.searchParams.get("date") || new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
    if (!validDate(date)) return json({ error: "날짜 형식이 올바르지 않습니다." }, 400);
    const [items, history] = await Promise.all([
      database.prepare("SELECT rank,title,url,source,category,published_at AS publishedAt,bullets,summary_source_url AS summarySourceUrl FROM issue_articles WHERE issue_date = ? ORDER BY rank").bind(date).all(),
      database.prepare("SELECT issue_date AS date, COUNT(*) AS count FROM issue_articles GROUP BY issue_date ORDER BY issue_date DESC LIMIT 90").all(),
    ]);
    return json({
      ...result,
      date,
      items: (items.results || []).map((item) => ({ ...item, bullets: JSON.parse(String(item.bullets || "[]")) })),
      history: history.results || [],
    });
  } catch (error) { return json({ error: message(error) }, 503); }
}

export async function PUT(request: NextRequest) {
  try {
    if (!(await isNewsSiteOwner())) return ownerRequired();
    const body = await request.json() as Record<string, any>;
    if (body.kind === "issue") {
      const database = db();
      const date = String(body.date || "");
      const items = body.items;
      if (!validDate(date) || !Array.isArray(items) || items.length > 5) return json({ error: "날짜 또는 기사 개수가 올바르지 않습니다." }, 400);
      const urls = new Set<string>();
      for (const item of items) {
        if (typeof item.title !== "string" || !item.title.trim() || item.title.length > 500 || typeof item.url !== "string" || !/^https:\/\//i.test(item.url) || urls.has(item.url) || !Array.isArray(item.bullets) || item.bullets.length !== 5 || item.bullets.some((b: unknown) => typeof b !== "string" || b.length > 1000) || (item.summarySourceUrl && (typeof item.summarySourceUrl !== "string" || item.summarySourceUrl.length > 2000 || !/^https:\/\//i.test(item.summarySourceUrl)))) return json({ error: "기사 정보 또는 5문장 형식이 올바르지 않습니다." }, 400);
        urls.add(item.url);
      }
      const statements = [database.prepare("DELETE FROM issue_articles WHERE issue_date = ?").bind(date), ...items.map((item: Record<string, unknown>, index: number) => database.prepare("INSERT INTO issue_articles (issue_date,rank,title,url,source,category,published_at,bullets,summary_source_url) VALUES (?,?,?,?,?,?,?,?,?)").bind(date, index + 1, String(item.title).trim(), String(item.url), String(item.source || "출처 미상").slice(0, 150), String(item.category || "hacking"), String(item.publishedAt || ""), JSON.stringify(item.bullets), String(item.summarySourceUrl || "")))];
      await database.batch(statements);
      return json({ ok: true, count: items.length });
    }
    if (body.kind === "settings") {
      const values = body.values || {};
      const entries = Object.entries(values).filter(([key, value]) => Object.hasOwn(defaultNewsSearch, key) && typeof value === "string" && value.length <= 300 && hasNewsKeywords(value));
      if (entries.length !== 3) return json({ error: "세 주제의 검색어를 모두 입력해 주세요." }, 400);
      const database = db();
      await database.batch(entries.map(([key, value]) => database.prepare("INSERT INTO monitor_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(key, value)));
      return json({ ok: true });
    }
    return json({ error: "지원하지 않는 작업입니다." }, 400);
  } catch (error) { return json({ error: message(error) }, 503); }
}

export async function POST(request: NextRequest) {
  try {
    if (!(await isNewsSiteOwner())) return ownerRequired();
    const body = await request.json() as Record<string, any>;
    const name = String(body.name || "").trim();
    const url = String(body.url || "").trim();
    const category = String(body.category || "");
    let parsed: URL;
    try { parsed = new URL(url); } catch { return json({ error: "올바른 RSS 주소를 입력해 주세요." }, 400); }
    if (!name || name.length > 100 || parsed.protocol !== "https:" || !["hacking", "malware", "privacy"].includes(category) || /^(localhost|\d+\.\d+\.\d+\.\d+|\[.*\])$/i.test(parsed.hostname) || parsed.hostname.endsWith(".localhost")) return json({ error: "언론사명, HTTPS RSS 주소, 주제를 확인해 주세요." }, 400);
    if (!isCollectionFeedUrl(parsed)) return json({ error: "지원하는 HTTPS RSS 주소를 입력해 주세요." }, 400);
    const check = await fetch(parsed.toString(), { signal: AbortSignal.timeout(8000), headers: readerHeaders });
    if (!check.ok || !isCollectionFeedUrl(new URL(check.url || parsed.href)) || !isNewsFeedXml(await check.text())) return json({ error: "RSS 피드를 읽을 수 없습니다. 주소를 확인해 주세요." }, 400);
    await db().prepare("INSERT INTO feed_sources (name,url,category,active) VALUES (?,?,?,1)").bind(name, parsed.toString(), category).run();
    return json({ ok: true });
  } catch (error) { return json({ error: message(error) }, 503); }
}

export async function DELETE(request: NextRequest) {
  try {
    if (!(await isNewsSiteOwner())) return ownerRequired();
    const id = Number(request.nextUrl.searchParams.get("id"));
    if (!Number.isInteger(id) || id <= 0) return json({ error: "잘못된 언론사 ID입니다." }, 400);
    await db().prepare("DELETE FROM feed_sources WHERE id = ?").bind(id).run();
    return json({ ok: true });
  } catch (error) { return json({ error: message(error) }, 503); }
}
