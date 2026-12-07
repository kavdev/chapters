import { z } from "zod"

import type { NoteReply, ReplyChoice, ReplyRun } from "../shared/note"
import { GUIDE_EFFORTS, GUIDE_MODELS, type GuideEffort, type GuideModel } from "../shared/review"

import { stepsOf } from "./askActivity"
import {
    allowPagesNamedIn,
    ASK_TIMEOUT_MILLISECONDS,
    describePlace,
    linesOf,
    lookupOf,
    readOnlyClaudeArgs,
    surroundingsFor,
    THREAD_STYLE,
    type AskService,
    type PlaceContext,
} from "./asks"
import { runClaude } from "./claude"
import type { Database } from "./database"
import type { Note as NoteRow } from "./generated/prisma/client"
import { parseReplies, type NoteService } from "./notes"
import { withShortParagraphs } from "./shortParagraphs"

/** What Claude is told first about every note it replies to. */
function instructionsFor(lookup: string): string {
    return `You are replying to a note from a senior engineer who is reviewing a branch one commit at a time. They call the commits "chapters". They are reading one chapter's diff and left a note at a place in it: a change they want, an objection, or a doubt. Once they have decided on every note of the review, the notes go together to an agent that makes the changes. You change nothing now. Your reply is read right under the note, and it should leave the reader knowing what will be done, or what they have to choose.

${surroundingsFor(lookup)}

How to reply:
- Check before you agree or disagree: read the place, what it calls, what calls it, and the later chapters.
- When the note is clear and there is one sensible way to do it, confirm it in a line or two: what would change, and where. Put no choice.
- When there is more than one sensible way forward, or the note rests on something that is not so, say what you found and put the choice to the reader: one question, and two to four options. Put the option you recommend first; the page marks it as recommended. Each option must be doable as it stands, because the reader's pick is the instruction the agent gets.
- When the note asks a question, answer it. Put a choice only if the answer leaves one to make.
- If you think the note is wrong, say so plainly and why. Then put the choice, with leaving the code as it is among the options.
- When the reader answers in words instead of picking, reply to that in the same way.

The shape of your answer:
- reply: what you have to say, in Markdown. Leave the question and the options out of it.
- question: the choice as one short question, or null when there is none to make.
- options: the ways forward when there is a question, and an empty list otherwise. For each, label is two to six words that name it, and detail is one sentence on what it means for the code.

Rules:
- Read only. Change nothing.
${THREAD_STYLE}
- Point at code as \`path:line\`.
- Say what you checked when it matters. Say that you don't know rather than guess.`
}

/** The most options a choice keeps, whatever Claude offers. */
const MAX_OPTIONS = 4

/** The question a choice is put with when Claude offered options and no question. */
const DEFAULT_QUESTION = "Which way forward?"

/**
 * Claude's reply in the shape `--json-schema` asks for. It is kept loose, so that a reply a little off the rules
 * is still read and set right by `readShapedReply`, not thrown away.
 */
const shapedReplySchema = z.object({
    reply: z
        .string()
        .describe(
            "What you have to say, in Markdown, without the question and the options. Short: bullets for more than one point, and no paragraph of more than three sentences.",
        ),
    question: z.string().nullable().describe("The choice as one short question, or null when there is none to make."),
    options: z
        .array(
            z.object({
                label: z.string().describe("Two to six words that name this way forward."),
                detail: z.string().describe("One sentence on what it means for the code."),
            }),
        )
        .describe("Two to four ways forward, the recommended one first, or an empty list when there is no question."),
})

/** The same shape as JSON Schema, which `--json-schema` takes. */
const SHAPED_REPLY_JSON_SCHEMA = z.toJSONSchema(shapedReplySchema, { target: "draft-7" })

export type ReplyOptions = { model: GuideModel; effort: GuideEffort }

/** Whether a reply is one of Claude's that was written, which is the only kind of Claude's that says anything. */
function isWrittenByClaude(reply: NoteReply): boolean {
    return reply.author === "claude" && (reply.run === undefined || reply.run.status === "ready")
}

/** Whether a reply is one of Claude's that is being written right now. */
function isBeingWritten(reply: NoteReply): boolean {
    return reply.author === "claude" && reply.run?.status === "running"
}

/**
 * A reply as Claude is told it, with whose words it is. A reply of Claude's that is still being written, or that
 * never came, says nothing and is left out.
 */
function wordsOfReply(reply: NoteReply): string | null {
    if (reply.author === "agent") {
        return `An agent that works on the branch:\n${reply.body.trim()}`
    }
    if (reply.author === "reader") {
        return reply.picked === undefined
            ? `The reader:\n${reply.body.trim()}`
            : `The reader picked option ${reply.picked + 1}:\n${reply.body.trim()}`
    }
    if (!isWrittenByClaude(reply)) {
        return null
    }

    const choice = reply.choice
        ? [
              reply.choice.question,
              ...reply.choice.options.map((option, position) => `${position + 1}. ${option.label}: ${option.detail}`),
          ].join("\n")
        : ""

    return `Claude:\n${[reply.body.trim(), choice].filter((part) => part !== "").join("\n\n")}`
}

