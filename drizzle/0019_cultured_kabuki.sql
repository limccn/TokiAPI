ALTER TABLE `api_keys` ADD `redact_secrets` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `providers` ADD `auth_mode` text DEFAULT 'api_key' NOT NULL;--> statement-breakpoint
ALTER TABLE `providers` ADD `api_keys_pool_enc` text;