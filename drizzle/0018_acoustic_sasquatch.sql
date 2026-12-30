ALTER TABLE `api_keys` ADD `allowed_groups` text;--> statement-breakpoint
ALTER TABLE `providers` ADD `priority` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `providers` ADD `route_group` text DEFAULT 'default' NOT NULL;