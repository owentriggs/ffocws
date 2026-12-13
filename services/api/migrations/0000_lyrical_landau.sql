CREATE TABLE `admin_audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`admin_email` text NOT NULL,
	`action` text NOT NULL,
	`target_type` text,
	`target_id` text,
	`detail` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `devices` (
	`mac` text PRIMARY KEY NOT NULL,
	`board` text NOT NULL,
	`feedback` text NOT NULL,
	`firmware_version` text NOT NULL,
	`flashed_by` text NOT NULL,
	`flashed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `docks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`serial` text NOT NULL,
	`name` text,
	`firmware_version` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `docks_serial_unique` ON `docks` (`serial`);--> statement-breakpoint
CREATE INDEX `docks_user_idx` ON `docks` (`user_id`);--> statement-breakpoint
CREATE TABLE `firmware_releases` (
	`id` text PRIMARY KEY NOT NULL,
	`version` text NOT NULL,
	`board` text NOT NULL,
	`r2_key` text NOT NULL,
	`sha256` text NOT NULL,
	`notes` text,
	`is_current` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `focus_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`dock_id` text,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`duration_seconds` integer,
	`end_reason` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `focus_sessions_user_started_idx` ON `focus_sessions` (`user_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`language` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`last_seen_at` integer,
	`created_at` integer NOT NULL
);
