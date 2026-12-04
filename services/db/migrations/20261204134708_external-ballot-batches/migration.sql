CREATE TABLE "decision_external_ballot_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"process_instance_id" uuid NOT NULL,
	"phase_id" text NOT NULL,
	"taxonomy_term_id" uuid,
	"locale" text NOT NULL,
	"first_ballot_number" integer NOT NULL,
	"last_ballot_number" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"issued_by_profile_id" uuid,
	"voided_at" timestamp with time zone,
	"voided_by_profile_id" uuid,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone,
	CONSTRAINT "decision_external_ballot_batches_ballot_range_chk" CHECK ("first_ballot_number" >= 1 AND "last_ballot_number" >= "first_ballot_number")
);
--> statement-breakpoint
ALTER TABLE "decision_external_ballot_batches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "decision_process_instances" ADD COLUMN "next_external_ballot_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "decision_external_ballot_batches_instance_first_ballot_uniq" ON "decision_external_ballot_batches" ("process_instance_id","first_ballot_number");--> statement-breakpoint
CREATE INDEX "decision_external_ballot_batches_taxonomy_term_idx" ON "decision_external_ballot_batches" ("taxonomy_term_id") WHERE taxonomy_term_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "decision_external_ballot_batches_issued_by_profile_idx" ON "decision_external_ballot_batches" ("issued_by_profile_id") WHERE issued_by_profile_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "decision_external_ballot_batches_voided_by_profile_idx" ON "decision_external_ballot_batches" ("voided_by_profile_id") WHERE voided_by_profile_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_batches" ADD CONSTRAINT "decision_external_ballot_batches_azkeZD6MAAy4_fkey" FOREIGN KEY ("process_instance_id") REFERENCES "decision_process_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_batches" ADD CONSTRAINT "decision_external_ballot_batches_vWbZdflgqAoi_fkey" FOREIGN KEY ("taxonomy_term_id") REFERENCES "taxonomyTerms"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_batches" ADD CONSTRAINT "decision_external_ballot_batches_I7IlhSnNzcKl_fkey" FOREIGN KEY ("issued_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_external_ballot_batches" ADD CONSTRAINT "decision_external_ballot_batches_sCdcmrKioyvx_fkey" FOREIGN KEY ("voided_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
CREATE POLICY "service-role" ON "decision_external_ballot_batches" AS PERMISSIVE FOR ALL TO "service_role";