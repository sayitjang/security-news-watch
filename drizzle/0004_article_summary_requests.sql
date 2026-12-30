CREATE TABLE `article_summary_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`day` text NOT NULL,
	`account_hash` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_article_summary_requests_day_account` ON `article_summary_requests` (`day`,`account_hash`);