CREATE TABLE `news_collection_feeds` (
	`feed_key` text PRIMARY KEY NOT NULL,
	`result` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `news_collection_run` (
	`id` integer PRIMARY KEY NOT NULL,
	`checked_at` text,
	`completed_key` text,
	`next_run_at` integer DEFAULT 0 NOT NULL,
	`lease_token` text,
	`lease_until` integer DEFAULT 0 NOT NULL
);
