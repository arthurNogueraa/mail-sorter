CREATE TABLE `providers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`base_url` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `validated_models` (
	`provider_id` integer NOT NULL,
	`model_id` text NOT NULL,
	`validated_at` text NOT NULL,
	PRIMARY KEY(`provider_id`, `model_id`),
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE no action ON DELETE cascade
);
