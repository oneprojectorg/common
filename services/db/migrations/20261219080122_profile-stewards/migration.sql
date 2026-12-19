CREATE TABLE "profile_stewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"profile_id" uuid NOT NULL,
	"steward_profile_id" uuid NOT NULL,
	"accepted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "profile_stewards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "profile_stewards_profile_id_steward_profile_id_index" ON "profile_stewards" ("profile_id","steward_profile_id");--> statement-breakpoint
CREATE INDEX "profile_stewards_steward_profile_id_index" ON "profile_stewards" ("steward_profile_id");--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_stewards" ADD CONSTRAINT "profile_stewards_steward_profile_id_profiles_id_fkey" FOREIGN KEY ("steward_profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;--> statement-breakpoint
CREATE POLICY "service-role" ON "profile_stewards" AS PERMISSIVE FOR ALL TO "service_role";