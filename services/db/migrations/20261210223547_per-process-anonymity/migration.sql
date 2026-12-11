CREATE TABLE IF NOT EXISTS "process_pseudonyms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"profile_id" uuid NOT NULL,
	"auth_user_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"is_anonymous" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone,
	CONSTRAINT "process_pseudonyms_profile_auth_user_unique" UNIQUE("profile_id","auth_user_id"),
	CONSTRAINT "process_pseudonyms_profile_number_unique" UNIQUE("profile_id","number")
);
--> statement-breakpoint
ALTER TABLE "process_pseudonyms" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "process_pseudonyms" ADD CONSTRAINT "process_pseudonyms_profile_id_profiles_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "process_pseudonyms" ADD CONSTRAINT "process_pseudonyms_auth_user_id_users_id_fkey" FOREIGN KEY ("auth_user_id") REFERENCES "auth"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DROP POLICY IF EXISTS "service-role" ON "process_pseudonyms";--> statement-breakpoint
CREATE POLICY "service-role" ON "process_pseudonyms" AS PERMISSIVE FOR ALL TO "service_role";
