import type { Note, NoteReply, ReplyOption } from "./note.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type {
    AskExchange,
    CommitReference,
    LineSide,
    Note,
    NoteDraft,
    NoteLines,
    NoteReply,
    ReplyChoice,
    ReplyOption,
    ReplyRun,
} from "./note.schema"

/**
 * Whether a note is waiting to be sent: one of the reader's own that has not gone anywhere yet, or one the
 * reader has replied under since it went. A question to Claude is not waiting, since it is answered where it
 * stands, though it can be sent along. Resolving a thread says nothing new, so it does not make a sent note
 * wait again.
 */
export function isWaitingToBeSent(note: Note): boolean {
    if (note.kind !== "note") {
        return false
    }

    const sentAt = note.sentAt
    if (sentAt === null) {
        return true
    }

    return note.replies.some((reply) => reply.author === "reader" && !reply.resolved && reply.createdAt > sentAt)
}

/**
 * Where the conversation under a note stands.
 *
 * - `replying`: Claude is writing a reply.
 * - `failed`: Claude's reply did not come. Nothing is asked of the reader, who can ask for it again.
 * - `waiting`: it waits on the reader. Claude put a choice that has not been made, or an agent has the last word.
 * - `decided`: nothing is asked of the reader, and the note has yet to be sent.
 * - `sent`: it went to an agent, and nothing was said since that waits on anyone.
 */
export type ThreadState = "replying" | "failed" | "waiting" | "decided" | "sent"

/** Where the conversation under a note stands, or null for a question to Claude, which is answered in place. */
export function threadState(note: Note): ThreadState | null {
    if (note.kind !== "note") {
        return null
    }

    // Claude's reply keeps the place it was started at, so what an agent says meanwhile comes after it.
    if (note.replies.some((reply) => reply.author === "claude" && reply.run?.status === "running")) {
        return "replying"
    }

    const last = note.replies.at(-1)
    if (last?.author === "claude" && last.run?.status === "failed") {
        return "failed"
    }
    if (last?.author === "agent" || (last?.author === "claude" && last.choice !== undefined)) {
        return "waiting"
    }

    return isWaitingToBeSent(note) ? "decided" : "sent"
}

/**
 * Whether Claude made the note's change itself: the last word under the note is Claude's account of what it
 * changed, and the note has counted as sent since. Such a note was acted on, and never copied for an agent. A
 * note Claude left undone has the same last word, and was not sent with it.
 */
export function wasDoneByClaude(note: Note): boolean {
    const last = note.replies.at(-1)

    return last?.change !== undefined && note.sentAt !== null && note.sentAt >= last.createdAt
}

/**
 * Whether a note waits on the reader: the last word under it is an agent's, or a choice of Claude's that the
 * reader has yet to make.
 */
export function hasUnansweredReply(note: Note): boolean {
    return threadState(note) === "waiting"
}

/** What a resolution says, so that it reads as the reader's answer wherever replies are read. */
export const RESOLVED_WORDS = "Resolved. What was last said in this thread stands as decided."

/** Whether the reader resolved the thread under a note, and nothing was said in it since. */
export function isResolved(note: Note): boolean {
    return note.replies.at(-1)?.resolved === true
}

/**
 * Why the thread these replies make cannot be resolved, or null when it can. Resolving settles a thread as it
 * stands, so it takes something said to settle, and nothing in it that is still open: a reply Claude is writing,
 * or a choice of Claude's the reader has yet to make. That choice is made by picking an option or answering it
 * in words, never by resolving.
 */
export function whyNotResolvable(replies: readonly NoteReply[]): string | null {
    if (replies.some((reply) => reply.author === "claude" && reply.run?.status === "running")) {
        return "Claude is still replying under this note."
    }

    const last = replies.at(-1)
    if (last?.resolved === true) {
        return "The thread under this note is resolved already."
    }
    if (last?.author === "claude" && last.choice !== undefined) {
        return "Claude put a choice under this note that is not made. Pick an option, or answer in your own words."
    }
    // A reply of Claude's that never came says nothing.
    if (replies.every((reply) => reply.author === "claude" && reply.run?.status === "failed")) {
        return "Nothing was said under this note yet."
    }

    return null
}

