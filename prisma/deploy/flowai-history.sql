BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT pg_advisory_xact_lock(621746318);

CREATE TABLE IF NOT EXISTS "CopilotProfile" (
    "id" TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT,
    "preferences" TEXT NOT NULL,
    CONSTRAINT "CopilotProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CopilotProfile_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "CopilotConversation" (
    "id" TEXT PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT,
    "title" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CopilotConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CopilotConversation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "CopilotTurn" (
    "id" TEXT PRIMARY KEY,
    "conversationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "prompt" TEXT NOT NULL,
    "reply" TEXT,
    "error" BOOLEAN NOT NULL DEFAULT false,
    "steps" JSONB,
    "createdTasks" JSONB,
    CONSTRAINT "CopilotTurn_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "CopilotConversation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "CopilotProfile_userId_idx" ON "CopilotProfile"("userId");
CREATE INDEX IF NOT EXISTS "CopilotProfile_workspaceId_idx" ON "CopilotProfile"("workspaceId");
CREATE INDEX IF NOT EXISTS "CopilotConversation_userId_workspaceId_updatedAt_id_idx" ON "CopilotConversation"("userId", "workspaceId", "updatedAt", "id");
CREATE INDEX IF NOT EXISTS "CopilotConversation_workspaceId_idx" ON "CopilotConversation"("workspaceId");
CREATE INDEX IF NOT EXISTS "CopilotTurn_conversationId_createdAt_id_idx" ON "CopilotTurn"("conversationId", "createdAt", "id");
CREATE INDEX IF NOT EXISTS "Notification_taskId_idx" ON "Notification"("taskId");
CREATE INDEX IF NOT EXISTS "TimeEntry_taskId_idx" ON "TimeEntry"("taskId");

COMMIT;
