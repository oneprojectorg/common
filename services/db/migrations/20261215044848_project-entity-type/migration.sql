ALTER TYPE "entity_type" ADD VALUE 'project';--> statement-breakpoint
ALTER TABLE "projects" DROP CONSTRAINT "projects_organization_id_organizations_id_fk";--> statement-breakpoint
ALTER TABLE "projects" DROP CONSTRAINT "projects_slug_unique";--> statement-breakpoint
DROP INDEX "projects_slug_index";--> statement-breakpoint
DROP INDEX "projects_organization_id_idx";--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "profile_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "process_instance_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "name";--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "slug";--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "description";--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "organization_id";--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_profile_id_key" UNIQUE("profile_id");--> statement-breakpoint
CREATE INDEX "projects_process_instance_id_index" ON "projects" ("process_instance_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_process_instance_id_decision_process_instances_id_fkey" FOREIGN KEY ("process_instance_id") REFERENCES "decision_process_instances"("id") ON DELETE SET NULL ON UPDATE CASCADE;