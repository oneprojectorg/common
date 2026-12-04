ALTER TABLE "profile_invites" ADD COLUMN "metadata" jsonb;--> statement-breakpoint
ALTER TABLE "profile_invites" ALTER COLUMN "access_role_id" DROP NOT NULL;
