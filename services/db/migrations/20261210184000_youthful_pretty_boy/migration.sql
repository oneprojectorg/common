ALTER TABLE "notifications" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
DROP INDEX "notifications_auth_user_id_needs_action_idx";--> statement-breakpoint
CREATE INDEX "notifications_auth_user_id_needs_action_idx" ON "notifications" ("auth_user_id","created_at" DESC,"id" DESC) WHERE action_required AND resolved_at IS NULL;