CREATE TABLE "profile_user_permissions_on_access_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"profile_user_id" uuid NOT NULL,
	"access_zone_id" uuid NOT NULL,
	"permission" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"updated_at" timestamp with time zone DEFAULT (now() AT TIME ZONE 'utc'::text),
	"deleted_at" timestamp with time zone,
	CONSTRAINT "pupoaz_profile_user_zone_unique" UNIQUE("profile_user_id","access_zone_id")
);
--> statement-breakpoint
ALTER TABLE "profile_user_permissions_on_access_zones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "pupoaz_access_zone_id_idx" ON "profile_user_permissions_on_access_zones" ("access_zone_id");--> statement-breakpoint
ALTER TABLE "profile_user_permissions_on_access_zones" ADD CONSTRAINT "profile_user_permissions_on_access_zones_L8LleRHyCWRc_fkey" FOREIGN KEY ("profile_user_id") REFERENCES "profile_users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "profile_user_permissions_on_access_zones" ADD CONSTRAINT "profile_user_permissions_on_access_zones_k397SoWXk8Um_fkey" FOREIGN KEY ("access_zone_id") REFERENCES "access_zones"("id") ON DELETE CASCADE;--> statement-breakpoint
CREATE POLICY "service-role" ON "profile_user_permissions_on_access_zones" AS PERMISSIVE FOR ALL TO "service_role";