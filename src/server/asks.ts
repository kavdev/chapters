import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { appendFile, chmod, mkdir, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises"
import { join } from "node:path"

import type { AskExchange, NoteDraft } from "../shared/note"
import type { PullRequestOverview } from "../shared/pullRequest"
import {
    GUIDE_EFFORTS,
    GUIDE_MODELS,
    type CommitSummary,
    type GuideEffort,
    type GuideModel,
    type ReadyReviewSnapshot,
} from "../shared/review"
import { linkedTicketIdentifiers } from "../shared/ticket"

import { stepsOf } from "./askActivity"
import { forgetRunsInGoneFolders, runClaude } from "./claude"
import type { Database } from "./database"
import type { EventBus } from "./events"
import type { Note as NoteRow } from "./generated/prisma/client"
import { exportRepository } from "./guides"
import type { LookupService } from "./lookups"
import { columnsOfDraft, newNoteId, parseExchanges } from "./notes"
import { dataDirectory, projectRoot } from "./paths"
import type { ReviewService } from "./reviews"
import { pagesIn } from "./webPages"
import { withShortParagraphs } from "./shortParagraphs"

/** How long Claude has for an answer, or for a reply under a note. */
export const ASK_TIMEOUT_MILLISECONDS = 8 * 60_000

/** How long the files of a commit are kept after the last question about it. */
const KEEP_CHECKOUT_MILLISECONDS = 24 * 60 * 60_000
const CLEANUP_EVERY_MILLISECONDS = 60 * 60_000

/** The folder inside a checkout that holds the review: the chapters, their diffs, the tickets, the lookups. */
const REVIEW_FOLDER = ".chapters"

/** A commit message rarely links more tickets than this. More are read on request, with a lookup. */
const MAX_TICKETS_WRITTEN = 8

/**
 * What Claude may use for an answer: the tools that read the files, which Claude Code's restricted mode keeps to
 * the checkout, web search, and the one command that looks things up for it. A tool that is not allowed is
 * refused without anyone being asked. WebFetch is not allowed by itself: a hook lets it open the pages on the
 * note's list (see `webPagesHook`).
 *
 * The lookup is allowed by its full path. With a relative one, Claude could change folder and run a
 * `.chapters/lookup` that the pull request ships.
 */
const TOOLS = "Read,Grep,Glob,Bash,WebSearch,WebFetch"

function allowedTools(lookup: string): string[] {
    return ["Read", "Grep", "Glob", "WebSearch", `Bash(${lookup} *)`]
}

/** The command that looks things up for the questions on a checkout. */
export function lookupOf(directory: string): string {
    return join(directory, REVIEW_FOLDER, "lookup")
}

/**
 * The arguments that a question and a reply under a note both run Claude Code with: the model, how hard it
 * thinks, and the tools it may use, which only read. It runs in `directory`, a commit's files, and may open the web
 * pages listed in `pageList`.
 */
export function readOnlyClaudeArgs(
    model: GuideModel,
    effort: GuideEffort,
    directory: string,
    pageList: string,
): string[] {
    return [
        "--model",
        GUIDE_MODELS[model].id,
        "--effort",
        effort,
        "--restricted",
        "--tools",
        TOOLS,
        "--allowedTools",
        ...allowedTools(lookupOf(directory)),
        "--permission-mode",
        "dontAsk",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--settings",
        pageHooks(pageList),
    ]
}

/** What Claude is told about the files it works in and what it can look up, for a question or a reply. */
export function surroundingsFor(lookup: string): string {
    return `The working directory is the repository as it is at the chapter they are reading. It has no git metadata. The folder \`${REVIEW_FOLDER}/\` holds what is known about the review:
- \`chapters.md\` lists every chapter in order, and \`chapter-NN.patch\` is that chapter's complete diff. Later chapters are not applied to the working directory, so read their patches to learn what they change.
- \`tickets/<ID>.md\` is a Linear ticket of this chapter in full: description, status, comments, and its project.
- \`pull-request.md\`, when the review is of a pull request, is its description and the conversation under it.

More can be looked up when the question needs it, with the command \`${lookup}\`. Run it by that full path, from any folder. Nothing below is required reading: use what helps you answer.
- \`${lookup} ticket <ID>\`: any other Linear ticket in full.
- \`${lookup} pr [number]\`: a pull request on GitHub with its checks, reviews and comments on lines. Without a number, the one under review.
- \`${lookup} issue <number>\`: an issue of the repository on GitHub.
- \`${lookup} git <command> ...\`: read-only git on the whole repository (log, show, blame, diff, grep and the like), for history beyond these chapters. For example \`${lookup} git log -5 '--format=%h %s' -- path/to/file\`.
- The web, for the documentation of a library or a standard or an answer on a forum: search it, then open the pages the search returned. Only a page a search returned, or one the reader names, can be opened.
Beyond plain reading, the lookup is the only command you can run. Put an argument that has a space in quotes: a backslash before a space gets the command refused. A command that is refused stays refused, so don't try it again in another shape.

The reader cannot see what you see. If what they ask about is changed, fixed, moved or removed in another chapter, say so and name that chapter by its short SHA in backticks, like \`a1b2c3d\`. Their page turns such a SHA into a link that opens the chapter. Check the later chapters before you call something a bug in this one.`
}

/** How an answer or a reply is written, for the narrow thread under the code where it is read. */
export const THREAD_STYLE = `- Write in Markdown and keep it short: it is read in a narrow thread under the code. Lead with the answer in a sentence or two. Most of the time the whole of it fits in about 100 words; go past that only when the reader needs the rest to decide.
- Whatever has more than one point (findings, reasons, steps, places in the code) goes in bullets: one point to a bullet, a sentence or two each.
- A paragraph has three sentences at most. Count them before you answer: a paragraph that needs a fourth becomes bullets, or loses a sentence.
- Code of more than a line goes in a fence that names its language, such as \`\`\`ts. The reader's page colors it by that name.
- No preamble, no restating of what was asked, and no summary at the end.`

/** What Claude is told first about every question. */
function instructionsFor(lookup: string): string {
    return `You are answering a question from a senior engineer who is reviewing a branch one commit at a time. They call the commits "chapters". They are reading one chapter's diff and are asking about a place in it. Answer the question they asked: lead with the answer, keep it short, and back it with what the code says.

${surroundingsFor(lookup)}

Rules:
- Read only. Change nothing.
${THREAD_STYLE}
- Point at code as \`path:line\`.
- Say what you checked when it matters. Say that you don't know rather than guess.`
}

/** A question as it stands while its answer is being written. */
function runningExchange(question: string, model: GuideModel, effort: GuideEffort): AskExchange {
    return {
        question: question.trim(),
        status: "running",
        answer: null,
        error: null,
        writtenBy: `${GUIDE_MODELS[model].label} · ${GUIDE_EFFORTS[effort]}`,
        durationMs: null,
        costUsd: null,
        activity: null,
        filesRead: 0,
        lookups: 0,
    }
}

export type AskService = ReturnType<typeof createAskService>

export type AskInput = {
    /** The note to ask a follow-up in, or null for a new question. */
    noteId: string | null
    /** Where a new question is asked. Not used for a follow-up. */
    draft: NoteDraft | null
    question: string
    model: GuideModel
    effort: GuideEffort
}

function asksDirectory(): string {
    return join(dataDirectory(), "asks")
}

/** The web pages Claude may open in a note's answers: those its searches returned, and those its questions name. */
function pageListOf(noteId: string): string {
    return join(asksDirectory(), `pages-${noteId}`)
}

/**
 * Adds the web pages that the reader's words name to those Claude may open under a note, and returns the file that
 * lists them, for `readOnlyClaudeArgs`.
 */
export async function allowPagesNamedIn(noteId: string, words: string): Promise<string> {
    const pageList = pageListOf(noteId)
    await mkdir(asksDirectory(), { recursive: true })
    await appendFile(
        pageList,
        pagesIn(words)
            .map((page) => `${page}\n`)
            .join(""),
    )

    return pageList
}

/**
 * Has Claude Code run the hook that keeps WebFetch to the pages on the list, after a search and before a fetch.
 * Claude Code passes over a hook that fails, and would let WebFetch open the documentation sites it trusts by
 * itself, so a failure exits with 2, which refuses the call.
 */
function pageHooks(listFile: string): string {
    const hookCommand = [process.execPath, join(projectRoot, "bin", "chapters.js"), "web-pages", listFile]
        .map(quoteForShell)
        .join(" ")
    const hook = { hooks: [{ type: "command", command: `${hookCommand} || exit 2` }] }

    return JSON.stringify({
        hooks: {
            PostToolUse: [{ matcher: "WebSearch", ...hook }],
            PreToolUse: [{ matcher: "WebFetch", ...hook }],
        },
    })
}

/** Where the files of one commit are kept for answering questions about it. Every question on it shares them. */
function checkoutOf(repositoryKey: string, sha: string): string {
    const repository = createHash("sha256").update(repositoryKey).digest("hex").slice(0, 8)

    return join(asksDirectory(), `${repository}-${sha.slice(0, 12)}`)
}

function describeChapter(commit: CommitSummary, number: number): string {
    return `${number}. \`${commit.sha.slice(0, 7)}\` ${commit.subject}`
}

/** A pull request's description and conversation as Markdown, from what GitHub said when it was last read. */
export function describeConversation(overview: PullRequestOverview): string {
    const state = overview.isDraft ? "draft" : overview.state
    const sections = [
        `# #${overview.number} ${overview.title}`,
        `State: ${state}\nAuthor: ${overview.author}\nBranches: ${overview.headBranch} into ${overview.baseBranch}\nLink: ${overview.url}`,
        `## Description\n\n${overview.body.trim() || "(none)"}`,
    ]
    const entries = overview.conversation
        .filter((entry) => entry.body.trim() !== "" || entry.verdict !== null)
        .map((entry) => {
            const verdict = entry.verdict && entry.verdict !== "commented" ? ` (${entry.verdict})` : ""

            return `### ${entry.author}${verdict}, ${entry.createdAt.slice(0, 10)}\n\n${entry.body.trim()}`
        })
    if (entries.length > 0) {
        sections.push(`## Conversation\n\n${entries.join("\n\n")}`)
    }

    return `${sections.join("\n\n")}\n`
}

/** The review, the chapter and the place in it that a question is asked at or a note is on. */
export type PlaceContext = {
    /** The command that looks things up, by its full path. */
    lookup: string
    reviewTitle: string
    commits: readonly CommitSummary[]
    commit: CommitSummary
    path: string | null
    lines: { side: string; start: number; end: number; text: string; isUnchanged?: boolean } | null
    /** The chapter's tickets, one line each: its id and its title. Each is a file in the review folder. */
    tickets: readonly string[]
}

/** The lines a stored note is on, as a prompt names them, or null for a note on a whole file or chapter. */
export function linesOf(row: NoteRow): PlaceContext["lines"] {
    if (row.side === null || row.startLine === null || row.endLine === null) {
        return null
    }

    return {
        side: row.side,
        start: row.startLine,
        end: row.endLine,
        text: row.lineText ?? "",
        isUnchanged: row.side === "deletions" && row.linesUnchanged,
    }
}

/**
 * What Claude is told about the review and the place in it: every chapter, the one the reader is on, its tickets,
 * and the file and lines. A question is "asked about" the place, and a note "is on" it.
 */
export function describePlace(context: PlaceContext, about: "question" | "note"): string {
    const { commit, lines } = context
    const number = context.commits.indexOf(commit) + 1
    const opening = about === "question" ? "They are asking about" : "Their note is on"
    const place =
        context.path === null
            ? `${opening} the chapter as a whole.`
            : lines === null
              ? `${opening} the file \`${context.path}\`.`
              : `${opening} ${lines.start === lines.end ? `line ${lines.start}` : `lines ${lines.start} to ${lines.end}`} of \`${context.path}\`, ${lines.side !== "deletions" ? "on the side of the diff the chapter adds" : lines.isUnchanged ? "which the chapter leaves as they are, numbered as they were before it" : "on the side of the diff the chapter removes"}:\n\n\`\`\`\n${lines.text}\n\`\`\``

    const sections = [
        `# The review\n\n${context.reviewTitle}\n\n${context.commits.map((each, position) => describeChapter(each, position + 1)).join("\n")}`,
        `# Where the reader is\n\nChapter ${describeChapter(commit, number)}\n\n${commit.body.trim()}`.trim(),
        ...(context.tickets.length > 0
            ? [
                  `# The chapter's tickets\n\n${context.tickets.map((ticket) => `- ${ticket}`).join("\n")}\n\nEach is in \`${REVIEW_FOLDER}/tickets/\` in full.`,
              ]
            : []),
        `# The place\n\n${place}`,
    ]

    return sections.join("\n\n")
}

/** What Claude is told about where the question is asked. A follow-up in a kept session needs none of it. */
export function buildAskPrompt(
    context: PlaceContext & {
        /** Questions already asked and answered in this note, when the session that held them is gone. */
        earlier: readonly AskExchange[]
        question: string
    },
): string {
    const sections = [
        instructionsFor(context.lookup),
        describePlace(context, "question"),
        ...(context.earlier.length > 0
            ? [
                  `# Asked before, here\n\n${context.earlier
                      .map((exchange) => `Question: ${exchange.question}\n\nAnswer: ${exchange.answer ?? "(none)"}`)
                      .join("\n\n")}`,
              ]
            : []),
        `# The question\n\n${context.question}`,
    ]

    return sections.join("\n\n")
}

function quoteForShell(text: string): string {
    return `'${text.replaceAll("'", `'\\''`)}'`
}

/**
 * Questions to Claude, asked at a place in a diff and answered there. Claude Code runs headless with the user's
 * own login, inside the repository's files as they are at the commit the question is on. Beside those files it
 * gets the whole review, chapter by chapter, so it can tell when another chapter already deals with what the
 * reader asks about, the chapter's tickets, and the pull request's conversation. It can look up more: any ticket,
 * a pull request, the repository's history, the web. It can change nothing.
 *
 * A note keeps its Claude Code session, and a follow-up question continues it.
 */
export function createAskService(
    database: Database,
    reviews: ReviewService,
    lookups: LookupService,
    events: EventBus,
) {
    /** Checkouts being written right now, so two questions on one commit don't both write it. */
    const pendingCheckouts = new Map<string, Promise<void>>()

    /** The commit's files and the review beside them, ready to be read. Says whether the files were kept. */
    async function prepareCheckout(
        reviewId: string,
        repositoryKey: string,
        snapshot: ReadyReviewSnapshot,
        commit: CommitSummary,
    ): Promise<{ directory: string; wasKept: boolean }> {
        const directory = checkoutOf(repositoryKey, commit.sha)
        const wasKept = existsSync(directory) && !pendingCheckouts.has(directory)

        if (wasKept) {
            const now = new Date()
            await utimes(directory, now, now).catch(() => undefined)
        } else {
            let pending = pendingCheckouts.get(directory)
            if (!pending) {
                pending = mkdir(directory, { recursive: true })
                    .then(() => exportRepository(repositoryKey, commit.sha, directory))
                    .finally(() => pendingCheckouts.delete(directory))
                pendingCheckouts.set(directory, pending)
            }
            await pending
        }

        // The review beside the files is written again whenever its commits have changed.
        const folder = join(directory, REVIEW_FOLDER)
        const stamp = join(folder, "fingerprint")
        const known = await readFile(stamp, "utf8").catch(() => "")
        if (known !== snapshot.fingerprint) {
            await rm(folder, { recursive: true, force: true })
            await mkdir(folder, { recursive: true })

            const index = snapshot.commits.map((each, position) => {
                const files = each.files.map((file) => `   - ${file.path}`).join("\n")
                const patchName = `chapter-${String(position + 1).padStart(2, "0")}.patch`

                return `${describeChapter(each, position + 1)} (${patchName})\n${files}`
            })
            await writeFile(join(folder, "chapters.md"), `# ${snapshot.review.title}\n\n${index.join("\n\n")}\n`)

            for (const [position, each] of snapshot.commits.entries()) {
                const patch = await reviews.patch(reviewId, { kind: "commit", sha: each.sha })
                await writeFile(join(folder, `chapter-${String(position + 1).padStart(2, "0")}.patch`), patch)
            }
            await writeFile(stamp, snapshot.fingerprint)
        }

        return { directory, wasKept }
    }

    /**
     * Writes what changes between questions into the review folder: the chapter's tickets and the pull request's
     * conversation as they are now, and the command that looks things up for this review. Returns the chapter's
     * tickets, one line each. A ticket or a conversation that can't be read is left out; the question is still
     * answered.
     */
    async function writeContext(directory: string, reviewId: string, commit: CommitSummary): Promise<string[]> {
        const folder = join(directory, REVIEW_FOLDER)

        const command = [process.execPath, join(projectRoot, "bin", "chapters.js")].map(quoteForShell).join(" ")
        const script = `#!/bin/sh\n# Looks something up for the question being answered: a Linear ticket, a pull request or an issue on\n# GitHub, or the repository's history. It only reads. Run it without arguments to see what it takes.\nexec ${command} lookup --review ${reviewId} "$@"\n`
        await writeFile(lookupOf(directory), script)
        await chmod(lookupOf(directory), 0o755)

        const overview = await reviews.lastPullRequest(reviewId).catch(() => null)
        if (overview) {
            await writeFile(join(folder, "pull-request.md"), describeConversation(overview))
        } else {
            await rm(join(folder, "pull-request.md"), { force: true })
        }

        await rm(join(folder, "tickets"), { recursive: true, force: true })
        await mkdir(join(folder, "tickets"), { recursive: true })
        const identifiers = linkedTicketIdentifiers(commit.subject, commit.body).slice(0, MAX_TICKETS_WRITTEN)
        const written = await Promise.all(
            identifiers.map(async (identifier) => {
                const ticket = await lookups.ticket(identifier).catch(() => null)
                if (ticket === null) {
                    return []
                }

                await writeFile(join(folder, "tickets", `${identifier}.md`), ticket)

                // The file opens with "# ENG-1: The title", which is the line the prompt lists it by.
                return [ticket.split("\n", 1)[0]?.replace(/^#\s*/, "") ?? identifier]
            }),
        )

        return written.flat()
    }

    /**
     * The commit a note is on, with its files and the review beside them, ready to be read. Says whether the files
     * were kept from an earlier question or reply, and lists the chapter's tickets.
     */
    async function prepare(reviewId: string, row: NoteRow) {
        const snapshot = await reviews.snapshot(reviewId)
        const commits = snapshot.status === "ready" ? snapshot.commits : []
        const commit =
            commits.find((each) => each.changeKey === row.changeKey) ??
            commits.find((each) => each.subject === row.commitSubject)
        if (snapshot.status !== "ready" || !commit) {
            throw new Error("The commit this note is on is no longer part of the review.")
        }

        const { directory, wasKept } = await prepareCheckout(reviewId, row.repositoryKey, snapshot, commit)
        const tickets = await writeContext(directory, reviewId, commit)

        return { directory, wasKept, tickets, snapshot, commits, commit }
    }

    /** Changes the question that is being answered: the last one of the note. */
    async function updateExchange(noteId: string, changes: Partial<AskExchange>, sessionId?: string | null) {
        const row = await database.note.findUnique({ where: { id: noteId } })
        if (!row) {
            // The note was deleted while its answer was being written.
            return
        }

        const exchanges = parseExchanges(row.exchanges)
        const last = exchanges.at(-1)
        if (last) {
            exchanges[exchanges.length - 1] = { ...last, ...changes }
        }
        await database.note.update({
            where: { id: noteId },
            data: { exchanges: JSON.stringify(exchanges), ...(sessionId ? { sessionId } : {}) },
        })
        events.publish({ type: "notesChanged" })
    }

    async function answer(reviewId: string, row: NoteRow, earlier: AskExchange[], input: AskInput): Promise<void> {
        // What Claude does is written to the question as it happens, and the answer after it. Each is written
        // only once the one before is, so a late step can't land on top of the answer.
        let written: Promise<void> = Promise.resolve()
        const write = (changes: Partial<AskExchange>, sessionId?: string | null): Promise<void> => {
            written = written.then(() => updateExchange(row.id, changes, sessionId)).catch(() => undefined)

            return written
        }

        try {
            void write({ activity: "Getting the code as it is at this chapter" })
            const { directory, wasKept, tickets, snapshot, commits, commit } = await prepare(reviewId, row)
            const fullPrompt = (): string =>
                buildAskPrompt({
                    lookup: lookupOf(directory),
                    reviewTitle: snapshot.review.title,
                    commits,
                    commit,
                    path: row.path,
                    lines: linesOf(row),
                    tickets,
                    earlier,
                    question: input.question,
                })

            const pageList = await allowPagesNamedIn(row.id, input.question)

            const filesRead = new Set<string>()
            let lookupCount = 0
            const args = readOnlyClaudeArgs(input.model, input.effort, directory, pageList)
            const ask = (prompt: string, extraArgs: readonly string[]) =>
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
                            void write({ activity: step.activity, filesRead: filesRead.size, lookups: lookupCount })
                        }
                    },
                })

            // A follow-up continues the note's session, which already holds everything said so far. A session
            // belongs to the directory it ran in, so it is gone when the files were written anew.
            const canContinue = wasKept && row.sessionId !== null && earlier.length > 0
            void write({ activity: null })
            const run = canContinue
                ? await ask(input.question, ["--resume", row.sessionId ?? ""]).catch(() => ask(fullPrompt(), []))
                : await ask(fullPrompt(), [])

            await write(
                {
                    status: "ready",
                    answer: withShortParagraphs(run.result),
                    durationMs: run.durationMilliseconds,
                    costUsd: run.costUsd,
                    activity: null,
                    filesRead: filesRead.size,
                    lookups: lookupCount,
                },
                run.sessionId,
            )
        } catch (error) {
            await write({
                status: "failed",
                error: error instanceof Error ? error.message : String(error),
                activity: null,
            })
        }
    }

    return {
        prepare,

        /**
         * Asks a question: a new one at a place in a commit, or a follow-up in a note that already has one. It
         * returns once the question is on record. The answer follows, and the pages are told when it is in.
         */
        async ask(reviewId: string, input: AskInput): Promise<void> {
            const exchange = runningExchange(input.question, input.model, input.effort)

            let row: NoteRow
            let earlier: AskExchange[] = []
            if (input.noteId) {
                const existing = await database.note.findUniqueOrThrow({ where: { id: input.noteId } })
                earlier = parseExchanges(existing.exchanges).filter((each) => each.status === "ready")
                row = await database.note.update({
                    where: { id: existing.id },
                    data: { exchanges: JSON.stringify([...parseExchanges(existing.exchanges), exchange]) },
                })
            } else {
                if (!input.draft) {
                    throw new Error("A new question needs a place to be asked.")
                }
                row = await database.note.create({
                    data: {
                        id: newNoteId(),
                        repositoryKey: await reviews.repositoryKey(reviewId),
                        kind: "ask",
                        ...columnsOfDraft({ ...input.draft, body: "" }),
                        exchanges: JSON.stringify([exchange]),
                    },
                })
            }
            events.publish({ type: "notesChanged" })

            void answer(reviewId, row, earlier, input)
        },

        /**
         * Asks the last question of a note again, when no answer came to it. The failed attempt is replaced, so
         * the note holds the question once.
         */
        async retry(
            reviewId: string,
            input: { noteId: string; model: GuideModel; effort: GuideEffort },
        ): Promise<void> {
            const existing = await database.note.findUniqueOrThrow({ where: { id: input.noteId } })
            const exchanges = parseExchanges(existing.exchanges)
            const failed = exchanges.at(-1)
            if (failed?.status !== "failed") {
                throw new Error("Only a question that got no answer can be asked again.")
            }

            const exchange = runningExchange(failed.question, input.model, input.effort)
            const row = await database.note.update({
                where: { id: existing.id },
                data: { exchanges: JSON.stringify([...exchanges.slice(0, -1), exchange]) },
            })
            events.publish({ type: "notesChanged" })

            const earlier = exchanges.filter((each) => each.status === "ready")
            void answer(reviewId, row, earlier, { ...input, draft: null, question: failed.question })
        },

        /** A question that was being answered when the server stopped will never be. It is marked as failed. */
        async recoverFromRestart(): Promise<void> {
            const rows = await database.note.findMany({ where: { kind: "ask", exchanges: { contains: '"running"' } } })
            for (const row of rows) {
                const exchanges = parseExchanges(row.exchanges).map((exchange): AskExchange =>
                    exchange.status === "running"
                        ? {
                              ...exchange,
                              status: "failed",
                              activity: null,
                              error: "The server restarted before the answer came.",
                          }
                        : exchange,
                )
                await database.note.update({ where: { id: row.id }, data: { exchanges: JSON.stringify(exchanges) } })
            }
        },

        /**
         * Removes the files of commits nobody asked about for a day, now and then every hour, with the sessions
         * Claude Code kept of the questions on them.
         */
        keepCheckoutsTidy(): void {
            const tidy = async (): Promise<void> => {
                const names = await readdir(asksDirectory()).catch(() => [])
                for (const name of names) {
                    const directory = join(asksDirectory(), name)
                    const lastUsed = await stat(directory).then(
                        (details) => details.mtimeMs,
                        () => Date.now(),
                    )
                    if (Date.now() - lastUsed > KEEP_CHECKOUT_MILLISECONDS && !pendingCheckouts.has(directory)) {
                        await rm(directory, { recursive: true, force: true })
                    }
                }
                await forgetRunsInGoneFolders(asksDirectory())
            }

            void tidy()
            setInterval(() => void tidy(), CLEANUP_EVERY_MILLISECONDS).unref()
        },
    }
}
