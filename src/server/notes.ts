import { randomBytes } from "node:crypto"

import type { AskExchange, Note, NoteDraft, NoteReply } from "../shared/note"
import { askExchangeSchema, noteReplySchema } from "../shared/note.schema"
import type { CommitSummary } from "../shared/review"

import { inBatches, MAX_LISTED_VALUES } from "./batches"
import type { Database } from "./database"
import type { EventBus } from "./events"
import type { Note as NoteRow } from "./generated/prisma/client"
import type { ReviewService } from "./reviews"

export type NoteService = ReturnType<typeof createNoteService>

export function parseExchanges(text: string): AskExchange[] {
    try {
        return askExchangeSchema.array().parse(JSON.parse(text))
    } catch {
        return []
    }
}

function parseReplies(text: string): NoteReply[] {
    try {
        return noteReplySchema.array().parse(JSON.parse(text))
    } catch {
        return []
    }
}

/** The commit of a review a stored note is on now: the one that still makes the same change, or has its subject. */
function commitOf(row: NoteRow, commits: readonly CommitSummary[]): CommitSummary | undefined {
    return (
        commits.find((candidate) => candidate.changeKey === row.changeKey) ??
        commits.find((candidate) => candidate.subject === row.commitSubject)
    )
}

/**
 * A stored note as the page gets it, placed on the commit of the review it belongs to now. That is the commit
 * that still makes the same change, or failing that the one with the same subject, which is the same commit
 * after an amend.
 */
function toNote(row: NoteRow, commits: readonly CommitSummary[]): Note | null {
    const commit = commitOf(row, commits)
    if (!commit) {
        return null
    }

    const hasLines = row.side !== null && row.startLine !== null && row.endLine !== null

    return {
        id: row.id,
        commit: { changeKey: commit.changeKey, subject: commit.subject, sha: commit.sha },
        path: row.path,
        lines: hasLines
            ? {
                  side: row.side === "deletions" ? "deletions" : "additions",
                  start: row.startLine ?? 1,
                  end: row.endLine ?? 1,
                  text: row.lineText ?? "",
                  ...(row.side === "deletions" && row.linesUnchanged ? { isUnchanged: true } : {}),
              }
            : null,
        kind: row.kind === "ask" ? "ask" : "note",
        body: row.body,
        exchanges: parseExchanges(row.exchanges),
        replies: parseReplies(row.replies),
        isCommitRewritten: commit.changeKey !== row.changeKey,
        sentAt: row.sentAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
    }
}

/** The columns a draft fills in, shared by a new note and a new question. */
export function columnsOfDraft(draft: NoteDraft) {
    return {
        changeKey: draft.commit.changeKey,
        commitSubject: draft.commit.subject,
        commitSha: draft.commit.sha,
        path: draft.path,
        side: draft.lines?.side ?? null,
        startLine: draft.lines?.start ?? null,
        endLine: draft.lines?.end ?? null,
        lineText: draft.lines?.text ?? null,
        linesUnchanged: draft.lines?.side === "deletions" && draft.lines.isUnchanged === true,
        body: draft.body,
    }
}

export function newNoteId(): string {
    return randomBytes(8).toString("hex")
}

/**
 * The reader's private notes. A note belongs to a repository and a commit, not to a review, so one written while
 * reading a local branch is there again in the pull request opened from it.
 */
export function createNoteService(database: Database, reviews: ReviewService, events: EventBus) {
    /**
     * A review that shows the note: the one opened last among the reviews of its repository that hold its commit.
     * Null when no review holds the commit any more.
     */
    async function reviewOf(row: NoteRow): Promise<string | null> {
        const candidates = await database.review.findMany({
            where: { repositoryKey: row.repositoryKey },
            orderBy: { openedAt: "desc" },
        })
        for (const candidate of candidates) {
            const snapshot = await reviews.snapshot(candidate.id).catch(() => null)
            if (snapshot?.status === "ready" && commitOf(row, snapshot.commits)) {
                return candidate.id
            }
        }

        return null
    }

    return {
        /** Every note on the commits of a review, oldest first. */
        async list(reviewId: string): Promise<Note[]> {
            const [repositoryKey, snapshot] = await Promise.all([
                reviews.repositoryKey(reviewId),
                reviews.snapshot(reviewId),
            ])
            const commits = snapshot.status === "ready" ? snapshot.commits : []

            const rows = await database.note.findMany({
                where: {
                    repositoryKey,
                    OR: [
                        { changeKey: { in: commits.map((commit) => commit.changeKey) } },
                        { commitSubject: { in: commits.map((commit) => commit.subject) } },
                    ],
                },
                orderBy: { createdAt: "asc" },
            })

            return rows.flatMap((row) => toNote(row, commits) ?? [])
        },

        async create(reviewId: string, draft: NoteDraft): Promise<void> {
            const repositoryKey = await reviews.repositoryKey(reviewId)
            await database.note.create({
                data: { id: newNoteId(), repositoryKey, kind: "note", ...columnsOfDraft(draft) },
            })
            events.publish({ type: "notesChanged" })
        },

        /** Changes what a note says. Where it is stays as it was. */
        async update(noteId: string, body: string): Promise<void> {
            await database.note.update({ where: { id: noteId }, data: { body } })
            events.publish({ type: "notesChanged" })
        },

        /**
         * Adds a reply under a note: an agent's answer to a note it was sent, or the reader's answer to that.
         * Returns the review to read it in, when one still holds the note's commit.
         */
        async reply(noteId: string, author: NoteReply["author"], body: string): Promise<{ reviewId: string | null }> {
            const row = await database.note.findUnique({ where: { id: noteId } })
            if (!row) {
                throw new Error(`There is no note ${noteId}. It may have been deleted.`)
            }
            if (row.kind !== "note") {
                throw new Error("That is a question to Claude. Only a note takes replies.")
            }

            const reply: NoteReply = { author, body: body.trim(), createdAt: new Date().toISOString() }
            await database.note.update({
                where: { id: noteId },
                data: { replies: JSON.stringify([...parseReplies(row.replies), reply]) },
            })
            events.publish({ type: "notesChanged" })

            return { reviewId: await reviewOf(row) }
        },

        async remove(noteIds: readonly string[]): Promise<void> {
            for (const batch of inBatches(noteIds, MAX_LISTED_VALUES)) {
                await database.note.deleteMany({ where: { id: { in: batch } } })
            }
            events.publish({ type: "notesChanged" })
        },

        /** Records that notes were copied for an agent. They stay where they are, folded away. */
        async markSent(noteIds: readonly string[]): Promise<void> {
            await database.note.updateMany({
                where: { id: { in: [...noteIds] } },
                data: { sentAt: new Date() },
            })
            events.publish({ type: "notesChanged" })
        },
    }
}
