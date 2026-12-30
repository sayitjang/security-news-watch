import type { Category } from "./news-search";

type BookmarkDetails = {
  title: string;
  source: string;
  publishedAt: string;
  category: Category;
  region?: "KR" | "INTL";
  excerpt?: string;
};

type Bookmark = { url: string; details?: BookmarkDetails };
type BookmarkArticle = BookmarkDetails & { url: string; summary?: string };

export type ArticlePreferences = {
  read: string[];
  bookmarks: Bookmark[];
  density: "compact" | "expanded";
};

export const defaultPreferences: ArticlePreferences = { read: [], bookmarks: [], density: "compact" };

function isArticleUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password;
  } catch { return false; }
}

function readBookmarkDetails(value: unknown): BookmarkDetails | undefined {
  if (!value || typeof value !== "object") return;
  const { title, source, publishedAt, category, region, excerpt } = value as Record<string, unknown>;
  if (typeof title !== "string" || !title.trim() || typeof source !== "string" || typeof publishedAt !== "string" || !Number.isFinite(Date.parse(publishedAt))) return;
  if (category !== "hacking" && category !== "malware" && category !== "privacy") return;
  return {
    title, source, publishedAt, category,
    region: region === "KR" || region === "INTL" ? region : undefined,
    excerpt: typeof excerpt === "string" ? excerpt : undefined,
  };
}

export function loadArticlePreferences(raw: string | null): ArticlePreferences {
  const value = JSON.parse(raw ?? "null") as Record<string, unknown> | null;
  if (!value || typeof value !== "object") return defaultPreferences;

  const bookmarks = new Map<string, Bookmark>();
  if (Array.isArray(value.bookmarks)) {
    for (const item of value.bookmarks) {
      const entry = typeof item === "string" ? { url: item } : item;
      if (!entry || typeof entry !== "object" || !isArticleUrl(entry.url)) continue;
      const details = readBookmarkDetails(entry.details);
      if (details || !bookmarks.has(entry.url)) bookmarks.set(entry.url, { url: entry.url, details });
    }
  }
  return {
    read: Array.isArray(value.read) ? value.read.filter(isArticleUrl) : [],
    bookmarks: [...bookmarks.values()],
    density: value.density === "expanded" ? "expanded" : "compact",
  };
}

export function saveBookmark({ url, title, source, publishedAt, category, region, excerpt, summary }: BookmarkArticle): Bookmark {
  return { url, details: { title, source, publishedAt, category, region, excerpt: (excerpt || summary)?.slice(0, 600) } };
}

export function hydrateBookmarks(preferences: ArticlePreferences, articles: Map<string, BookmarkArticle>): ArticlePreferences {
  if (!preferences.bookmarks.some(({ details, url }) => !details && articles.has(url))) return preferences;

  return {
    ...preferences,
    bookmarks: preferences.bookmarks.map((bookmark) => {
      const article = articles.get(bookmark.url);
      return !bookmark.details && article ? saveBookmark(article) : bookmark;
    }),
  };
}
