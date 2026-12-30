"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Bookmark, CalendarDays, Check, ChevronDown, Clock, Copy, ExternalLink, List, PanelLeft, RefreshCw, Rows3, Search, Settings2, Shield, Sparkles, Trash2, X } from "lucide-react";
import { defaultNewsSearch, securityCoverageTerms } from "@/lib/news-search";
import { summaryTextLimit, type SummaryHeadline } from "@/lib/article-summary-access";
import type { ArticleSummary } from "@/lib/article-summary-store";
import { defaultPreferences, hydrateBookmarks, loadArticlePreferences, saveBookmark, type ArticlePreferences } from "@/lib/article-preferences";

type Category = "all" | "hacking" | "malware" | "privacy";
type View = "monitor" | "bookmarks" | "settings";
type Article = { title: string; url: string; source: string; publishedAt: string; category: Exclude<Category, "all">; region?: "KR" | "INTL"; excerpt?: string; summary?: string; summaryToken?: string; related?: SummaryHeadline[]; koreaRelated?: boolean; northKorea?: boolean; cves?: string[]; collectionSourceIds?: string[] };
type DisplayArticle = Omit<Article, "category"> & { category?: Article["category"] };
type DisplayedSummary = ArticleSummary & { cached: boolean };
type SourceStatus = { id: string; name: string; region: "KR" | "INTL"; ok: boolean; count: number; error?: string; via?: string; primaryError?: string; httpStatus?: number; checkedAt?: string; collectedAt?: string; stale?: boolean; supplemental?: string[] };
type SourceGroup = "KR" | "INTL" | "search";
type Focus = "all" | "korea" | "nk" | "cve";
type Feed = { id: number; name: string; url: string; category: string; active: number };
const topics: { id: Category; label: string }[] = [{ id: "all", label: "전체" }, { id: "hacking", label: "해킹" }, { id: "malware", label: "악성코드" }, { id: "privacy", label: "개인정보 유출" }];
const focusOptions: { id: Focus; label: string }[] = [{ id: "all", label: "모든 기사" }, { id: "korea", label: "해외의 한국 관련" }, { id: "nk", label: "북한 위협" }, { id: "cve", label: "CVE 언급" }];
const sourceGroups: { id: SourceGroup; label: string }[] = [{ id: "KR", label: "국내" }, { id: "INTL", label: "해외" }, { id: "search", label: "검색(RSS)" }];
const labels = { hacking: "해킹", malware: "악성코드", privacy: "개인정보 유출" };
const seoulDay = (value: string | Date) => new Date(value).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const displayDate = (iso: string) => iso ? new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
const fullDate = (iso: string) => new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "medium" });
const refreshIntervalMs = 3 * 60 * 1000;
const newArticleHighlightMs = 3000;
const seenArticlesKey = "security-watch:seen-article-urls";
const preferencesKey = "security-watch:article-preferences";

function sourceTooltip(source: SourceStatus) {
  return [
    source.name,
    !source.checkedAt ? "첫 수집 대기" : source.stale ? "연결에 실패한 피드는 마지막 수집 기사 표시 중" : source.ok ? "수집 정상" : "수집 실패",
    source.httpStatus ? `HTTP ${source.httpStatus}` : "HTTP 상태 코드 없음",
    `마지막 수집 ${source.collectedAt ? fullDate(source.collectedAt) : "기록 없음"}`,
    !source.ok && source.checkedAt ? `마지막 시도 ${fullDate(source.checkedAt)}` : "",
    source.error || (source.via ? `${source.via} 경유 · 직접 연결 ${source.primaryError || "실패"}` : ""),
    source.supplemental?.length ? `보완 수집 ${source.supplemental.join(" · ")}` : "",
  ].filter(Boolean).join("\n");
}

async function getJson(url: string, options?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json() as Record<string, any>;
  if (!response.ok) throw new Error(data.error || "요청에 실패했습니다.");
  return data;
}

