CREATE TABLE `article_summaries` (
	`url` text PRIMARY KEY NOT NULL,
	`result` text,
	`lease_token` text,
	`lease_until` integer DEFAULT 0 NOT NULL
);
