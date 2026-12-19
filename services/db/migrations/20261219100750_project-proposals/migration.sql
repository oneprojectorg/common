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
CREATE UNIQUE INDEX "project_proposals_proposal_live_unique" ON "project_proposals" ("proposal_id") WHERE "deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "project_proposals_project_id_index" ON "project_proposals" ("project_id");--> statement-breakpoint
CREATE INDEX "project_proposals_process_instance_id_index" ON "project_proposals" ("process_instance_id");--> statement-breakpoint
ALTER TABLE "project_proposals" ADD CONSTRAINT "project_proposals_project_id_projects_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "project_proposals" ADD CONSTRAINT "project_proposals_created_by_profile_id_profiles_id_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "project_proposals" ADD CONSTRAINT "project_proposals_proposal_fkey" FOREIGN KEY ("process_instance_id","proposal_id") REFERENCES "decision_proposals"("process_instance_id","id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
CREATE POLICY "service-role" ON "project_proposals" AS PERMISSIVE FOR ALL TO "service_role";