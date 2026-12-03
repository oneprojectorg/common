CREATE TABLE "decision_ballot_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"process_instance_id" uuid NOT NULL,
	"phase_id" text NOT NULL,
	"taxonomy_term_id" uuid,
	"locale" text NOT NULL,
	"first_sheet_number" integer NOT NULL,
	"last_sheet_number" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"printed_by_profile_id" uuid,
	"voided_at" timestamp with time zone,
	"voided_by_profile_id" uuid,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone,
	CONSTRAINT "decision_ballot_batches_sheet_range_chk" CHECK ("first_sheet_number" >= 1 AND "last_sheet_number" >= "first_sheet_number")
);
--> statement-breakpoint
ALTER TABLE "decision_ballot_batches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "decision_process_instances" ADD COLUMN "next_ballot_sheet_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "decision_ballot_batches_instance_first_sheet_uniq" ON "decision_ballot_batches" ("process_instance_id","first_sheet_number");--> statement-breakpoint
CREATE INDEX "decision_ballot_batches_taxonomy_term_idx" ON "decision_ballot_batches" ("taxonomy_term_id") WHERE taxonomy_term_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "decision_ballot_batches_printed_by_profile_idx" ON "decision_ballot_batches" ("printed_by_profile_id") WHERE printed_by_profile_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX "decision_ballot_batches_voided_by_profile_idx" ON "decision_ballot_batches" ("voided_by_profile_id") WHERE voided_by_profile_id IS NOT NULL;--> statement-breakpoint
ALTER TABLE "decision_ballot_batches" ADD CONSTRAINT "decision_ballot_batches_X674l1qfqqqi_fkey" FOREIGN KEY ("process_instance_id") REFERENCES "decision_process_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "decision_ballot_batches" ADD CONSTRAINT "decision_ballot_batches_taxonomy_term_id_taxonomyTerms_id_fkey" FOREIGN KEY ("taxonomy_term_id") REFERENCES "taxonomyTerms"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_ballot_batches" ADD CONSTRAINT "decision_ballot_batches_printed_by_profile_id_profiles_id_fkey" FOREIGN KEY ("printed_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_ballot_batches" ADD CONSTRAINT "decision_ballot_batches_voided_by_profile_id_profiles_id_fkey" FOREIGN KEY ("voided_by_profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;--> statement-breakpoint
CREATE POLICY "service-role" ON "decision_ballot_batches" AS PERMISSIVE FOR ALL TO "service_role";