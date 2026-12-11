ALTER TABLE `mailboxes` ADD `paused_reason` text;--> statement-breakpoint
ALTER TABLE `mailboxes` ADD `transient_failures` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `mailboxes` ADD `backoff_until` text;--> statement-breakpoint
ALTER TABLE `processed_emails` ADD `attempts` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `processed_emails` ADD `last_error` text;--> statement-breakpoint
ALTER TABLE `providers` ADD `rate_per_minute` integer;--> statement-breakpoint
ALTER TABLE `providers` ADD `rate_concurrency` integer;