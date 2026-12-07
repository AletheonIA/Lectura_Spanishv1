CREATE TABLE `learning_events` (
	`id` text PRIMARY KEY NOT NULL,
	`document_id` text NOT NULL,
	`selection` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learning_events_document_created_idx` ON `learning_events` (`document_id`,`created_at`,`id`);--> statement-breakpoint
CREATE TABLE `reader_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`content` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL
);
