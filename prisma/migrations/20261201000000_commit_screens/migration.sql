-- CreateTable
CREATE TABLE "CommitScreens" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "repositoryKey" TEXT NOT NULL,
    "changeKey" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "stage" TEXT,
    "attemptRunId" TEXT,
    "attemptModel" TEXT,
    "startedAt" DATETIME NOT NULL,
    "error" TEXT,
    "logFile" TEXT,
    "missingRecipePath" TEXT,
    "runId" TEXT,
    "model" TEXT,
    "summary" TEXT,
    "screens" TEXT,
    "durationMs" INTEGER,
    "costUsd" REAL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "CommitScreens_repositoryKey_changeKey_key" ON "CommitScreens"("repositoryKey", "changeKey");

-- CreateIndex
CREATE INDEX "CommitScreens_attemptRunId_idx" ON "CommitScreens"("attemptRunId");
