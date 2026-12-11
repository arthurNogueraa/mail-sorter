CREATE TABLE `comparison_answers` (
	`profile_id` integer NOT NULL,
	`version` integer NOT NULL,
	`dataset_email_id` integer NOT NULL,
	`pass` integer NOT NULL,
	`ok` integer NOT NULL,
	`retained` text NOT NULL,
	`scores` text DEFAULT '{}' NOT NULL,
	`error` text,
	`cost` real,
	`latency_ms` integer NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`profile_id`, `version`, `dataset_email_id`, `pass`),
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`dataset_email_id`) REFERENCES `dataset_emails`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `comparisons` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`dataset_id` integer NOT NULL,
	`profiles` text NOT NULL,
	`passes` integer DEFAULT 1 NOT NULL,
	`status` text NOT NULL,
	`progress_done` integer DEFAULT 0 NOT NULL,
	`progress_total` integer DEFAULT 0 NOT NULL,
	`error` text,
	`created_at` text NOT NULL,
	`finished_at` text,
	FOREIGN KEY (`dataset_id`) REFERENCES `datasets`(`id`) ON UPDATE no action ON DELETE cascade
);
