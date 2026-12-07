/**
 * The schemas of the reader's notes, and the types inferred from them. The page takes the types from `./note` and
 * never imports this file, which keeps zod out of what it loads.
 */
import { z } from "zod"

/** The side of a diff a line is on: what the commit adds, or what it removes. */
export const lineSideSchema = z.enum(["additions", "deletions"])
export type LineSide = z.infer<typeof lineSideSchema>

/** The lines a note is on, with their text as it was when the note was written. */
const noteLinesSchema = z.object({
    side: lineSideSchema,
    start: z.number().int().positive(),
    end: z.number().int().positive(),
    text: z.string(),
    /**
     * True for lines of the old side that the commit leaves as they are. The same lines are on the new side
     * under other numbers; these are the numbers they had before the commit. Lines of the old side without it
     * are ones the commit removes.
     */
    isUnchanged: z.boolean().optional(),
})
export type NoteLines = z.infer<typeof noteLinesSchema>

/** One question to Claude and its answer. */
export const askExchangeSchema = z.object({
    question: z.string(),
    status: z.enum(["running", "ready", "failed"]),
    answer: z.string().nullable(),
    error: z.string().nullable(),
    /** Who answered, as shown to the reader: "Opus 5.5 · High". */
    writtenBy: z.string(),
    durationMs: z.number().nullable(),
    /** What the answer would have cost at API prices, as Claude Code reports it. */
    costUsd: z.number().nullable(),
    /** What Claude is doing right now, while the answer is being written: "Reading core/mixins.py". */
    activity: z.string().nullable().default(null),
    /** How many files Claude read for the answer, and how many things it looked up outside the code. */
    filesRead: z.number().default(0),
    lookups: z.number().default(0),
})
export type AskExchange = z.infer<typeof askExchangeSchema>

/** How the writing of one of Claude's replies under a note stands, and what it took. */
const replyRunSchema = z.object({
    status: z.enum(["running", "ready", "failed"]),
    error: z.string().nullable(),
    /** Who writes it, as shown to the reader: "Opus 5.5 · High". */
    writtenBy: z.string(),
    durationMs: z.number().nullable(),
    /** What the reply would have cost at API prices, as Claude Code reports it. */
    costUsd: z.number().nullable(),
    /** What Claude is doing right now, while the reply is being written: "Reading core/mixins.py". */
    activity: z.string().nullable(),
    /** How many files Claude read for the reply, and how many things it looked up outside the code. */
    filesRead: z.number(),
    lookups: z.number(),
})
export type ReplyRun = z.infer<typeof replyRunSchema>

/** One way forward that Claude offers the reader: a few words, and a sentence on what picking it means. */
const replyOptionSchema = z.object({ label: z.string(), detail: z.string() })
export type ReplyOption = z.infer<typeof replyOptionSchema>

/** A choice Claude puts to the reader: a question and the ways forward, the one it recommends first. */
const replyChoiceSchema = z.object({ question: z.string(), options: z.array(replyOptionSchema) })
export type ReplyChoice = z.infer<typeof replyChoiceSchema>

/**
 * A reply under a note.
 *
 * - Claude replies in the page as soon as a note is saved, and again when the reader answers in words. It only
 *   reads. Its reply carries how its writing stands (`run`) and, when there is more than one way forward, the
 *   choice it puts to the reader (`choice`).
 * - The reader answers in the page: in words, or by picking one of the options of the reply before (`picked`).
 *   Either waits to be sent like a note does.
 * - The reader also resolves the thread in the page (`resolved`), which settles it as it stands and says nothing
 *   new.
 * - An agent the note was sent to answers with `chapters note reply`.
 * - Claude also answers a note it was given to act on, with what it changed (`change`). See `./change.schema`.
 */
export const noteReplySchema = z.object({
    author: z.enum(["agent", "reader", "claude"]),
    body: z.string(),
    createdAt: z.string(),
    run: replyRunSchema.optional(),
    choice: replyChoiceSchema.optional(),
    /** The position of the option picked, among the options of the reply before this one. */
    picked: z.number().int().nonnegative().optional(),
    /**
     * Set on the reader's reply that resolves the thread: what was last said in it stands as decided. Its words
     * say so. Anything said after it opens the thread again.
     */
    resolved: z.boolean().optional(),
    /**
     * Set on a reply of Claude's that says what it changed for the note: the id of those changes. Discarding the
     * changes takes the reply away with them.
     */
    change: z.string().optional(),
})
export type NoteReply = z.infer<typeof noteReplySchema>

/** A commit a note points at, by what it changes and by its subject, so it is found again after a rewrite. */
const commitReferenceSchema = z.object({ changeKey: z.string(), subject: z.string() })
export type CommitReference = z.infer<typeof commitReferenceSchema>

/** What the reader decides about a note: where it is and what it says. */
export const noteDraftSchema = z.object({
    /** The commit the note is on. */
    commit: commitReferenceSchema.extend({ sha: z.string() }),
    /** The file the note is on, or null for a note on the commit itself. */
    path: z.string().nullable(),
    /** The lines it is on, or null for a note on a whole file or on the commit. */
    lines: noteLinesSchema.nullable(),
    body: z.string(),
})
export type NoteDraft = z.infer<typeof noteDraftSchema>

/**
 * A private note of the reader's. A plain note (`kind: "note"`) holds the reader's words in `body`. A question to
 * Claude (`kind: "ask"`) holds its questions and answers in `exchanges`, and its `body` is empty.
 */
const noteSchema = noteDraftSchema.extend({
    id: z.string(),
    kind: z.enum(["note", "ask"]),
    exchanges: z.array(askExchangeSchema),
    /** What was said under the note after it was written, oldest first. */
    replies: z.array(noteReplySchema),
    /**
     * True when the commit was rewritten after the note was written and is only recognized by its subject. The
     * note's lines may have moved or be gone.
     */
    isCommitRewritten: z.boolean(),
    /** When the note was last copied for an agent. Null for one that has not been. */
    sentAt: z.string().nullable(),
    createdAt: z.string(),
})
export type Note = z.infer<typeof noteSchema>
