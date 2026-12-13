-- Devices and pairing: one `devices` table for every flashed board and its owner (replaces
-- `docks` and the old MAC-keyed `devices`, both unused so far), customer names, and focus
-- sessions linked to the dock they ran on.
DROP TABLE `docks`;--> statement-breakpoint
DROP TABLE `devices`;--> statement-breakpoint
ALTER TABLE `users` ADD `name` text;--> statement-breakpoint
CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`board` text NOT NULL,
	`feedback` text NOT NULL,
	`firmware_version` text NOT NULL,
	`setup_code_hash` text NOT NULL,
	`setup_code_set_at` integer NOT NULL,
	`user_id` text,
	`name` text,
	`paired_at` integer,
	`failed_pair_attempts` integer DEFAULT 0 NOT NULL,
	`pair_locked_until` integer,
	`last_seen_at` integer,
	`flashed_by` text NOT NULL,
	`flashed_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `devices_user_idx` ON `devices` (`user_id`);--> statement-breakpoint
CREATE INDEX `devices_flashed_idx` ON `devices` (`flashed_at`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_focus_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`device_id` text,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`duration_seconds` integer,
	`end_reason` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
INSERT INTO `__new_focus_sessions`("id", "user_id", "device_id", "started_at", "ended_at", "duration_seconds", "end_reason", "created_at") SELECT "id", "user_id", NULL, "started_at", "ended_at", "duration_seconds", "end_reason", "created_at" FROM `focus_sessions`;--> statement-breakpoint
DROP TABLE `focus_sessions`;--> statement-breakpoint
ALTER TABLE `__new_focus_sessions` RENAME TO `focus_sessions`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `focus_sessions_user_started_idx` ON `focus_sessions` (`user_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `focus_sessions_device_idx` ON `focus_sessions` (`device_id`);
