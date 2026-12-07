-- CreateTable
CREATE TABLE "ChangeRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reviewId" TEXT NOT NULL,
    "repositoryKey" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "activity" TEXT,
    "startSha" TEXT NOT NULL,
    "resultSha" TEXT,
    "summary" TEXT,
    "error" TEXT,
    "notes" TEXT NOT NULL DEFAULT '[]',
    "noteCount" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER,
    "costUsd" REAL,
    "startedAt" DATETIME NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "ChangeRun_reviewId_key" ON "ChangeRun"("reviewId");
