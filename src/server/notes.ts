import { randomBytes } from "node:crypto"

import {
    RESOLVED_WORDS,
    whyNotResolvable,
    wordsOfOption,
    type AskExchange,
    type Note,
    type NoteDraft,
    type NoteReply,
} from "../shared/note"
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

export function parseReplies(text: string): NoteReply[] {
    try {
        return noteReplySchema.array().parse(JSON.parse(text))
    } catch {
        return []
    }
}

/**
 * The replies with the reader's pick of an option of Claude's last reply after them. The pick says the option's
 * own words, so it reads as an answer wherever replies are read. Throws when the last reply is not a choice of
 * Claude's that is written, or it has no option at that position.
 */
export function repliesWithPick(replies: readonly NoteReply[], option: number, createdAt: string): NoteReply[] {
    const last = replies.at(-1)
    const isReady = last?.run === undefined || last.run.status === "ready"
    if (last?.author !== "claude" || last.choice === undefined || !isReady) {
        throw new Error("There is no choice of Claude's to make under this note.")
    }

    const picked = last.choice.options[option]
    if (!Number.isInteger(option) || picked === undefined) {
        throw new Error("Claude's reply has no such option.")
    }

    return [...replies, { author: "reader", body: wordsOfOption(picked), createdAt, picked: option }]
}

/**
 * The replies without the reader's last pick, so the choice is open again. Throws when the last reply is not a
 * pick, or it went to an agent already: what an agent was sent stays as it was sent.
 *
 * `sentAt` is when the note was last sent, as an ISO date, or null when it never was.
 */
export function repliesWithoutPick(replies: readonly NoteReply[], sentAt: string | null): NoteReply[] {
    const last = replies.at(-1)
    if (last?.author !== "reader" || last.picked === undefined) {
        throw new Error("There is no pick to take back under this note.")
    }
    if (sentAt !== null && last.createdAt <= sentAt) {
        throw new Error("That pick has gone to an agent already, so it stays.")
    }

    return replies.slice(0, -1)
}

/**
 * The replies with the reader's resolution after them, which settles the thread as it stands. The resolution says
 * so in words, so it reads as an answer wherever replies are read. Throws when the thread cannot be resolved; see
 * `whyNotResolvable`.
 */
export function repliesWithResolution(replies: readonly NoteReply[], createdAt: string): NoteReply[] {
    const reason = whyNotResolvable(replies)
    if (reason !== null) {
        throw new Error(reason)
    }

    return [...replies, { author: "reader", body: RESOLVED_WORDS, createdAt, resolved: true }]
}

/**
 * The replies without the reader's resolution, so the thread is open again. Throws when the last reply is not a
 * resolution, or it went to an agent already: what an agent was sent stays as it was sent.
 *
 * `sentAt` is when the note was last sent, as an ISO date, or null when it never was.
 */
export function repliesWithoutResolution(replies: readonly NoteReply[], sentAt: string | null): NoteReply[] {
    const last = replies.at(-1)
    if (last?.resolved !== true) {
        throw new Error("The thread under this note is not resolved.")
    }
    if (sentAt !== null && last.createdAt <= sentAt) {
        throw new Error("The thread went to an agent as resolved, so that stays. A reply under it opens it again.")
    }

    return replies.slice(0, -1)
}

