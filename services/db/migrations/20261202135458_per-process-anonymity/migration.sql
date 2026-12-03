ALTER TABLE "decision_process_instances" ADD COLUMN "next_participant_number" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "profile_users" ADD COLUMN "is_anonymous" boolean DEFAULT false NOT NULL;

-- The data backfill that carries the old global anonymity choice into
-- per-process membership rows is deliberately not part of this migration.
-- Run it by hand when wanted:
--   pnpm w:db backfill:per-process-anonymity -- --dry-run
