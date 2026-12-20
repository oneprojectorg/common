DROP INDEX IF EXISTS "project_proposals_proposal_live_unique";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "project_proposals_project_proposal_unique" ON "project_proposals" ("project_id","proposal_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "project_proposals_proposal_id_index" ON "project_proposals" ("proposal_id");