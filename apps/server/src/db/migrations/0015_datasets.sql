CREATE TABLE `dataset_emails` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`dataset_id` integer NOT NULL,
	`email_key` text NOT NULL,
	`email` text NOT NULL,
	`source` text NOT NULL,
	`labels` text,
	`suggestion` text,
	`labeled_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`dataset_id`) REFERENCES `datasets`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dataset_emails_key` ON `dataset_emails` (`dataset_id`,`email_key`);--> statement-breakpoint
CREATE TABLE `datasets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`profile_id` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `profiles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `decisions` ADD `undo_uid` integer;--> statement-breakpoint
ALTER TABLE `decisions` ADD `undo_uid_validity` text;