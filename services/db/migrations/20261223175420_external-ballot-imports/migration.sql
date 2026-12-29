CREATE TABLE "decision_external_ballot_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"process_instance_id" uuid NOT NULL,
	"uploaded_by_profile_id" uuid,
	"file_count" integer NOT NULL,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "decision_external_ballot_imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "decision_external_ballot_scans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"import_id" uuid NOT NULL,
	"process_instance_id" uuid NOT NULL,
	"batch_id" uuid,
	"ballot_number" integer,
	"storage_path" text NOT NULL,
	"page_index" integer DEFAULT 0 NOT NULL,
	"status" text NOT NULL,
	"reading" jsonb,
	"review" jsonb,
	"aside_reason" text,
	"rectified_storage_path" text,
	"vote_submission_id" uuid UNIQUE,
	"reviewed_by_profile_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone,
	CONSTRAINT "decision_external_ballot_scans_status_chk" CHECK ("status" IN ('pending', 'reading', 'ready', 'needs_review', 'duplicate', 'not_counted', 'counted', 'removed', 'failed')),
	CONSTRAINT "decision_external_ballot_scans_aside_reason_chk" CHECK ("aside_reason" IN ('blank', 'unreadable', 'not_a_ballot', 'wrong_sheet', 'other'))
);
--> statement-breakpoint
ALTER TABLE "decision_external_ballot_scans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" DROP CONSTRAINT "decisions_vote_submissions_process_instance_id_submitted_by_profile_id_unique";--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" ADD COLUMN "external_ballot_scan_id" uuid;--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" ADD COLUMN "cast_by_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" ADD COLUMN "source" text DEFAULT 'web' NOT NULL;--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" ALTER COLUMN "submitted_by_profile_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" ADD CONSTRAINT "decisions_vote_submissions_external_ballot_scan_id_key" UNIQUE("external_ballot_scan_id");--> statement-breakpoint
CREATE INDEX "decision_external_ballot_imports_instance_idx" ON "decision_external_ballot_imports" ("process_instance_id");--> statement-breakpoint
CREATE INDEX "decision_external_ballot_scans_instance_id_idx" ON "decision_external_ballot_scans" ("process_instance_id","id");--> statement-breakpoint
CREATE INDEX "decision_external_ballot_scans_import_idx" ON "decision_external_ballot_scans" ("import_id");--> statement-breakpoint
CREATE UNIQUE INDEX "decision_external_ballot_scans_storage_page_uniq" ON "decision_external_ballot_scans" ("storage_path","page_index");--> statement-breakpoint
CREATE UNIQUE INDEX "decision_external_ballot_scans_counted_number_uniq" ON "decision_external_ballot_scans" ("process_instance_id","ballot_number") WHERE status = 'counted';--> statement-breakpoint
CREATE UNIQUE INDEX "decisions_vote_submissions_instance_voter_uniq" ON "decisions_vote_submissions" ("process_instance_id","submitted_by_profile_id") WHERE submitted_by_profile_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_imports" ADD CONSTRAINT "decision_external_ballot_imports_uxFrTPnfx8hW_fkey" FOREIGN KEY ("process_instance_id") REFERENCES "decision_process_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_imports" ADD CONSTRAINT "decision_external_ballot_imports_B8POKuXusHcS_fkey" FOREIGN KEY ("uploaded_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_scans" ADD CONSTRAINT "decision_external_ballot_scans_qYBDtgphyy0h_fkey" FOREIGN KEY ("import_id") REFERENCES "decision_external_ballot_imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_scans" ADD CONSTRAINT "decision_external_ballot_scans_qwEyuI5GZivY_fkey" FOREIGN KEY ("process_instance_id") REFERENCES "decision_process_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_scans" ADD CONSTRAINT "decision_external_ballot_scans_PBTaiURBwBza_fkey" FOREIGN KEY ("batch_id") REFERENCES "decision_external_ballot_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_scans" ADD CONSTRAINT "decision_external_ballot_scans_efAoPIxKlexT_fkey" FOREIGN KEY ("vote_submission_id") REFERENCES "decisions_vote_submissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_scans" ADD CONSTRAINT "decision_external_ballot_scans_I8smejJDxMRH_fkey" FOREIGN KEY ("reviewed_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" ADD CONSTRAINT "decisions_vote_submissions_sMaEMuMogNAk_fkey" FOREIGN KEY ("external_ballot_scan_id") REFERENCES "decision_external_ballot_scans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" ADD CONSTRAINT "decisions_vote_submissions_cast_by_profile_id_profiles_id_fkey" FOREIGN KEY ("cast_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" ADD CONSTRAINT "decisions_vote_submissions_voter_or_scan_chk" CHECK (("submitted_by_profile_id" IS NOT NULL) <> ("external_ballot_scan_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "decisions_vote_submissions" ADD CONSTRAINT "decisions_vote_submissions_source_chk" CHECK ("source" IN ('web', 'sms', 'paper'));--> statement-breakpoint
CREATE POLICY "service-role" ON "decision_external_ballot_imports" AS PERMISSIVE FOR ALL TO "service_role";--> statement-breakpoint
CREATE POLICY "service-role" ON "decision_external_ballot_scans" AS PERMISSIVE FOR ALL TO "service_role";