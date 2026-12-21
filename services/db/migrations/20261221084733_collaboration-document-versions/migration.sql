CREATE TYPE "collaboration_document_version_kind" AS ENUM('submitted', 'updated', 'resubmitted');--> statement-breakpoint
CREATE TABLE "collaboration_document_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"document_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"kind" "collaboration_document_version_kind" NOT NULL,
	"state" bytea NOT NULL,
	"fragments_json" jsonb NOT NULL,
	"created_by_profile_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collaboration_document_versions_document_id_number_unique" UNIQUE("document_id","number")
);
--> statement-breakpoint
ALTER TABLE "collaboration_document_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "collaboration_document_versions_created_by_profile_id_index" ON "collaboration_document_versions" ("created_by_profile_id") WHERE "created_by_profile_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "collaboration_document_versions" ADD CONSTRAINT "collaboration_document_versions_cc9K2bgtSvny_fkey" FOREIGN KEY ("document_id") REFERENCES "collaboration_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "collaboration_document_versions" ADD CONSTRAINT "collaboration_document_versions_of2iLCylKEAN_fkey" FOREIGN KEY ("created_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
CREATE POLICY "service-role" ON "collaboration_document_versions" AS PERMISSIVE FOR ALL TO "service_role";