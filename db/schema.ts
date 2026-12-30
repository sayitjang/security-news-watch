import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const issueArticles = sqliteTable("issue_articles", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  issueDate: text("issue_date").notNull(),
  rank: integer("rank").notNull(),
  title: text("title").notNull(),
  url: text("url").notNull(),
  source: text("source").notNull(),
  category: text("category").notNull().default("hacking"),
  publishedAt: text("published_at").notNull().default(""),
  bullets: text("bullets").notNull().default("[]"),
  summarySourceUrl: text("summary_source_url").notNull().default(""),
}, (table) => [
  uniqueIndex("idx_issue_articles_date_rank").on(table.issueDate, table.rank),
  uniqueIndex("idx_issue_articles_date_url").on(table.issueDate, table.url),
]);

export const feedSources = sqliteTable("feed_sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  category: text("category").notNull(),
  active: integer("active").notNull().default(1),
}, (table) => [uniqueIndex("idx_feed_sources_url").on(table.url)]);

export const monitorSettings = sqliteTable("monitor_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const googleNewsCollection = sqliteTable("google_news_collection", {
  id: integer("id").primaryKey(),
  state: text("state").notNull().default("{}"),
  nextRunAt: integer("next_run_at").notNull().default(0),
  queryKey: text("query_key").notNull().default(""),
  leaseUntil: integer("lease_until").notNull().default(0),
});

export const articleSummaryRequests = sqliteTable("article_summary_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  day: text("day").notNull(),
  accountHash: text("account_hash").notNull(),
}, (table) => [index("idx_article_summary_requests_day_account").on(table.day, table.accountHash)]);

export const articleSummaries = sqliteTable("article_summaries", {
  url: text("url").primaryKey(),
  result: text("result"),
  leaseToken: text("lease_token"),
  leaseUntil: integer("lease_until").notNull().default(0),
});

export const newsCollectionRun = sqliteTable("news_collection_run", {
  id: integer("id").primaryKey(),
  checkedAt: text("checked_at"),
  completedKey: text("completed_key"),
  nextRunAt: integer("next_run_at").notNull().default(0),
  leaseToken: text("lease_token"),
  leaseUntil: integer("lease_until").notNull().default(0),
});

export const newsCollectionFeeds = sqliteTable("news_collection_feeds", {
  feedKey: text("feed_key").primaryKey(),
  result: text("result").notNull(),
});
