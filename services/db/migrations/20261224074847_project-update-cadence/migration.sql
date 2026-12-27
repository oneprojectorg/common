ALTER TABLE "projects" ADD COLUMN "update_cadence" jsonb;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "next_update_due_on" date;--> statement-breakpoint
CREATE INDEX "projects_next_update_due_on_index" ON "projects" ("next_update_due_on") WHERE "next_update_due_on" IS NOT NULL;