/**
 * Whether the reader can resolve the thread under a note now. A note that went to an agent, with nothing said
 * under it since, is settled already.
 */
export function canResolve(note: Note): boolean {
    const state = threadState(note)

    return state !== null && state !== "sent" && whyNotResolvable(note.replies) === null
}

/**
 * Whether the reader can open a resolved thread again by taking the resolution back: it is the last word under
 * the note, and has not gone to an agent. A reply under the note opens it again either way.
 */
export function canReopen(note: Note): boolean {
    const last = note.replies.at(-1)

    return last?.resolved === true && (note.sentAt === null || last.createdAt > note.sentAt)
}

/**
 * The option the reader picked among those of the reply at `position`, by its place among them. Null when that
 * reply put no choice, or the reader answered it in words or not at all.
 */
export function pickedOption(replies: readonly NoteReply[], position: number): number | null {
    const next = replies[position + 1]
    const options = replies[position]?.choice?.options ?? []

    return next?.author === "reader" && next.picked !== undefined && next.picked < options.length ? next.picked : null
}

/** What a reply that picks an option says: the option's own words, as if the reader had typed them. */
export function wordsOfOption(option: ReplyOption): string {
    return [option.label.trim(), option.detail.trim()].filter((part) => part !== "").join("\n")
}

/** The words of a note in one line, for a list: its own text, or the first question of an ask. */
export function noteSummary(note: Note): string {
    const text = note.kind === "ask" ? (note.exchanges[0]?.question ?? "") : note.body

    return text.replace(/\s+/g, " ").trim()
}

/** `serializers.py:213` or `serializers.py:220-224`, or the bare path for a note on a whole file. */
export function noteLocation(note: Pick<Note, "path" | "lines">): string | null {
    if (note.path === null) {
        return null
    }
    if (note.lines === null) {
        return note.path
    }

    const { start, end } = note.lines

    return start === end ? `${note.path}:${start}` : `${note.path}:${start}-${end}`
}

/** A chapter as a message names it. */
export type MessageChapter = { number: number; sha: string; subject: string; changeKey: string }

function describeChapter(chapter: MessageChapter): string {
    return `chapter ${chapter.number} (\`${chapter.sha.slice(0, 7)}\` ${chapter.subject})`
}

function indent(text: string): string {
    return text
        .split("\n")
        .map((line) => (line === "" ? "" : `  ${line}`))
        .join("\n")
}

function quote(text: string): string {
    return text
        .trim()
        .split("\n")
        .map((line) => (line === "" ? ">" : `> ${line}`))
        .join("\n")
}

/** Everything the reader wrote in a note: its own words and the reader's replies under it. */
function readerWords(note: Note): string {
    return [note.body, ...note.replies.filter((reply) => reply.author === "reader").map((reply) => reply.body)].join(
        "\n",
    )
}

/**
 * The chapters the notes name in the reader's own words ("fold this into chapter 2") that have no heading of
 * their own in the message, so the agent can tell which commit is meant.
 */
