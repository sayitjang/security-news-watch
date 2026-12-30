CREATE TABLE `google_news_collection` (
	`id` integer PRIMARY KEY NOT NULL,
	`state` text DEFAULT '{}' NOT NULL,
	`next_run_at` integer DEFAULT 0 NOT NULL
);
