-- CreateTable
CREATE TABLE "Review" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "repositoryKey" TEXT NOT NULL,
    "repositoryPath" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "baseRef" TEXT NOT NULL,
    "headRef" TEXT NOT NULL,
    "pullRequestNumber" INTEGER,
    "pullRequestUrl" TEXT,
    "viewState" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "FileMark" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "repositoryKey" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "diffKey" TEXT NOT NULL,
    "commitSubject" TEXT,
    "commitSha" TEXT,
    "markedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "Review_repositoryKey_baseRef_headRef_key" ON "Review"("repositoryKey", "baseRef", "headRef");

-- CreateIndex
CREATE INDEX "FileMark_repositoryKey_path_idx" ON "FileMark"("repositoryKey", "path");

-- CreateIndex
CREATE UNIQUE INDEX "FileMark_repositoryKey_path_diffKey_key" ON "FileMark"("repositoryKey", "path", "diffKey");