function noSuchNote(noteId: string): Error {
    return new Error(`There is no note ${noteId}. It may have been deleted.`)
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
    /** The last change to each note's replies that is under way, so the next one starts after it. */
    const replyChanges = new Map<string, Promise<NoteRow | null>>()

    /**
     * Changes what was said under a note. Every change goes through here, one note at a time, so that two changes
     * that land together both count: each reads the replies as the one before left them.
     *
     * `change` gets the replies and the row, and returns the replies to keep. When it returns the very list it
     * was given, the note is left as it is. When it throws, nothing is written and the call fails with its
     * error. `columns` are written along with the replies. Resolves to the note as it is after the change, or
     * to null when there is no such note.
     */
    function changeReplies(
        noteId: string,
        change: (replies: NoteReply[], row: NoteRow) => NoteReply[],
        columns: Partial<Pick<NoteRow, "sessionId" | "sentAt">> = {},
    ): Promise<NoteRow | null> {
        const previous = replyChanges.get(noteId) ?? Promise.resolve(null)
        const changed = previous
            .catch(() => null)
            .then(async () => {
                const row = await database.note.findUnique({ where: { id: noteId } })
                if (!row) {
                    return null
                }

                const replies = parseReplies(row.replies)
                const kept = change(replies, row)
                if (kept === replies) {
                    return row
                }

                const updated = await database.note.update({
                    where: { id: noteId },
                    data: { replies: JSON.stringify(kept), ...columns },
                })
                events.publish({ type: "notesChanged" })

                return updated
            })

        replyChanges.set(noteId, changed)
        void changed
            .catch(() => null)
            .then(() => {
                if (replyChanges.get(noteId) === changed) {
                    replyChanges.delete(noteId)
                }
            })

        return changed
    }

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

        async create(reviewId: string, draft: NoteDraft): Promise<{ id: string }> {
            const repositoryKey = await reviews.repositoryKey(reviewId)
            const row = await database.note.create({
                data: { id: newNoteId(), repositoryKey, kind: "note", ...columnsOfDraft(draft) },
            })
            events.publish({ type: "notesChanged" })

            return { id: row.id }
        },

        /** Changes what a note says. Where it is stays as it was. */
        async update(noteId: string, body: string): Promise<void> {
            await database.note.update({ where: { id: noteId }, data: { body } })
            events.publish({ type: "notesChanged" })
        },

        changeReplies,

        /**
         * Adds a reply under a note: an agent's answer to a note it was sent, or the reader's answer in words.
         * Only the server writes Claude's replies. Returns the review to read it in, when one still holds the
         * note's commit.
         */
        async reply(noteId: string, author: "agent" | "reader", body: string): Promise<{ reviewId: string | null }> {
            const row = await changeReplies(noteId, (replies, current) => {
                if (current.kind !== "note") {
                    throw new Error("That is a question to Claude. Only a note takes replies.")
                }

                return [...replies, { author, body: body.trim(), createdAt: new Date().toISOString() }]
            })
            if (!row) {
                throw noSuchNote(noteId)
            }

            return { reviewId: await reviewOf(row) }
        },

        /** Answers the choice Claude put under a note with one of its options, by its position among them. */
        async pick(noteId: string, option: number): Promise<void> {
            const row = await changeReplies(noteId, (replies) =>
                repliesWithPick(replies, option, new Date().toISOString()),
            )
            if (!row) {
                throw noSuchNote(noteId)
            }
        },

        /** Takes back the reader's last pick, while it has not gone to an agent, so the choice is open again. */
        async unpick(noteId: string): Promise<void> {
            const row = await changeReplies(noteId, (replies, current) =>
                repliesWithoutPick(replies, current.sentAt?.toISOString() ?? null),
            )
            if (!row) {
                throw noSuchNote(noteId)
            }
        },

        /** Resolves the thread under a note: it is settled as it stands, and Claude is not asked to reply. */
        async resolve(noteId: string): Promise<void> {
            const row = await changeReplies(noteId, (replies) =>
                repliesWithResolution(replies, new Date().toISOString()),
            )
            if (!row) {
                throw noSuchNote(noteId)
            }
        },

        /** Takes back the reader's resolution, while it has not gone to an agent, so the thread is open again. */
        async reopen(noteId: string): Promise<void> {
            const row = await changeReplies(noteId, (replies, current) =>
                repliesWithoutResolution(replies, current.sentAt?.toISOString() ?? null),
            )
            if (!row) {
                throw noSuchNote(noteId)
            }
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
