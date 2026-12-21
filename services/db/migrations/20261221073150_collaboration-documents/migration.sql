CREATE TABLE "collaboration_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL UNIQUE,
	"state" bytea NOT NULL,
	"fragments_json" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "collaboration_documents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "service-role" ON "collaboration_documents" AS PERMISSIVE FOR ALL TO "service_role";