function ArticleAiSummary({ article, cache }: { article: Article; cache: Map<string, DisplayedSummary> }) {
  const [result, setResult] = useState(() => cache.get(article.url));
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reportCopyStatus, setReportCopyStatus] = useState<"copied" | "failed">();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function generate() {
    if (request.current || result) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setLoading(true);
    try {
      let data = await getJson("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "article",
          url: article.url,
          title: article.title,
          source: article.source,
          publishedAt: article.publishedAt,
          related: article.related ?? [],
          rssText: (article.summary || article.excerpt || "").slice(0, summaryTextLimit),
          summaryToken: article.summaryToken,
        }),
        signal: controller.signal,
      });
      const statusUrl = "/api/summarize?" + new URLSearchParams({ url: article.url });
      const deadline = Date.now() + 75_000;
      while (data.pending && !controller.signal.aborted && Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 2000));
        if (controller.signal.aborted) return;
        data = await getJson(statusUrl, { signal: controller.signal });
      }
      if (data.pending) throw new Error("이 기사의 요약을 생성 중입니다. 잠시 후 다시 확인해 주세요.");
      const summary = data as DisplayedSummary;
      if (!controller.signal.aborted) {
        cache.set(article.url, summary);
        setResult(summary);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "AI 요약을 표시하지 못했습니다.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  async function copyReport(summary: string[]) {
    const lines = summary.map((line) => `- ${line.replace(/\s+/g, " ").trim()}`);
    const report = [article.title, article.url, "", ...lines].join("\n");

    try {
      await navigator.clipboard.writeText(report);
      setReportCopyStatus("copied");
    } catch {
      setReportCopyStatus("failed");
    }
  }

  return <section className="drawer-summary" aria-label="AI 기사 요약" aria-busy={loading}>
    {!result && <button type="button" className="btn secondary" onClick={generate} disabled={loading}>
      <Sparkles size={16} aria-hidden="true" />
      {loading ? "AI 요약 중…" : error ? "AI 요약 다시 시도" : "AI 요약"}
    </button>}
    <div className="drawer-summary-status" aria-live="polite">
      {error && <p className="drawer-summary-error">{error}</p>}
      {result && <>
        <h3>{result.basis === "title" ? "제목 번역" : "AI 요약"}</h3>
        {result.basis === "title" ? <p>{result.translatedTitle}</p> : <ol>{result.bullets.map((line) => <li key={line}>{line}</li>)}</ol>}
        <p className="drawer-summary-basis">
          {result.basis === "related" ? <>대체 출처 <a href={result.source.url} target="_blank" rel="noopener noreferrer">{result.source.name} <ExternalLink size={12} aria-hidden="true" /></a></>
            : result.basis === "title" ? "본문을 확인할 수 없어 제목만 표시합니다."
              : result.basis === "rss" ? "RSS 설명 기준" : "기사 원문 기준"}
          {result.cached && (result.basis === "title" ? " · 저장된 제목" : " · 저장된 요약")}
        </p>
        {result.basis !== "title" && result.bullets.length === 3 && (
          <div className="drawer-report-actions">
            <button type="button" className="btn secondary" onClick={() => void copyReport(result.bullets)}>
              <Copy size={15} aria-hidden="true" /> 보고용 복사
            </button>
            <span role="status" className={reportCopyStatus === "failed" ? "drawer-summary-error" : undefined}>
              {reportCopyStatus === "copied" ? "복사했습니다." : reportCopyStatus === "failed" ? "복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요." : ""}
            </span>
          </div>
        )}
      </>}
    </div>
  </section>;
}

