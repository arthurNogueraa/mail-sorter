CREATE TABLE `secrets` (
	`ref` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`iv` text NOT NULL,
	`ciphertext` text NOT NULL,
	`tag` text NOT NULL,
	`hint` text NOT NULL,
	`needs_reentry` integer DEFAULT false NOT NULL,
	`updated_at` text NOT NULL
);