/**
 * What Claude is told to reply to a note: the review and the place the note is on, the note's own words, and
 * everything said under it so far. A reply in a resumed session needs none of it; see `newWordsSince`.
 */
export function buildReplyPrompt(context: PlaceContext & { note: string; replies: readonly NoteReply[] }): string {
    const said = context.replies.flatMap((reply) => wordsOfReply(reply) ?? [])
    const sections = [
        instructionsFor(context.lookup),
        describePlace(context, "note"),
        `# The note\n\n${context.note.trim()}`,
        ...(said.length > 0 ? [`# Said under it so far\n\n${said.join("\n\n")}`] : []),
    ]

    return sections.join("\n\n")
}

/**
 * What was said under a note since Claude last replied, for the session that wrote that reply. It has heard
 * everything before, so this is all it is told.
 */
export function newWordsSince(replies: readonly NoteReply[]): string {
    const lastWritten = replies.findLastIndex(isWrittenByClaude)
    const said = replies.slice(lastWritten + 1).flatMap((reply) => wordsOfReply(reply) ?? [])

    return said.length > 0 ? said.join("\n\n") : "Reply to the note as it stands now."
}

/**
 * Claude's reply as it is kept: its words, and the choice it puts to the reader, or null when there is none to
 * make. A choice needs two options at least, and keeps four at most. A question without one is said in the
 * words, as their last paragraph. When Claude Code returned no reply in the shape, its text is the reply. Either
 * way no paragraph of the words is longer than three sentences; see `withShortParagraphs`.
 */
export function readShapedReply(
    structuredOutput: unknown,
    text: string,
): { body: string; choice: ReplyChoice | null } {
    const parsed = shapedReplySchema.safeParse(structuredOutput)
    if (!parsed.success) {
        const body = text.trim()
        if (body === "") {
            throw new Error("Claude Code returned an empty reply.")
        }

        return { body: withShortParagraphs(body), choice: null }
    }

    const reply = parsed.data.reply.trim()
    const question = parsed.data.question?.trim() ?? ""
    const options = parsed.data.options
        .map((option) => ({ label: option.label.trim(), detail: option.detail.trim() }))
        .filter((option) => option.label !== "")
        .slice(0, MAX_OPTIONS)
    const choice = options.length >= 2 ? { question: question || DEFAULT_QUESTION, options } : null
    const body = choice === null ? [reply, question].filter((part) => part !== "").join("\n\n") : reply
    if (body === "" && choice === null) {
        throw new Error("Claude Code returned an empty reply.")
    }

    return { body: withShortParagraphs(body), choice }
}

/**
 * The replies with one of Claude's that has started after them. A reply of Claude's that failed last is dropped,
 * so asking again replaces it. Throws while Claude is writing a reply under the note already.
 */
export function repliesWithReplyStarted(replies: readonly NoteReply[], started: NoteReply): NoteReply[] {
    if (replies.some(isBeingWritten)) {
        throw new Error("Claude is already replying under this note.")
    }

    const last = replies.at(-1)
    const kept = last?.author === "claude" && last.run?.status === "failed" ? replies.slice(0, -1) : replies

    return [...kept, started]
}

export type NoteReplyService = ReturnType<typeof createNoteReplyService>

/**
 * Claude's replies under the reader's notes. A reply is written by Claude Code run headless and read-only, in the
 * same files and with the same review beside them as a question to Claude. When there is more than one way
 * forward, the reply puts a choice to the reader, whose pick is what the agent that makes the changes is told.
 *
 * A note keeps its Claude Code session, and a reply to what was said since continues it.
 */
