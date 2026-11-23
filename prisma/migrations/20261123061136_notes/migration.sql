-- CreateTable
CREATE TABLE "Note" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "repositoryKey" TEXT NOT NULL,
    "changeKey" TEXT NOT NULL,
    "commitSubject" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "path" TEXT,
    "side" TEXT,
    "startLine" INTEGER,
    "endLine" INTEGER,
    "lineText" TEXT,
    "kind" TEXT NOT NULL,
    "action" TEXT,
    "targetChangeKey" TEXT,
    "targetCommitSubject" TEXT,
    "body" TEXT NOT NULL,
    "exchanges" TEXT NOT NULL DEFAULT '[]',
    "sessionId" TEXT,
    "sentAt" DATETIME,
    "sentTo" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "Note_repositoryKey_changeKey_idx" ON "Note"("repositoryKey", "changeKey");

-- CreateIndex
CREATE INDEX "Note_repositoryKey_commitSubject_idx" ON "Note"("repositoryKey", "commitSubject");
