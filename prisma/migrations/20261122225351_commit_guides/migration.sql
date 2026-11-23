-- CreateTable
CREATE TABLE "CommitGuide" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "repositoryKey" TEXT NOT NULL,
    "changeKey" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "guide" TEXT,
    "model" TEXT NOT NULL,
    "error" TEXT,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "CommitGuide_repositoryKey_changeKey_key" ON "CommitGuide"("repositoryKey", "changeKey");