export default function Home() {
  const [view, setView] = useState<View>("monitor");
  const [category, setCategory] = useState<Category>("all");
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState<"all" | "KR" | "INTL">("all");
  const [focus, setFocus] = useState<Focus>("all");
  const [period, setPeriod] = useState<"4d" | "today" | "24h">("4d");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");
  const [sourceFilter, setSourceFilter] = useState("");
  const [collectionSourceId, setCollectionSourceId] = useState("");
  const [searchSourcesOnly, setSearchSourcesOnly] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<SourceGroup[]>([]);
  const [mobileSources, setMobileSources] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const [preferences, setPreferences] = useState<ArticlePreferences>(defaultPreferences);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [selectedArticle, setSelectedArticle] = useState<DisplayArticle | null>(null);
  const [copiedUrl, setCopiedUrl] = useState("");
  const [articles, setArticles] = useState<Article[]>([]);
  const [highlightedUrls, setHighlightedUrls] = useState<Set<string>>(() => new Set());
  const [sources, setSources] = useState<SourceStatus[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const [date, setDate] = useState("");
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [settings, setSettings] = useState(defaultNewsSearch);
  const [canViewSettings, setCanViewSettings] = useState(false);
  const [canManageSettings, setCanManageSettings] = useState(false);
  const [newFeed, setNewFeed] = useState({ name: "", url: "", category: "hacking" });
  const [notice, setNotice] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");
  const [collectingNews, setCollectingNews] = useState(false);
  const refreshingNews = useRef(false);
  const seenUrls = useRef<Set<string> | null>(null);
  const highlightTimers = useRef(new Set<number>());
  const drawerRef = useRef<HTMLDialogElement>(null);
  const unreadFilter = useRef<HTMLButtonElement>(null);
  const articleSummaries = useRef(new Map<string, DisplayedSummary>());
  const copyTimer = useRef<number | undefined>(undefined);

  const refreshNews = useCallback(async () => {
    if (refreshingNews.current) return 1000;
    refreshingNews.current = true;
    setNewsLoading(true);
    setDate(seoulDay(new Date()));
    try {
      const data = await getJson(document.visibilityState === "visible" ? "/api/news?watch=1" : "/api/news");
      const nextArticles: Article[] = data.articles || [];
      const responseSources: SourceStatus[] = data.sources || [];
      if (nextArticles.length || responseSources.some((source) => source.ok)) {
        let seen = seenUrls.current;
        if (!seen) {
          try {
            const saved = JSON.parse(sessionStorage.getItem(seenArticlesKey) || "null");
            if (Array.isArray(saved)) seen = new Set(saved.filter((url) => typeof url === "string"));
          } catch { /* The current page can still track new articles. */ }
        }
        const urls = nextArticles.map(({ url }) => url);
        const newUrls = seen ? urls.filter((url) => !seen.has(url)) : [];
        // Keep already seen articles through temporary feed outages.
        seenUrls.current = new Set([...new Set([...(seen ?? []), ...urls.toReversed()])].slice(-3000));
        try { sessionStorage.setItem(seenArticlesKey, JSON.stringify([...seenUrls.current])); } catch { /* Keep the in-memory history. */ }
        if (newUrls.length) {
          setHighlightedUrls((current) => new Set([...current, ...newUrls]));
          const timer = window.setTimeout(() => {
            highlightTimers.current.delete(timer);
            setHighlightedUrls((current) => {
              const remaining = new Set(current);
              for (const url of newUrls) remaining.delete(url);
              return remaining;
            });
          }, newArticleHighlightMs);
          highlightTimers.current.add(timer);
        }
      }
      setArticles(nextArticles);
      setSources(responseSources);
      setCollectionSourceId((current) => responseSources.some((source) => source.id === current) ? current : "");
      setNotice(data.warning || "");
      setUpdatedAt(typeof data.checkedAt === "string" ? displayDate(data.checkedAt) : "");
      return typeof data.refreshAfterMs === "number" ? data.refreshAfterMs : undefined;
    } catch (error) { setNotice(error instanceof Error ? error.message : "뉴스를 불러오지 못했습니다."); }
    finally {
      refreshingNews.current = false;
      setNewsLoading(false);
    }
  }, []);
  async function loadWorkspace() {
    try {
      const data = await getJson("/api/workspace");
      setFeeds(data.feeds || []);
      setSettings({ ...defaultNewsSearch, ...data.settings });
      setCanViewSettings(data.canViewSettings === true);
      setCanManageSettings(data.canManageSettings === true);
      if (!data.canViewSettings) setView((current) => current === "settings" ? "monitor" : current);
    } catch (error) {
      setCanViewSettings(false);
      setCanManageSettings(false);
      setView((current) => current === "settings" ? "monitor" : current);
      setNotice(error instanceof Error ? error.message : "수집 설정을 불러오지 못했습니다.");
    }
  }

  useEffect(() => {
    const timers = highlightTimers.current;
    try {
      setPreferences(loadArticlePreferences(localStorage.getItem(preferencesKey)));
    } catch { /* Defaults also work when browser storage is unavailable. */ }
    setPreferencesLoaded(true);
    void loadWorkspace();
    return () => {
      window.clearTimeout(copyTimer.current);
      for (const timer of timers) window.clearTimeout(timer);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    let timer: number;
    let checking = false;
    let stopped = false;

    async function checkRefresh() {
      if (checking || stopped || document.visibilityState !== "visible") return;
      checking = true;
      const delay = await refreshNews();
      checking = false;
      if (!stopped && document.visibilityState === "visible") {
        timer = window.setTimeout(checkRefresh, delay ?? refreshIntervalMs);
      }
    }

    function resumeRefresh() {
      window.clearTimeout(timer);
      void checkRefresh();
    }

    void checkRefresh();
    document.addEventListener("visibilitychange", resumeRefresh);
    window.addEventListener("pageshow", resumeRefresh);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resumeRefresh);
      window.removeEventListener("pageshow", resumeRefresh);
    };
  }, [refreshNews]);

  useEffect(() => {
    if (selectedArticle && !drawerRef.current?.open) drawerRef.current?.showModal();
  }, [selectedArticle]);

  const readUrls = useMemo(() => new Set(preferences.read), [preferences.read]);
  const bookmarkUrls = useMemo(() => new Set(preferences.bookmarks.map(({ url }) => url)), [preferences.bookmarks]);
  const articlesByUrl = useMemo(() => new Map(articles.map((article) => [article.url, article])), [articles]);
  useEffect(() => {
    if (preferencesLoaded && articlesByUrl.size) setPreferences((current) => hydrateBookmarks(current, articlesByUrl));
  }, [articlesByUrl, preferencesLoaded]);

  useEffect(() => {
    if (!preferencesLoaded) return;
    try { localStorage.setItem(preferencesKey, JSON.stringify(preferences)); }
    catch { setNotice("이 브라우저에 저장할 수 없어 북마크와 읽음 기록은 현재 탭에만 남습니다."); }
  }, [preferences, preferencesLoaded]);

  const bookmarkedArticles = useMemo(() => preferences.bookmarks.toReversed().map(({ url, details }): DisplayArticle => {
    const live = articlesByUrl.get(url);
    if (live) return live;
    return details ? { ...details, url } : { url, title: url, source: new URL(url).hostname, publishedAt: "" };
  }), [articlesByUrl, preferences.bookmarks]);
  const filtered = useMemo(() => {
    const since = Date.now() - 24 * 60 * 60 * 1000;
    return articles.filter((item) =>
    (category === "all" || item.category === category) &&
    (region === "all" || item.region === region) &&
    (!sourceFilter || item.source === sourceFilter) &&
    (!collectionSourceId || item.collectionSourceIds?.includes(collectionSourceId)) &&
    (!searchSourcesOnly || item.collectionSourceIds?.some((id) => id.startsWith("focus:"))) &&
    (!unreadOnly || !readUrls.has(item.url)) &&
    (period === "4d" || (period === "today" ? seoulDay(item.publishedAt) === date : Date.parse(item.publishedAt) >= since)) &&
    (focus === "all" || (focus === "korea" && item.koreaRelated) || (focus === "nk" && item.northKorea) || (focus === "cve" && !!item.cves?.length)) &&
    `${item.title} ${item.source} ${item.excerpt || ""} ${(item.cves || []).join(" ")}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())
    ).sort((a, b) => sortOrder === "newest" ? b.publishedAt.localeCompare(a.publishedAt) : a.publishedAt.localeCompare(b.publishedAt));
  }, [articles, category, region, sourceFilter, collectionSourceId, searchSourcesOnly, unreadOnly, readUrls, period, date, focus, query, sortOrder]);
  const counts = Object.fromEntries(topics.map(({ id }) => [id, id === "all" ? articles.length : articles.filter((item) => item.category === id).length]));
  const todayCount = useMemo(() => articles.filter((item) => seoulDay(item.publishedAt) === date).length, [articles, date]);
  const sourceOptions = useMemo(() => [...new Set(articles.map((item) => item.source))].sort((a, b) => a.localeCompare(b, "ko")), [articles]);
  const selectedSource = sources.find((source) => source.id === collectionSourceId);
  const selectedLiveArticle = selectedArticle && articlesByUrl.get(selectedArticle.url);
  const inBookmarks = view === "bookmarks";
  const visibleArticles = inBookmarks ? bookmarkedArticles : filtered;

  function selectSource(group: SourceGroup | "all", id = "") {
    setRegion(group === "search" || id ? "all" : group);
    setSearchSourcesOnly(group === "search" && !id);
    setCollectionSourceId(id);
    setView("monitor");
    setMobileSources(false);
  }

  function toggleBookmark(article: DisplayArticle) {
    setPreferences((current) => {
      if (current.bookmarks.some(({ url }) => url === article.url)) {
        return { ...current, bookmarks: current.bookmarks.filter(({ url }) => url !== article.url) };
      }
      if (!article.category) return current;
      return { ...current, bookmarks: [...current.bookmarks, saveBookmark({ ...article, category: article.category })] };
    });
  }

  function markRead(url: string) {
    setPreferences((current) => current.read.includes(url) ? current : { ...current, read: [...current.read.slice(-999), url] });
  }

  function openArticle(item: DisplayArticle) {
    setSelectedArticle(item);
    markRead(item.url);
  }

  async function copyArticle(item: DisplayArticle) {
    const title = item.title.replace(/[\\[\]]/g, "\\$&");
    try {
      await navigator.clipboard.writeText(`[${title}](<${item.url.replace(/>/g, "%3E")}>)`);
      window.clearTimeout(copyTimer.current);
      setCopiedUrl(item.url);
      copyTimer.current = window.setTimeout(() => setCopiedUrl(""), 1700);
    } catch { setNotice("제목과 링크를 복사하지 못했습니다. 브라우저의 클립보드 권한을 확인해 주세요."); }
  }

  async function collectNewsNow() {
    setCollectingNews(true);
    try {
      const result = await getJson("/api/news/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      await refreshNews();
      setNotice(!result.collected ? "수집이 진행 중이거나 최근에 완료됐습니다."
        : result.successCount > 0 ? "서버 수집을 완료했습니다."
          : "뉴스 제공처에 연결하지 못했습니다. 저장된 기사를 유지합니다.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "서버 수집에 실패했습니다.");
    } finally {
      setCollectingNews(false);
    }
  }

  async function saveSettings() {
    try {
      await getJson("/api/workspace", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "settings", values: settings }) });
      await refreshNews();
      setNotice("검색어를 저장했습니다. 다음 서버 수집부터 반영됩니다.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "설정 저장에 실패했습니다."); }
  }
  async function addFeed() {
    try {
      await getJson("/api/workspace", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(newFeed) });
      setNewFeed({ name: "", url: "", category: "hacking" });
      await loadWorkspace();
      await refreshNews();
      setNotice("RSS 언론사를 추가했습니다. 다음 서버 수집부터 기사가 표시됩니다.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "RSS 추가에 실패했습니다."); }
  }
  async function deleteFeed(id: number) {
    if (!window.confirm("이 RSS 언론사를 삭제할까요?")) return;
    try { await getJson(`/api/workspace?id=${id}`, { method: "DELETE" }); await loadWorkspace(); await refreshNews(); setNotice("RSS 언론사를 삭제했습니다."); }
    catch (error) { setNotice(error instanceof Error ? error.message : "삭제에 실패했습니다."); }
  }

  return <div className="app-shell">
    <div className="sidebar-frame">
      <button type="button" className="sidebar-edge" aria-controls="dashboard-sidebar" aria-label="사이드바 메뉴 열기"
        onClick={() => sidebar.current?.querySelector<HTMLElement>(".nav-item.current, .nav-item")?.focus()}>
        <PanelLeft size={15} aria-hidden="true" />
      </button>
      <aside className="sidebar" id="dashboard-sidebar" ref={sidebar}>
        <div className="sidebar-header">
          <div className="brand"><div className="brand-icon"><Shield size={18} strokeWidth={2.4} /></div><span>SECURITY<span className="brand-light">WATCH</span></span></div>
          <button type="button" className="mobile-sources-toggle" aria-controls="collection-sources" aria-expanded={mobileSources} onClick={() => setMobileSources(!mobileSources)}><PanelLeft size={16} /> 출처</button>
        </div>
        <nav aria-label="주요 메뉴">
          <button className={view === "monitor" ? "nav-item current" : "nav-item"} onClick={() => setView("monitor")}><Activity size={17} /> 뉴스 모니터</button>
          <button type="button" className={inBookmarks ? "nav-item current" : "nav-item"} aria-current={inBookmarks ? "page" : undefined} onClick={() => { setView("bookmarks"); setMobileSources(false); }}><Bookmark size={17} /> 북마크 보관함</button>
          {canViewSettings
            ? <button className={view === "settings" ? "nav-item current" : "nav-item"} onClick={() => setView("settings")}><Settings2 size={17} /> 수집 설정</button>
            : <a className="nav-item owner-sign-in" href="/signin-with-chatgpt?return_to=%2F" target="_top"><Settings2 size={17} /> 관리자 로그인</a>}
        </nav>
        <section id="collection-sources" className={"sidebar-sources" + (mobileSources ? " mobile-open" : "")} aria-labelledby="sources-title">
          <h2 id="sources-title">수집 출처</h2>
          <div className="source-scroll">
            <button type="button" className="source-group-filter source-all" aria-pressed={!collectionSourceId && region === "all" && !searchSourcesOnly} onClick={() => selectSource("all")}>
              <span>전체</span><span className="source-count">{articles.length}</span>
            </button>
            {sourceGroups.map(({ id, label }) => {
              const groupSources = sources.filter((source) => source.id.startsWith("focus:") ? id === "search" : id === source.region);
              const collapsed = collapsedGroups.includes(id);
              const groupSelected = !collectionSourceId && (id === "search" ? searchSourcesOnly : region === id);
              return <div className="source-group" key={id}>
                <div className="source-group-header">
                  <button type="button" className="source-group-filter" aria-pressed={groupSelected} onClick={() => selectSource(id)}>
                    <span>{label}</span><span className="source-count">{groupSources.length}</span>
                  </button>
                  <button type="button" className="source-disclosure" aria-label={label + (collapsed ? " 펼치기" : " 접기")} aria-expanded={!collapsed} aria-controls={"sources-" + id}
                    onClick={() => setCollapsedGroups(collapsed ? collapsedGroups.filter((group) => group !== id) : [...collapsedGroups, id])}>
                    <ChevronDown size={15} />
                  </button>
                </div>
                <div className="source-group-items" id={"sources-" + id} hidden={collapsed}>
                  {groupSources.map((source) => <button type="button" key={source.id} className="source-row" title={sourceTooltip(source)} aria-description={sourceTooltip(source)}
                    aria-pressed={collectionSourceId === source.id} onClick={() => collectionSourceId === source.id ? selectSource("all") : selectSource(id, source.id)}>
                    <span className={"source-dot " + (!source.checkedAt ? "pending" : source.stale ? "stale" : source.ok ? "online" : "offline")} aria-hidden="true" />
                    <span className="source-name">{source.name}</span><span className="source-count">{source.count}</span>
                  </button>)}
                </div>
              </div>;
            })}
          </div>
        </section>
        <div className="sidebar-foot"><Clock size={14} /> {updatedAt ? "마지막 서버 수집 " + updatedAt : "첫 서버 수집 대기"}</div>
      </aside>
    </div>

    <main className="main-area">
      {view === "settings" && <header className="topbar"><h1>수집 설정</h1><div className="topbar-date"><CalendarDays size={16} /> {date || "날짜 확인 중"}</div></header>}
      {notice && <div role="status" className="notice"><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="알림 닫기">×</button></div>}
      {(view === "monitor" || inBookmarks) && <div className="workspace monitor-workspace">
        {inBookmarks ? <header className="monitor-heading">
          <div className="monitor-heading-main"><h1>북마크 보관함</h1><span className="filter-count" role="status">{bookmarkedArticles.length}건 저장</span></div>
        </header> : <>
        <header className="monitor-heading">
          <div className="monitor-heading-main">
            <h1>최신 기사</h1>
            <div className="kpi-badges" aria-label="수집 현황">
              <span>전체 기사 <strong>{articles.length}</strong></span>
              <span title="수집 목록 중 한국 시각 기준 오늘 발행된 기사">오늘 수집 <strong>{todayCount}</strong></span>
              <span>활성 소스 <strong>{sources.filter((source) => source.ok).length}/{sources.length}</strong></span>
            </div>
          </div>
          <div className="refresh-actions">
            <span className="refresh-frequency"><Clock size={15} /> 열어 둔 동안 3분 간격 자동 수집</span>
            <button type="button" className="btn secondary" onClick={refreshNews} disabled={newsLoading}><RefreshCw size={15} className={newsLoading ? "spin" : ""} /> 새로고침</button>
          </div>
        </header>

        <section className="monitor-toolbar" aria-label="기사 필터 및 보기">
          <div className="toolbar-primary">
            <div className="tabs" role="group" aria-label="기사 분류">
              {topics.map((item) => <button type="button" key={item.id} aria-pressed={category === item.id} className="tab" onClick={() => setCategory(item.id)}>{item.label}<span>{counts[item.id]}</span></button>)}
            </div>
            <div className="toolbar-controls">
              <label className="search"><Search size={16} aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="제목 · 언론사 검색" aria-label="기사 제목 또는 언론사 검색" /></label>
              <select className="toolbar-select" aria-label="기사 기간" value={period} onChange={(event) => setPeriod(event.target.value as typeof period)}>
                <option value="4d">최근 4일</option><option value="today">오늘</option><option value="24h">최근 24시간</option>
              </select>
              <select className="toolbar-select" aria-label="기사 정렬" value={sortOrder} onChange={(event) => setSortOrder(event.target.value as typeof sortOrder)}>
                <option value="newest">최신순</option><option value="oldest">오래된순</option>
              </select>
              <div className="density-toggle" role="group" aria-label="기사 보기">
                <button type="button" aria-pressed={preferences.density === "compact"} onClick={() => setPreferences((current) => ({ ...current, density: "compact" }))}><List size={15} /> 컴팩트</button>
                <button type="button" aria-pressed={preferences.density === "expanded"} onClick={() => setPreferences((current) => ({ ...current, density: "expanded" }))}><Rows3 size={15} /> 확장</button>
              </div>
            </div>
          </div>
          <div className="toolbar-secondary">
            <div className="filter-group" role="group" aria-label="관심 주제">
              {focusOptions.map(({ id, label }) => <button type="button" key={id} className="filter-chip" aria-pressed={focus === id} onClick={() => setFocus(id)}>{label}</button>)}
            </div>
            <select className="toolbar-select publisher-select" value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)} aria-label="언론사 필터">
              <option value="">모든 언론사</option>{sourceOptions.map((source) => <option key={source} value={source}>{source}</option>)}
            </select>
            <button ref={unreadFilter} type="button" className="filter-chip" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(!unreadOnly)}>안 읽은 기사만</button>
            {(selectedSource || searchSourcesOnly || region !== "all") && <button type="button" className="filter-chip selected-source" onClick={() => selectSource("all")} title="수집 출처 필터 해제">
              {selectedSource?.name || (searchSourcesOnly ? "검색(RSS)" : region === "KR" ? "국내" : "해외")} <X size={13} />
            </button>}
            <span className="filter-count" aria-live="polite">{filtered.length}건 표시</span>
          </div>
        </section>
        </>}

        <div className={"article-panel " + preferences.density} aria-busy={inBookmarks ? !preferencesLoaded : newsLoading}>
          {!inBookmarks && selectedSource?.error && <p className="rss-source-message" role="status">{selectedSource.name} · {selectedSource.error}</p>}
          {(inBookmarks ? !preferencesLoaded : newsLoading && !articles.length) ? <div className="state"><span className="loader" />{inBookmarks ? "북마크를 불러오는 중입니다." : "최신 기사를 불러오는 중입니다."}</div>
            : visibleArticles.length ? <div className="article-list">{visibleArticles.map((item) => {
              const read = readUrls.has(item.url);
              const bookmarked = bookmarkUrls.has(item.url);
              const copied = copiedUrl === item.url;
              const highlighted = !inBookmarks && highlightedUrls.has(item.url);
              return <article className={"article" + (read ? " article-read" : "") + (highlighted ? " article-new" : "")} key={item.url}>
                <button type="button" className="article-open" aria-haspopup="dialog" aria-label={read ? item.title + " · 읽음" : item.title} onClick={() => openArticle(item)}>
                  <span className="article-meta">
                    {item.category && <span className={"badge " + item.category}>{labels[item.category]}</span>}
                    <span>{item.source}</span>{item.region && <span>{item.region === "INTL" ? "해외" : "국내"}</span>}
                    {item.publishedAt && <time dateTime={item.publishedAt}>{inBookmarks ? fullDate(item.publishedAt) : displayDate(item.publishedAt)}</time>}
                    {item.koreaRelated && <span className="signal korea">한국 관련</span>}
                    {item.northKorea && <span className="signal nk">북한 위협</span>}
                    {item.cves?.map((id) => <span className="signal cve" key={id}>{id}</span>)}
                  </span>
                  <span className="article-title">{item.title}</span>
                  {(item.summary || item.excerpt) && <span className="article-excerpt">{preferences.density === "compact" ? item.excerpt || item.summary : item.summary || item.excerpt}</span>}
                </button>
                <div className="article-actions">
                  <a className="icon-button" href={item.url} target="_blank" rel="noopener noreferrer" aria-label="원문 새 탭 열기" title="원문 새 탭 열기" onClick={() => markRead(item.url)}><ExternalLink size={16} /></a>
                  <button type="button" className="icon-button bookmark-action" aria-label="북마크" aria-pressed={bookmarked} title={bookmarked ? "북마크 해제" : "북마크 추가"} onClick={() => toggleBookmark(item)}><Bookmark size={16} /></button>
                  <button type="button" className="icon-button" aria-label="제목과 링크 마크다운 복사" title={copied ? "복사 완료" : "제목과 링크 마크다운 복사"} onClick={() => void copyArticle(item)}>{copied ? <Check size={16} /> : <Copy size={16} />}</button>
                </div>
              </article>;
            })}</div> : <div className="state">{inBookmarks ? "저장한 기사가 없습니다. 뉴스 목록에서 북마크 버튼을 눌러 기사를 저장하세요." : unreadOnly ? "현재 조건에 맞는 안 읽은 기사가 없습니다." : "조건에 맞는 기사가 없습니다."}</div>}
        </div>
        <span className="sr-only" role="status">{copiedUrl ? "제목과 링크를 복사했습니다." : ""}</span>
      </div>}
      <dialog className="article-drawer" ref={drawerRef} aria-labelledby="drawer-title" onClose={() => { setSelectedArticle(null); if (view === "monitor" && unreadOnly) unreadFilter.current?.focus(); }}
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
        <div className="drawer-content">
          <div className="drawer-header">
            <span>기사 상세</span>
            <button type="button" className="icon-button" aria-label="기사 상세 닫기" onClick={() => drawerRef.current?.close()} autoFocus><X size={20} /></button>
          </div>
          {selectedArticle && <>
            <div className="drawer-body">
              {selectedArticle.category && <span className={"badge " + selectedArticle.category}>{labels[selectedArticle.category]}</span>}
              <h2 id="drawer-title">{selectedArticle.title}</h2>
              <dl className="drawer-metadata">
                <div><dt>출처</dt><dd>{selectedArticle.source}</dd></div>
                {selectedArticle.publishedAt && <div><dt>발행시각</dt><dd><time dateTime={selectedArticle.publishedAt}>{fullDate(selectedArticle.publishedAt)}</time></dd></div>}
              </dl>
              {selectedLiveArticle && <ArticleAiSummary key={selectedArticle.url} article={selectedLiveArticle} cache={articleSummaries.current} />}
              {(selectedLiveArticle || selectedArticle.summary || selectedArticle.excerpt) && <>
                <h3>RSS 설명</h3>
                <p>{selectedArticle.summary || selectedArticle.excerpt || "이 출처는 RSS에 요약을 제공하지 않습니다."}</p>
              </>}
            </div>
            <div className="drawer-footer"><a className="btn primary" href={selectedArticle.url} target="_blank" rel="noopener noreferrer">원문 새 탭 열기 <ExternalLink size={16} /></a></div>
          </>}
        </div>
      </dialog>
      {view === "settings" && canViewSettings && <div className="workspace settings-view">
        <div className="section-head">
          <div><h2>수집 범위</h2><p>주제별 검색어와 추가 RSS 언론사를 확인합니다.</p></div>
          {canManageSettings && <button type="button" className="btn secondary" onClick={collectNewsNow} disabled={collectingNews}>
            <RefreshCw size={15} className={collectingNews ? "spin" : ""} /> {collectingNews ? "서버 수집 중…" : "지금 수집"}
          </button>}
        </div>
        {!canManageSettings && <p className="settings-permission">검색어 저장과 RSS 추가·삭제는 관리자만 할 수 있습니다.</p>}
        <section className="setting-panel">
          <div className="setting-head"><h3>주제별 검색어</h3><span>RSS 제목 및 설명</span></div>
          <p className="hint">검색어를 OR로 연결하면 하나만 일치해도 표시됩니다. 아래 고정 검색어도 함께 적용됩니다.</p>
          <p className="hint">{Object.entries(securityCoverageTerms).map(([topic, keywords]) => `${labels[topic as keyof typeof labels]} · ${keywords.join(", ")}`).join(" / ")}</p>
          {(["hacking", "malware", "privacy"] as const).map((key) => <label className="setting-field" key={key}>
            <span>{labels[key]}</span>
            <input value={settings[key]} readOnly={!canManageSettings} onChange={(event) => setSettings({ ...settings, [key]: event.target.value })} />
          </label>)}
          {canManageSettings && <button className="btn primary" onClick={saveSettings}>검색어 저장</button>}
        </section>
        <section className="setting-panel">
          <div className="setting-head"><h3>추가 RSS 언론사</h3></div>
          {canManageSettings && <div className="feed-form">
            <input value={newFeed.name} onChange={(event) => setNewFeed({ ...newFeed, name: event.target.value })} placeholder="언론사명" aria-label="언론사명" />
            <input value={newFeed.url} onChange={(event) => setNewFeed({ ...newFeed, url: event.target.value })} placeholder="https://example.com/rss" aria-label="RSS 주소" />
            <select value={newFeed.category} onChange={(event) => setNewFeed({ ...newFeed, category: event.target.value })} aria-label="RSS 주제">
              <option value="hacking">해킹</option><option value="malware">악성코드</option><option value="privacy">개인정보 유출</option>
            </select>
            <button className="btn primary" onClick={addFeed}>추가</button>
          </div>}
          {feeds.length ? <div className="feed-list">{feeds.map((feed) => <div key={feed.id}>
            <div><strong>{feed.name}</strong><span>{labels[feed.category as keyof typeof labels] || feed.category} · {feed.url}</span></div>
            {canManageSettings && <button onClick={() => void deleteFeed(feed.id)} aria-label={feed.name + " 삭제"}><Trash2 size={16} /></button>}
          </div>)}</div> : <p className="hint">등록한 RSS가 없습니다. 기본 출처의 수집 상태는 뉴스 모니터에서 확인할 수 있습니다.</p>}
        </section>
      </div>}
    </main>
  </div>;
}
