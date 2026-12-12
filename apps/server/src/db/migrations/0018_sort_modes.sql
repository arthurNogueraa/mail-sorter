ALTER TABLE `mailboxes` ADD `mode` text DEFAULT 'simulation' NOT NULL;--> statement-breakpoint
UPDATE `mailboxes` SET `mode` = CASE WHEN `simulation` = 1 THEN 'simulation' ELSE 'auto' END;
