import type { Note } from "./note.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type { CommitReference, LineSide, Note, NoteDraft, NoteLines } from "./note.schema"

/** Whether a note is waiting to be sent: one that has not gone anywhere yet. */
export function isWaitingToBeSent(note: Note): boolean {
    return note.sentAt === null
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

/**
 * The chapters the notes name in the reader's own words ("fold this into chapter 2") that have no heading of
 * their own in the message, so the agent can tell which commit is meant.
 */
export function chaptersNamedIn(notes: readonly Note[], chapters: readonly MessageChapter[]): MessageChapter[] {
    const withHeading = new Set(notes.map((note) => note.commit.changeKey))
    const named = new Set<number>()
    for (const note of notes) {
        for (const match of note.body.matchAll(/\bchapters?\s+#?\d+(?:\s*(?:,|and|&)\s*#?\d+)*/gi)) {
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

    const parts: string[] = []
    if (note.lines && note.lines.text.trim() !== "") {
        parts.push(`\`\`\`\n${note.lines.text}\n\`\`\``)
    }
    if (note.body.trim() !== "") {
        parts.push(note.body.trim())
    }

    return `- ${where}\n${indent(parts.join("\n\n"))}`.trimEnd()
}

/**
 * The message that carries notes to an agent: the notes under the chapter each is on, in the order of the
 * chapters, with the file and lines, the code as it was, and what the reader wrote.
 *
 * A chapter the reader names in a note that has no notes of its own is listed, so "chapter 2" in the reader's
 * words names a commit.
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
    const opening = [`Review notes on ${reviewTitle}, from reading it commit by commit in Chapters.`]
    if (named.length > 0) {
        opening.push(
            `Other chapters these notes name:\n${named.map((each) => `- ${describeChapter(each)}`).join("\n")}`,
        )
    }

    return [...opening, ...sections].join("\n\n")
}
