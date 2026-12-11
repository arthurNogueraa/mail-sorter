CREATE TABLE `mailboxes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`host` text NOT NULL,
	`port` integer NOT NULL,
	`security` text NOT NULL,
	`username` text NOT NULL,
	`pinned_fingerprint` text,
	`watched_folders` text DEFAULT '["INBOX"]' NOT NULL,
	`root_folder` text,
	`created_at` text NOT NULL
);
