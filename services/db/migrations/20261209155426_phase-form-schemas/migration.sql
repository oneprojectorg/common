CREATE TYPE "decision_process_phase_form_schema_type" AS ENUM('proposal', 'review');--> statement-breakpoint
CREATE TABLE "decision_process_phase_form_schemas" (
	"process_phase_id" uuid,
	"form_schema_id" uuid,
	"type" "decision_process_phase_form_schema_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	CONSTRAINT "decision_process_phase_form_schemas_pkey" PRIMARY KEY("process_phase_id","form_schema_id")
);
--> statement-breakpoint
ALTER TABLE "decision_process_phase_form_schemas" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "decision_process_phase_form_schemas_form_schema_id_index" ON "decision_process_phase_form_schemas" ("form_schema_id");--> statement-breakpoint
ALTER TABLE "decision_process_phase_form_schemas" ADD CONSTRAINT "decision_process_phase_form_schemas_yOkk1CQGA3nq_fkey" FOREIGN KEY ("process_phase_id") REFERENCES "decision_process_phases"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "decision_process_phase_form_schemas" ADD CONSTRAINT "decision_process_phase_form_schemas_yUviJtMWrG1Y_fkey" FOREIGN KEY ("form_schema_id") REFERENCES "decision_form_schemas"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
CREATE POLICY "service-role" ON "decision_process_phase_form_schemas" AS PERMISSIVE FOR ALL TO "service_role";