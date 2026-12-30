ALTER TABLE `google_news_collection` ADD `query_key` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `google_news_collection` ADD `lease_until` integer DEFAULT 0 NOT NULL;