/*
  Warnings:

  - You are about to drop the column `sentTo` on the `Note` table. All the data in the column will be lost.
  - You are about to drop the column `thread` on the `Review` table. All the data in the column will be lost.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Note" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "repositoryKey" TEXT NOT NULL,
    "changeKey" TEXT NOT NULL,
    "commitSubject" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "path" TEXT,
    "side" TEXT,
    "startLine" INTEGER,
    "endLine" INTEGER,
    "linesUnchanged" BOOLEAN NOT NULL DEFAULT false,
    "lineText" TEXT,
    "kind" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "replies" TEXT NOT NULL DEFAULT '[]',
    "exchanges" TEXT NOT NULL DEFAULT '[]',
    "sessionId" TEXT,
    "sentAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Note" ("body", "changeKey", "commitSha", "commitSubject", "createdAt", "endLine", "exchanges", "id", "kind", "lineText", "linesUnchanged", "path", "replies", "repositoryKey", "sentAt", "sessionId", "side", "startLine", "updatedAt") SELECT "body", "changeKey", "commitSha", "commitSubject", "createdAt", "endLine", "exchanges", "id", "kind", "lineText", "linesUnchanged", "path", "replies", "repositoryKey", "sentAt", "sessionId", "side", "startLine", "updatedAt" FROM "Note";
DROP TABLE "Note";
ALTER TABLE "new_Note" RENAME TO "Note";
CREATE INDEX "Note_repositoryKey_changeKey_idx" ON "Note"("repositoryKey", "changeKey");
CREATE INDEX "Note_repositoryKey_commitSubject_idx" ON "Note"("repositoryKey", "commitSubject");
CREATE TABLE "new_Review" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "repositoryKey" TEXT NOT NULL,
    "repositoryPath" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "baseRef" TEXT NOT NULL,
    "headRef" TEXT NOT NULL,
    "pullRequestNumber" INTEGER,
    "pullRequestUrl" TEXT,
    "lastOverview" TEXT,
    "viewState" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Review" ("baseRef", "createdAt", "headRef", "id", "kind", "lastOverview", "openedAt", "pullRequestNumber", "pullRequestUrl", "repositoryKey", "repositoryPath", "title", "viewState") SELECT "baseRef", "createdAt", "headRef", "id", "kind", "lastOverview", "openedAt", "pullRequestNumber", "pullRequestUrl", "repositoryKey", "repositoryPath", "title", "viewState" FROM "Review";
DROP TABLE "Review";
ALTER TABLE "new_Review" RENAME TO "Review";
CREATE UNIQUE INDEX "Review_repositoryKey_baseRef_headRef_key" ON "Review"("repositoryKey", "baseRef", "headRef");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
