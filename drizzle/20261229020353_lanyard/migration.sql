CREATE TABLE `change` (
	`company_id` text NOT NULL,
	`seq` integer NOT NULL,
	`part` integer NOT NULL,
	`id` text NOT NULL,
	`at` text NOT NULL,
	`by_id` text NOT NULL,
	`by_name` text NOT NULL,
	`say` text NOT NULL,
	`patches` text NOT NULL,
	`undoes` text DEFAULT '' NOT NULL,
	`undone_by` text DEFAULT '' NOT NULL,
	CONSTRAINT `change_pk` PRIMARY KEY(`company_id`, `seq`, `part`),
	CONSTRAINT `fk_change_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `company` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`places` text NOT NULL,
	`seq` integer DEFAULT 0 NOT NULL,
	`upload_key` text UNIQUE,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `email_day` (
	`day` text PRIMARY KEY,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `field_level` (
	`company_id` text NOT NULL,
	`id` text NOT NULL,
	`level` text NOT NULL,
	CONSTRAINT `field_level_pk` PRIMARY KEY(`company_id`, `id`),
	CONSTRAINT `fk_field_level_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `invitation` (
	`id` text PRIMARY KEY,
	`company_id` text NOT NULL,
	`token_hash` text NOT NULL UNIQUE,
	`email` text NOT NULL,
	`role` text NOT NULL,
	`person_id` text DEFAULT '' NOT NULL,
	`by_name` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer,
	CONSTRAINT `fk_invitation_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `link` (
	`id` text PRIMARY KEY,
	`company_id` text NOT NULL,
	`token` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`teams` text NOT NULL,
	`is_on` integer NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_link_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `member` (
	`id` text PRIMARY KEY,
	`company_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`person_id` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_member_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_member_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `open_job` (
	`company_id` text NOT NULL,
	`id` text NOT NULL,
	`team_id` text NOT NULL,
	`title` text NOT NULL,
	`note` text NOT NULL,
	`since` text NOT NULL,
	`sort_order` integer NOT NULL,
	CONSTRAINT `open_job_pk` PRIMARY KEY(`company_id`, `id`),
	CONSTRAINT `fk_open_job_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `person` (
	`company_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`job` text NOT NULL,
	`ask` text NOT NULL,
	`place` text NOT NULL,
	`hours` text NOT NULL,
	`start` text NOT NULL,
	`languages` text NOT NULL,
	`email` text NOT NULL,
	`phone` text NOT NULL,
	`birthday` text NOT NULL,
	`leave` text,
	`employee_id` text NOT NULL,
	`photo` text NOT NULL,
	`photo_alt` text NOT NULL,
	`meet` text NOT NULL,
	CONSTRAINT `person_pk` PRIMARY KEY(`company_id`, `id`),
	CONSTRAINT `fk_person_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `reporting_line` (
	`company_id` text NOT NULL,
	`id` text NOT NULL,
	`from_id` text NOT NULL,
	`to_id` text NOT NULL,
	`kind` text NOT NULL,
	`note` text NOT NULL,
	CONSTRAINT `reporting_line_pk` PRIMARY KEY(`company_id`, `id`),
	CONSTRAINT `fk_reporting_line_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `role` (
	`company_id` text NOT NULL,
	`id` text NOT NULL,
	`team_id` text NOT NULL,
	`title` text NOT NULL,
	CONSTRAINT `role_pk` PRIMARY KEY(`company_id`, `id`),
	CONSTRAINT `fk_role_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `seat` (
	`company_id` text NOT NULL,
	`id` text NOT NULL,
	`role_id` text NOT NULL,
	`person_id` text NOT NULL,
	`main` integer NOT NULL,
	`sort_order` integer NOT NULL,
	CONSTRAINT `seat_pk` PRIMARY KEY(`company_id`, `id`),
	CONSTRAINT `fk_seat_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `sheet` (
	`id` text PRIMARY KEY,
	`company_id` text NOT NULL,
	`name` text NOT NULL,
	`note` text NOT NULL,
	`by_id` text NOT NULL,
	`by_name` text NOT NULL,
	`status` text NOT NULL,
	`real_on` text DEFAULT '' NOT NULL,
	`held` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_sheet_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `sheet_change` (
	`sheet_id` text NOT NULL,
	`id` text NOT NULL,
	`sort_order` integer NOT NULL,
	`op` text NOT NULL,
	CONSTRAINT `sheet_change_pk` PRIMARY KEY(`sheet_id`, `id`),
	CONSTRAINT `fk_sheet_change_sheet_id_sheet_id_fk` FOREIGN KEY (`sheet_id`) REFERENCES `sheet`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `sheet_share` (
	`sheet_id` text NOT NULL,
	`member_id` text NOT NULL,
	CONSTRAINT `sheet_share_pk` PRIMARY KEY(`sheet_id`, `member_id`),
	CONSTRAINT `fk_sheet_share_sheet_id_sheet_id_fk` FOREIGN KEY (`sheet_id`) REFERENCES `sheet`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_sheet_share_member_id_member_id_fk` FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `team` (
	`company_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`parent_id` text NOT NULL,
	`lead_id` text NOT NULL,
	`about` text NOT NULL,
	`sort_order` integer NOT NULL,
	`floor` text NOT NULL,
	`interim` text NOT NULL,
	CONSTRAINT `team_pk` PRIMARY KEY(`company_id`, `id`),
	CONSTRAINT `fk_team_company_id_company_id_fk` FOREIGN KEY (`company_id`) REFERENCES `company`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `change_company_at_idx` ON `change` (`company_id`,`at`);--> statement-breakpoint
CREATE INDEX `invitation_company_idx` ON `invitation` (`company_id`);--> statement-breakpoint
CREATE INDEX `link_company_idx` ON `link` (`company_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `member_company_user_idx` ON `member` (`company_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `member_user_idx` ON `member` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `reporting_line_main_idx` ON `reporting_line` (`company_id`,`from_id`) WHERE "reporting_line"."kind" = 'main';--> statement-breakpoint
CREATE INDEX `sheet_company_idx` ON `sheet` (`company_id`,`status`);