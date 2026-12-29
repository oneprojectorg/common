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
CREATE TABLE "profile_stewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"profile_id" uuid NOT NULL,
	"steward_profile_id" uuid NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_by_profile_id" uuid,
	"accepted_by_profile_id" uuid,
	"deleted_by_profile_id" uuid,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "profile_stewards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "project_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"project_id" uuid NOT NULL,
	"process_instance_id" uuid NOT NULL,
	"proposal_id" uuid NOT NULL,
	"created_by_profile_id" uuid,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "project_proposals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "created_by_profile_id" uuid;--> statement-breakpoint
CREATE INDEX "profile_status_updates_profile_id_created_at_id_index" ON "profile_status_updates" ("profile_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "profile_status_updates_post_id_index" ON "profile_status_updates" ("post_id");--> statement-breakpoint
CREATE INDEX "profile_status_updates_created_by_profile_id_index" ON "profile_status_updates" ("created_by_profile_id");--> statement-breakpoint
CREATE UNIQUE INDEX "profile_stewards_live_unique" ON "profile_stewards" ("profile_id","steward_profile_id") WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "profile_stewards_steward_profile_id_index" ON "profile_stewards" ("steward_profile_id");--> statement-breakpoint
CREATE INDEX "profile_stewards_created_by_profile_id_index" ON "profile_stewards" ("created_by_profile_id");--> statement-breakpoint
CREATE INDEX "profile_stewards_accepted_by_profile_id_index" ON "profile_stewards" ("accepted_by_profile_id");--> statement-breakpoint
CREATE INDEX "profile_stewards_deleted_by_profile_id_index" ON "profile_stewards" ("deleted_by_profile_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_proposals_project_proposal_unique" ON "project_proposals" ("project_id","proposal_id");--> statement-breakpoint
CREATE INDEX "project_proposals_proposal_id_index" ON "project_proposals" ("proposal_id");--> statement-breakpoint
CREATE INDEX "project_proposals_project_id_index" ON "project_proposals" ("project_id");--> statement-breakpoint
CREATE INDEX "project_proposals_process_instance_id_index" ON "project_proposals" ("process_instance_id");--> statement-breakpoint
CREATE INDEX "projects_created_by_profile_id_index" ON "projects" ("created_by_profile_id");--> statement-breakpoint
ALTER TABLE "profile_status_updates" ADD CONSTRAINT "profile_status_updates_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_status_updates" ADD CONSTRAINT "profile_status_updates_post_id_posts_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "profile_status_updates" ADD CONSTRAINT "profile_status_updates_created_by_profile_id_profiles_id_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_steward_profile_id_profiles_id_fkey" FOREIGN KEY ("steward_profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_created_by_profile_id_profiles_id_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_accepted_by_profile_id_profiles_id_fkey" FOREIGN KEY ("accepted_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_deleted_by_profile_id_profiles_id_fkey" FOREIGN KEY ("deleted_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "project_proposals" ADD CONSTRAINT "project_proposals_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "project_proposals" ADD CONSTRAINT "project_proposals_created_by_profile_id_profiles_id_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "project_proposals" ADD CONSTRAINT "project_proposals_proposal_fkey" FOREIGN KEY ("process_instance_id","proposal_id") REFERENCES "decision_proposals"("process_instance_id","id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_created_by_profile_id_profiles_id_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
CREATE POLICY "service-role" ON "profile_status_updates" AS PERMISSIVE FOR ALL TO "service_role";--> statement-breakpoint
CREATE POLICY "service-role" ON "profile_stewards" AS PERMISSIVE FOR ALL TO "service_role";--> statement-breakpoint
CREATE POLICY "service-role" ON "project_proposals" AS PERMISSIVE FOR ALL TO "service_role";