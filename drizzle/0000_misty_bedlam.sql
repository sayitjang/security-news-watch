CREATE TABLE `feed_sources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`url` text NOT NULL,
	`category` text NOT NULL,
	`active` integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_feed_sources_url` ON `feed_sources` (`url`);--> statement-breakpoint
CREATE TABLE `issue_articles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`issue_date` text NOT NULL,
	`rank` integer NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`source` text NOT NULL,
	`category` text DEFAULT 'hacking' NOT NULL,
	`published_at` text DEFAULT '' NOT NULL,
	`bullets` text DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_issue_articles_date_rank` ON `issue_articles` (`issue_date`,`rank`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_issue_articles_date_url` ON `issue_articles` (`issue_date`,`url`);--> statement-breakpoint
CREATE TABLE `monitor_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
