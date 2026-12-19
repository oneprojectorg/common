ALTER TABLE "profile_stewards" ADD COLUMN "created_by_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD COLUMN "accepted_by_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "created_by_profile_id" uuid;--> statement-breakpoint
CREATE INDEX "profile_stewards_created_by_profile_id_index" ON "profile_stewards" ("created_by_profile_id");--> statement-breakpoint
CREATE INDEX "profile_stewards_accepted_by_profile_id_index" ON "profile_stewards" ("accepted_by_profile_id");--> statement-breakpoint
CREATE INDEX "projects_created_by_profile_id_index" ON "projects" ("created_by_profile_id");--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_created_by_profile_id_profiles_id_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_accepted_by_profile_id_profiles_id_fkey" FOREIGN KEY ("accepted_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_created_by_profile_id_profiles_id_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;