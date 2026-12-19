CREATE TABLE "profile_status_updates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"profile_id" uuid NOT NULL,
	"status" text NOT NULL,
	"post_id" uuid,
	"created_by_profile_id" uuid,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "profile_status_updates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "profile_status_updates_profile_id_created_at_id_index" ON "profile_status_updates" ("profile_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "profile_status_updates_post_id_index" ON "profile_status_updates" ("post_id");--> statement-breakpoint
CREATE INDEX "profile_status_updates_created_by_profile_id_index" ON "profile_status_updates" ("created_by_profile_id");--> statement-breakpoint
ALTER TABLE "profile_status_updates" ADD CONSTRAINT "profile_status_updates_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_status_updates" ADD CONSTRAINT "profile_status_updates_post_id_posts_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "profile_status_updates" ADD CONSTRAINT "profile_status_updates_created_by_profile_id_profiles_id_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE POLICY "service-role" ON "profile_status_updates" AS PERMISSIVE FOR ALL TO "service_role";