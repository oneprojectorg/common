ALTER TABLE "process_pseudonyms" DROP CONSTRAINT "process_pseudonyms_profile_auth_user_unique";--> statement-breakpoint
ALTER TABLE "process_pseudonyms" ADD COLUMN "retired_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "process_pseudonyms_profile_auth_user_unique" ON "process_pseudonyms" ("profile_id","auth_user_id") WHERE "retired_at" IS NULL;