export function chaptersNamedIn(notes: readonly Note[], chapters: readonly MessageChapter[]): MessageChapter[] {
    const withHeading = new Set(notes.map((note) => note.commit.changeKey))
    const named = new Set<number>()
    for (const note of notes) {
        for (const match of readerWords(note).matchAll(/\bchapters?\s+#?\d+(?:\s*(?:,|and|&)\s*#?\d+)*/gi)) {
            for (const number of match[0].matchAll(/\d+/g)) {
                named.add(Number(number[0]))
            }
        }
    }

    return chapters.filter((chapter) => named.has(chapter.number) && !withHeading.has(chapter.changeKey))
}

function entryOf(note: Note): string {
    const location = noteLocation(note)
    const side =
        note.lines?.side !== "deletions"
            ? ""
            : note.lines.isUnchanged
              ? " (before this commit; unchanged, under its old number)"
              : " (before this commit; removed by it)"
    const where = location ? `\`${location}\`${side}` : "On the commit as a whole"
    // An agent answers a note by its id. A question to Claude is answered already and takes no reply.
    const heading = note.kind === "note" ? `${where} [note ${note.id}]` : where

    const parts: string[] = []
    if (note.lines && note.lines.text.trim() !== "") {
        parts.push(`\`\`\`\n${note.lines.text}\n\`\`\``)
    }
    if (note.kind === "ask") {
        for (const exchange of note.exchanges) {
            parts.push(`Question: ${exchange.question}`)
            if (exchange.answer) {
                parts.push(`Answer (${exchange.writtenBy}):\n${exchange.answer}`)
            }
        }
    } else {
        if (note.body.trim() !== "") {
            parts.push(note.body.trim())
        }
        for (const reply of note.replies) {
            const said = wordsOfReply(reply)
            if (said !== null) {
                parts.push(said)
            }
        }
    }

    return `- ${heading}\n${indent(parts.join("\n\n"))}`.trimEnd()
}

/**
 * A reply as the message carries it, with whose words it is. A reply of Claude's that is still being written,
 * or that never came, says nothing and is left out.
 */
function wordsOfReply(reply: NoteReply): string | null {
    if (reply.author === "agent") {
        return `An agent replied:\n${quote(reply.body)}`
    }
    if (reply.author === "reader") {
        if (reply.resolved) {
            return `My decision:\n${reply.body.trim()}`
        }

        return reply.picked === undefined
            ? `My reply:\n${reply.body.trim()}`
            : `My decision (option ${reply.picked + 1}):\n${reply.body.trim()}`
    }
    if (reply.run !== undefined && reply.run.status !== "ready") {
        return null
    }

    const choice = reply.choice
        ? [
              reply.choice.question.trim(),
              ...reply.choice.options.map(
                  (option, position) => `${position + 1}. ${option.label.trim()}: ${option.detail.trim()}`,
              ),
          ].join("\n")
        : null

    return `Claude replied in the page:\n${quote([reply.body.trim(), ...(choice ? [choice] : [])].join("\n\n"))}`
}

/**
 * The notes as a message carries them, a section for each chapter that has any, in the order of the chapters:
 * a heading that names the chapter, and under it each note with its file and lines, the code as it was, what the
 * reader wrote, and what was replied under it. A note of the reader's own has its id in brackets.
 */
export function notesByChapter(chapters: readonly MessageChapter[], notes: readonly Note[]): string[] {
    return chapters.flatMap((chapter) => {
        const ofChapter = notes.filter((note) => note.commit.changeKey === chapter.changeKey)
        if (ofChapter.length === 0) {
            return []
        }

        const heading = `## Chapter ${chapter.number}: ${chapter.subject} (\`${chapter.sha.slice(0, 7)}\`)`

        return [`${heading}\n\n${ofChapter.map((note) => entryOf(note)).join("\n\n")}`]
    })
}

/**
 * The message that carries notes to an agent: the notes under the chapter each is on, in the order of the
 * chapters, with the file and lines, the code as it was, what the reader wrote, and what was replied under it.
 *
 * Each note carries its id, and the message says how an agent answers one in place. A chapter the reader names
 * in a note that has no notes of its own is listed, so "chapter 2" in the reader's words names a commit.
 */
export function composeNotesMessage(
    reviewTitle: string,
    chapters: readonly MessageChapter[],
    notes: readonly Note[],
): string {
    const sections = notesByChapter(chapters, notes)
    const named = chaptersNamedIn(notes, chapters)
    const opening = [`Review notes on ${reviewTitle}, from reading it commit by commit in Chapters.`]
    if (notes.some((note) => note.kind === "note")) {
        opening.push(
            "To answer a note where I will read it, under the note in the diff, pipe your answer to `chapters note reply <id>`. The id follows each note in brackets.",
        )
    }
    if (named.length > 0) {
        opening.push(
            `Other chapters these notes name:\n${named.map((each) => `- ${describeChapter(each)}`).join("\n")}`,
        )
    }

    return [...opening, ...sections].join("\n\n")
}
