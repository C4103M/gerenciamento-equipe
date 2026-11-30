-- DropIndex
DROP INDEX "ProblemLog_teamId_idx";

-- DropIndex
DROP INDEX "ProblemLog_userId_idx";

-- DropIndex
DROP INDEX "VerificationToken_token_idx";

-- AlterTable
ALTER TABLE "ProblemLog" ADD COLUMN     "hasSolutionCode" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Notification_proposedProblemId_idx" ON "Notification"("proposedProblemId");

-- CreateIndex
CREATE INDEX "ProblemLog_teamId_externalId_idx" ON "ProblemLog"("teamId", "externalId");

-- CreateIndex
CREATE INDEX "ProblemLog_teamId_url_idx" ON "ProblemLog"("teamId", "url");

-- CreateIndex
CREATE INDEX "ProblemLog_teamId_userId_createdAt_idx" ON "ProblemLog"("teamId", "userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ProblemLog_teamId_solved_createdAt_idx" ON "ProblemLog"("teamId", "solved", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ProblemLog_teamId_platform_createdAt_idx" ON "ProblemLog"("teamId", "platform", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ProposedProblem_teamId_createdAt_idx" ON "ProposedProblem"("teamId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "ProposedProblem_teamId_status_idx" ON "ProposedProblem"("teamId", "status");

-- CreateIndex
CREATE INDEX "ProposedProblem_teamId_assigneeId_status_idx" ON "ProposedProblem"("teamId", "assigneeId", "status");

-- CreateIndex
CREATE INDEX "ProposedProblem_teamId_externalId_idx" ON "ProposedProblem"("teamId", "externalId");

-- CreateIndex
CREATE INDEX "ProposedProblem_teamId_url_idx" ON "ProposedProblem"("teamId", "url");

-- CreateIndex
CREATE INDEX "ProposedProblem_resultingLogId_idx" ON "ProposedProblem"("resultingLogId");

-- CreateIndex
CREATE INDEX "User_teamId_createdAt_idx" ON "User"("teamId", "createdAt");

-- CreateIndex
CREATE INDEX "VerificationToken_userId_usedAt_createdAt_idx" ON "VerificationToken"("userId", "usedAt", "createdAt" DESC);

-- Backfill hasSolutionCode for existing ProblemLog rows
UPDATE "ProblemLog" SET "hasSolutionCode" = ("solutionCode" IS NOT NULL);
