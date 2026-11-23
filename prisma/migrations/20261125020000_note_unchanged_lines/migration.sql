-- A note can be on an unchanged line of the old side of a diff, which is not a line the commit removes.
ALTER TABLE "Note" ADD COLUMN "linesUnchanged" BOOLEAN NOT NULL DEFAULT false;
