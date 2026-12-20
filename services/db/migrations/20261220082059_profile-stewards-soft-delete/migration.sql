DROP INDEX "profile_stewards_profile_id_steward_profile_id_index";--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD COLUMN "deleted_by_profile_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "profile_stewards_live_unique" ON "profile_stewards" ("profile_id","steward_profile_id") WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "profile_stewards_deleted_by_profile_id_index" ON "profile_stewards" ("deleted_by_profile_id");--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_deleted_by_profile_id_profiles_id_fkey" FOREIGN KEY ("deleted_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;