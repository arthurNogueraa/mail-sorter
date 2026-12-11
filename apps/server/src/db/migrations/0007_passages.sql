CREATE TABLE `decisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mailbox_id` integer NOT NULL,
	`folder` text NOT NULL,
	`uid` integer NOT NULL,
	`email_key` text NOT NULL,
	`subject` text NOT NULL,
	`from_text` text NOT NULL,
	`received_at` text NOT NULL,
	`profile_id` integer NOT NULL,
	`profile_version` integer NOT NULL,
	`status` text NOT NULL,
	`retained` text DEFAULT '[]' NOT NULL,
	`scores` text DEFAULT '{}' NOT NULL,
	`justification` text DEFAULT '' NOT NULL,
	`action` text,
	`model` text,
	`error` text,
	`duration_ms` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`mailbox_id`) REFERENCES `mailboxes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `folder_cursors` (
	`mailbox_id` integer NOT NULL,
	`folder` text NOT NULL,
	`uid_validity` text NOT NULL,
	`next_uid` integer NOT NULL,
	PRIMARY KEY(`mailbox_id`, `folder`),
	FOREIGN KEY (`mailbox_id`) REFERENCES `mailboxes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `mailbox_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`mailbox_id` integer NOT NULL,
	`kind` text NOT NULL,
	`detail` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`mailbox_id`) REFERENCES `mailboxes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `processed_emails` (
	`mailbox_id` integer NOT NULL,
	`email_key` text NOT NULL,
	`folder` text NOT NULL,
	`uid` integer NOT NULL,
	`uid_validity` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`mailbox_id`, `email_key`),
	FOREIGN KEY (`mailbox_id`) REFERENCES `mailboxes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `mailboxes` ADD `active` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `mailboxes` ADD `simulation` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `mailboxes` ADD `passage_limit` integer DEFAULT 50 NOT NULL;