export function createNoteReplyService(database: Database, asks: AskService, notes: NoteService) {
    /**
     * Changes the reply of Claude's that is being written: the last of Claude's still running, wherever it is
     * in the list, since an agent may have replied after it. Does nothing when there is none, or no note. A
     * failure to write is let go: the reply is the poorer for it, and nothing waits on it.
     */
    function changeReplyBeingWritten(
        noteId: string,
        change: (reply: NoteReply, run: ReplyRun) => NoteReply,
        sessionId: string | null = null,
    ): Promise<unknown> {
        return notes
            .changeReplies(
                noteId,
                (replies) => {
                    const position = replies.findLastIndex(isBeingWritten)
                    const reply = replies[position]
                    if (reply?.run === undefined) {
                        return replies
                    }

                    return replies.with(position, change(reply, reply.run))
                },
                sessionId ? { sessionId } : {},
            )
            .catch(() => null)
    }

    async function writeReply(reviewId: string, row: NoteRow, options: ReplyOptions): Promise<void> {
        // Every change goes through the note's queue in the order it is made, so a late step can't land on top of
        // the reply.
        const update = (changes: Partial<ReplyRun>): Promise<unknown> =>
            changeReplyBeingWritten(row.id, (reply, run) => ({ ...reply, run: { ...run, ...changes } }))

        try {
            void update({ activity: "Getting the code as it is at this chapter" })
            const { directory, wasKept, tickets, snapshot, commits, commit } = await asks.prepare(reviewId, row)
            const replies = parseReplies(row.replies)
            const fullPrompt = (): string =>
                buildReplyPrompt({
                    lookup: lookupOf(directory),
                    reviewTitle: snapshot.review.title,
                    commits,
                    commit,
                    path: row.path,
                    lines: linesOf(row),
                    tickets,
                    note: row.body,
                    replies,
                })

            const filesRead = new Set<string>()
            let lookupCount = 0
            // The pages the note and the replies under it name, which Claude may open beside those its searches find.
            const pageList = await allowPagesNamedIn(
                row.id,
                [row.body, ...replies.map((each) => each.body)].join("\n"),
            )
            const args = [
                ...readOnlyClaudeArgs(options.model, options.effort, directory, pageList),
                "--json-schema",
                JSON.stringify(SHAPED_REPLY_JSON_SCHEMA),
            ]
            const reply = (prompt: string, extraArgs: readonly string[]) =>
                runClaude({
                    args: [...args, ...extraArgs],
                    workingDirectory: directory,
                    prompt,
                    timeoutMilliseconds: ASK_TIMEOUT_MILLISECONDS,
                    onEvent: (event) => {
                        for (const step of stepsOf(event, directory)) {
                            if (step.file) {
                                filesRead.add(step.file)
                            }
                            lookupCount += step.isLookup ? 1 : 0
                            void update({ activity: step.activity, filesRead: filesRead.size, lookups: lookupCount })
                        }
                    },
                })

            // A reply to what was said since continues the note's session, which already holds everything before.
            // A session belongs to the directory it ran in, so it is gone when the files were written anew.
            const canContinue = wasKept && row.sessionId !== null && replies.some(isWrittenByClaude)
            void update({ activity: null })
            const run = canContinue
                ? await reply(newWordsSince(replies), ["--resume", row.sessionId ?? ""]).catch(() =>
                      reply(fullPrompt(), []),
                  )
                : await reply(fullPrompt(), [])
            const { body, choice } = readShapedReply(run.structuredOutput, run.result)

            await changeReplyBeingWritten(
                row.id,
                (written, current) => ({
                    ...written,
                    body,
                    ...(choice ? { choice } : {}),
                    run: {
                        ...current,
                        status: "ready",
                        durationMs: run.durationMilliseconds,
                        costUsd: run.costUsd,
                        activity: null,
                        filesRead: filesRead.size,
                        lookups: lookupCount,
                    },
                }),
                run.sessionId,
            )
        } catch (error) {
            await update({
                status: "failed",
                error: error instanceof Error ? error.message : String(error),
                activity: null,
            })
        }
    }

    return {
        /**
         * Starts Claude's reply under a note. It returns once the reply is on record as being written. The reply
         * follows, and the pages are told when it is in.
         *
         * With `readerWords`, the reader's answer goes under the note first, in the same step: while Claude is
         * replying already, neither is saved.
         */
        async start(
            reviewId: string,
            noteId: string,
            options: ReplyOptions,
            readerWords: string | null = null,
        ): Promise<void> {
            const createdAt = new Date().toISOString()
            const said: NoteReply[] =
                readerWords === null ? [] : [{ author: "reader", body: readerWords.trim(), createdAt }]
            const started: NoteReply = {
                author: "claude",
                body: "",
                createdAt,
                run: {
                    status: "running",
                    error: null,
                    writtenBy: `${GUIDE_MODELS[options.model].label} · ${GUIDE_EFFORTS[options.effort]}`,
                    durationMs: null,
                    costUsd: null,
                    activity: null,
                    filesRead: 0,
                    lookups: 0,
                },
            }
            const row = await notes.changeReplies(noteId, (replies, current) => {
                if (current.kind !== "note") {
                    throw new Error("That is a question to Claude. Only a note takes replies.")
                }

                return repliesWithReplyStarted([...replies, ...said], started)
            })
            if (!row) {
                throw new Error(`There is no note ${noteId}. It may have been deleted.`)
            }

            void writeReply(reviewId, row, options)
        },

        /** A reply that was being written when the server stopped will never be. It is marked as failed. */
        async recoverFromRestart(): Promise<void> {
            const rows = await database.note.findMany({ where: { kind: "note", replies: { contains: '"running"' } } })
            for (const row of rows) {
                await notes.changeReplies(row.id, (replies) =>
                    replies.map((reply): NoteReply =>
                        reply.author === "claude" && reply.run?.status === "running"
                            ? {
                                  ...reply,
                                  run: {
                                      ...reply.run,
                                      status: "failed",
                                      activity: null,
                                      error: "The server restarted before the reply came.",
                                  },
                              }
                            : reply,
                    ),
                )
            }
        },
    }
}
