-- Integrity rules Prisma cannot express.
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_not_self" CHECK ("fromId" <> "toId");
ALTER TABLE "TaskDependency" ADD CONSTRAINT "TaskDependency_type" CHECK ("type" IN ('BLOCKS', 'RELATES'));
ALTER TABLE "Task" ADD CONSTRAINT "Task_estimate_positive" CHECK ("estimateHours" IS NULL OR "estimateHours" >= 0);
ALTER TABLE "Task" ADD CONSTRAINT "Task_parent_not_self" CHECK ("parentId" IS NULL OR "parentId" <> "id");
ALTER TABLE "Sprint" ADD CONSTRAINT "Sprint_dates" CHECK ("endDate" >= "startDate");
ALTER TABLE "TimeEntry" ADD CONSTRAINT "TimeEntry_minutes" CHECK ("minutes" >= 0);
-- One running timer per person, one active sprint per project, one owner per workspace.
CREATE UNIQUE INDEX "TimeEntry_one_running" ON "TimeEntry" ("userId") WHERE "startedAt" IS NOT NULL;
CREATE UNIQUE INDEX "Sprint_one_active" ON "Sprint" ("projectId") WHERE "startedAt" IS NOT NULL AND "completedAt" IS NULL;
CREATE UNIQUE INDEX "Membership_one_owner" ON "Membership" ("workspaceId") WHERE "role" = 'OWNER';

-- Full-text search.
CREATE INDEX "Task_fts" ON "Task" USING GIN (to_tsvector('english', "title" || ' ' || "description"));
CREATE INDEX "Document_fts" ON "Document" USING GIN (to_tsvector('english', "title" || ' ' || "text"));
CREATE INDEX "Comment_fts" ON "Comment" USING GIN (to_tsvector('english', "body"));
CREATE INDEX "Message_fts" ON "Message" USING GIN (to_tsvector('english', "body"));
CREATE INDEX "Project_fts" ON "Project" USING GIN (to_tsvector('english', "name" || ' ' || "description"));
