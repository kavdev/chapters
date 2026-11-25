import type { Note } from "./note.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type { CommitReference, LineSide, Note, NoteDraft, NoteLines, NoteReply } from "./note.schema"

/**
 * Whether a note is waiting to be sent: one that has not gone anywhere yet, or one the reader has replied under
 * since it went.
 */
export function isWaitingToBeSent(note: Note): boolean {
    const sentAt = note.sentAt
    if (sentAt === null) {
        return true
    }

    return note.replies.some((reply) => reply.author === "reader" && reply.createdAt > sentAt)
}

/** Whether the last word under a note is an agent's, which the reader has yet to answer or let stand. */
export function hasUnansweredReply(note: Note): boolean {
    return note.replies.at(-1)?.author === "agent"
}

/** The words of a note in one line, for a list. */
export function noteSummary(note: Note): string {
    return note.body.replace(/\s+/g, " ").trim()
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
    // An agent answers a note by its id.
    const heading = `${where} [note ${note.id}]`

    const parts: string[] = []
    if (note.lines && note.lines.text.trim() !== "") {
        parts.push(`\`\`\`\n${note.lines.text}\n\`\`\``)
    }
    if (note.body.trim() !== "") {
        parts.push(note.body.trim())
    }
    for (const reply of note.replies) {
        parts.push(
            reply.author === "agent" ? `An agent replied:\n${quote(reply.body)}` : `My reply:\n${reply.body.trim()}`,
        )
    }

    return `- ${heading}\n${indent(parts.join("\n\n"))}`.trimEnd()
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
    const sections = chapters.flatMap((chapter) => {
        const ofChapter = notes.filter((note) => note.commit.changeKey === chapter.changeKey)
        if (ofChapter.length === 0) {
            return []
        }

        const heading = `## Chapter ${chapter.number}: ${chapter.subject} (\`${chapter.sha.slice(0, 7)}\`)`

        return [`${heading}\n\n${ofChapter.map((note) => entryOf(note)).join("\n\n")}`]
    })

    const named = chaptersNamedIn(notes, chapters)
    const opening = [
        `Review notes on ${reviewTitle}, from reading it commit by commit in Chapters.`,
        "To answer a note where I will read it, under the note in the diff, pipe your answer to `chapters note reply <id>`. The id follows each note in brackets.",
    ]
    if (named.length > 0) {
        opening.push(
            `Other chapters these notes name:\n${named.map((each) => `- ${describeChapter(each)}`).join("\n")}`,
        )
    }

    return [...opening, ...sections].join("\n\n")
}
