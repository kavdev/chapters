-- The composer no longer offers history actions. One a note already carries becomes words at its head.
UPDATE "Note"
SET "body" = trim(
    CASE "action"
        WHEN 'reword' THEN 'Reword this commit. '
        WHEN 'split' THEN 'Split this commit. '
        WHEN 'fold' THEN 'Fold this into "' || coalesce("targetCommitSubject", 'another commit') || '". '
        ELSE ''
    END || "body"
)
WHERE "action" IS NOT NULL;

-- AlterTable
ALTER TABLE "Note" DROP COLUMN "action";
ALTER TABLE "Note" DROP COLUMN "targetChangeKey";
ALTER TABLE "Note" DROP COLUMN "targetCommitSubject";
ALTER TABLE "Note" ADD COLUMN "replies" TEXT NOT NULL DEFAULT '[]';
