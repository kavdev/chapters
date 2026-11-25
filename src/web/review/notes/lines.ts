import type { FileDiffMetadata } from "@pierre/diffs"

import type { LineSide, Note, NoteLines } from "../../../shared/note"
import { takesComment, type CommentableLines } from "../../../shared/reviewThread"

/**
 * The text of each line a parsed diff holds on one side, by line number. A patch has only the changed lines and
 * a little around them, so a line outside its hunks is not in the map.
 */
function linesOfSide(diff: FileDiffMetadata, side: LineSide): Map<number, string> {
    const texts = side === "additions" ? diff.additionLines : diff.deletionLines
    const lines = new Map<number, string>()

    for (const hunk of diff.hunks) {
        const first = side === "additions" ? hunk.additionStart : hunk.deletionStart
        const count = side === "additions" ? hunk.additionCount : hunk.deletionCount
        const firstIndex = side === "additions" ? hunk.additionLineIndex : hunk.deletionLineIndex

        for (let offset = 0; offset < count; offset += 1) {
            const text = texts[firstIndex + offset]
            if (text !== undefined) {
                lines.set(first + offset, text.replace(/\r?\n$/, ""))
            }
        }
    }

    return lines
}

/**
 * The text of a range of lines of a diff, or null when the diff doesn't hold all of them.
 *
 * A diff starts out with the lines of its patch. Once the reader unfolds unchanged lines, the diff library loads
 * both whole files into it, and a line outside the patch is then known too.
 */
export function textOfLines(diff: FileDiffMetadata, side: LineSide, start: number, end: number): string | null {
    return textOfHeldLines(diff, side, linesOfSide(diff, side), start, end)
}

/** `textOfLines` for a caller that looks at many ranges of one diff, and so reads the diff's lines once. */
function textOfHeldLines(
    diff: FileDiffMetadata,
    side: LineSide,
    lines: ReadonlyMap<number, string>,
    start: number,
    end: number,
): string | null {
    const whole = diff.isPartial ? [] : side === "additions" ? diff.additionLines : diff.deletionLines
    const texts: string[] = []
    for (let line = start; line <= end; line += 1) {
        const text = lines.get(line) ?? whole[line - 1]?.replace(/\r?\n$/, "")
        if (text === undefined) {
            return null
        }
        texts.push(text)
    }

    return texts.join("\n")
}

/**
 * Where a note's lines are in a diff now. They are where the note says when the text there is still the text it
 * was written on. Otherwise the text is looked for elsewhere on the same side, which finds lines that moved
 * because the commit was rewritten. Null when the text is nowhere in the diff any more, and for a note on unchanged
 * lines outside the patch while those are not unfolded.
 */
export function placeLines(diff: FileDiffMetadata, lines: NoteLines): { start: number; end: number } | null {
    if (textOfLines(diff, lines.side, lines.start, lines.end) === lines.text) {
        return { start: lines.start, end: lines.end }
    }
    // An empty line is like every other empty line, so it is not looked for anywhere else.
    if (lines.text.trim() === "") {
        return null
    }

    // The diff's lines are read once for the whole search. Read anew for every line tried, a note that had lost
    // its place in a diff of thousands of lines took seconds to look for, each time the file was drawn.
    const held = linesOfSide(diff, lines.side)
    const firstWanted = lines.text.split("\n", 1)[0]
    const length = lines.end - lines.start
    for (const [start, text] of held) {
        if (text === firstWanted && textOfHeldLines(diff, lines.side, held, start, start + length) === lines.text) {
            return { start, end: start + length }
        }
    }

    return null
}

/** A file's notes, split into the ones with a place in the diff and the ones without. */
export type PlacedNotes = {
    /** Notes on lines that are still in the diff, with the line each is drawn under. */
    onLines: { note: Note; side: LineSide; line: number }[]
    /** Notes on the whole file, and notes whose lines are no longer in the diff. */
    onFile: { note: Note; hasLostItsLines: boolean }[]
}

export function placeNotes(diff: FileDiffMetadata | undefined, notes: readonly Note[]): PlacedNotes {
    const placed: PlacedNotes = { onLines: [], onFile: [] }

    for (const note of notes) {
        const place = note.lines && diff ? placeLines(diff, note.lines) : null
        if (note.lines && place) {
            placed.onLines.push({ note, side: note.lines.side, line: place.end })
        } else {
            placed.onFile.push({ note, hasLostItsLines: note.lines !== null && diff !== undefined })
        }
    }

    return placed
}

/** A line of a diff as the keyboard moves over it: its number on the side it is on. */
export type LinePosition = { side: LineSide; line: number }

/**
 * One row of a diff laid out in two columns: the line number in the left column (what the commit removes, or the
 * old number of an unchanged line) and in the right one. A side is null where the row has nothing in that column.
 */
type DiffRow = Record<LineSide, number | null> & {
    /** Whether the row is a line the commit leaves as it is, which is the same line in both columns. */
    isUnchanged: boolean
}

/** A run of lines that are all unchanged, or all removed and added, in the order the patch has them. */
type Block = { isContext: boolean; deletions: number[]; additions: number[] }

const run = (first: number, length: number): number[] =>
    Array.from({ length: Math.max(0, length) }, (_unused, offset) => first + offset)

/**
 * The lines of a diff in runs, top to bottom. Once the whole files are loaded into the diff, the unchanged lines
 * between the patch's hunks, before the first and after the last are runs too. Whether those are on screen is up
 * to what the reader has unfolded.
 */
function blocksOf(diff: FileDiffMetadata): Block[] {
    const blocks: Block[] = []
    const unchanged = (deletion: number, addition: number, length: number): void => {
        if (!diff.isPartial && length > 0) {
            blocks.push({ isContext: true, deletions: run(deletion, length), additions: run(addition, length) })
        }
    }
    let deletionAfter = 1
    let additionAfter = 1

    for (const hunk of diff.hunks) {
        unchanged(deletionAfter, additionAfter, hunk.additionStart - additionAfter)
        deletionAfter = hunk.deletionStart + hunk.deletionCount
        additionAfter = hunk.additionStart + hunk.additionCount

        let deletion = hunk.deletionStart
        let addition = hunk.additionStart

        for (const content of hunk.hunkContent) {
            const removed = content.type === "context" ? content.lines : content.deletions
            const added = content.type === "context" ? content.lines : content.additions
            blocks.push({
                isContext: content.type === "context",
                deletions: run(deletion, removed),
                additions: run(addition, added),
            })
            deletion += removed
            addition += added
        }
    }
    if (diff.hunks.length > 0) {
        unchanged(deletionAfter, additionAfter, diff.additionLines.length - additionAfter + 1)
    }

    return blocks
}

/** The rows of a diff in two columns, top to bottom. Removed and added lines of one change sit side by side. */
export function rowsOf(diff: FileDiffMetadata): DiffRow[] {
    return blocksOf(diff).flatMap((block) =>
        Array.from({ length: Math.max(block.deletions.length, block.additions.length) }, (_unused, offset) => ({
            deletions: block.deletions[offset] ?? null,
            additions: block.additions[offset] ?? null,
            isUnchanged: block.isContext,
        })),
    )
}

/**
 * The lines of a diff in one column, top to bottom: an unchanged line once, under its new number, and the
 * removed lines of a change before the added ones.
 */
function unifiedLinesOf(diff: FileDiffMetadata): LinePosition[] {
    return blocksOf(diff).flatMap((block): LinePosition[] => [
        ...(block.isContext ? [] : block.deletions.map((line): LinePosition => ({ side: "deletions", line }))),
        ...block.additions.map((line): LinePosition => ({ side: "additions", line })),
    ])
}

/** Says whether a line of a diff is on screen. Unchanged lines far from a change are folded until unfolded. */
type IsShown = (line: LinePosition) => boolean

const allShown: IsShown = () => true

/**
 * The first line of a diff that is on screen: in two columns the right one's, unless the first row only removes.
 */
export function firstLine(diff: FileDiffMetadata, isSplit: boolean, isShown: IsShown = allShown): LinePosition | null {
    if (!isSplit) {
        return unifiedLinesOf(diff).find(isShown) ?? null
    }

    for (const row of rowsOf(diff)) {
        const line: LinePosition =
            row.additions !== null
                ? { side: "additions", line: row.additions }
                : { side: "deletions", line: row.deletions ?? 1 }
        if (isShown(line)) {
            return line
        }
    }

    return null
}

/**
 * The line above or below a line of a diff, as the arrow keys move a picked line. In two columns it stays in its
 * column and passes over the rows that have nothing there. In one column it follows the lines as they are
 * listed. Either way it passes over lines that are folded away. At either end, and for a line the diff does not
 * hold, it is the line it started from.
 */
export function stepLine(
    diff: FileDiffMetadata,
    isSplit: boolean,
    from: LinePosition,
    direction: 1 | -1,
    isShown: IsShown = allShown,
): LinePosition {
    const rows = rowsOf(diff)
    const rowIndex = rows.findIndex((row) => row[from.side] === from.line)
    if (rowIndex < 0) {
        return from
    }

    if (isSplit) {
        for (let index = rowIndex + direction; index >= 0 && index < rows.length; index += direction) {
            const line = rows[index]?.[from.side]
            if (line !== null && line !== undefined && isShown({ side: from.side, line })) {
                return { side: from.side, line }
            }
        }

        return from
    }

    // An unchanged line picked by its old number is listed under its new one.
    const lines = unifiedLinesOf(diff)
    const sameLine = (candidate: LinePosition, wanted: LinePosition): boolean =>
        candidate.side === wanted.side && candidate.line === wanted.line
    const asListed: LinePosition = lines.some((candidate) => sameLine(candidate, from))
        ? from
        : { side: "additions", line: rows[rowIndex]?.additions ?? from.line }
    const index = lines.findIndex((candidate) => sameLine(candidate, asListed))
    for (let next = index + direction; index >= 0 && next >= 0 && next < lines.length; next += direction) {
        const candidate = lines[next]
        if (candidate && isShown(candidate)) {
            return candidate
        }
    }

    return from
}

/** The line in the other column of the same row, or null when the row has nothing there. */
export function lineAcross(diff: FileDiffMetadata, from: LinePosition, side: LineSide): LinePosition | null {
    const line = rowsOf(diff).find((row) => row[from.side] === from.line)?.[side]

    return line === null || line === undefined ? null : { side, line }
}

/**
 * Lines as GitHub knows them. An unchanged line is the same line in both columns, and GitHub knows it by its new
 * number: so lines picked in the left column that the commit leaves as they are become the same lines of the
 * right one. Lines the commit removes stay where they are, and so does a range with one of those in it.
 */
export function asNewLines<Lines extends { side: LineSide; start: number; end: number }>(
    diff: FileDiffMetadata,
    lines: Lines,
): Lines | { side: LineSide; start: number; end: number } {
    if (lines.side !== "deletions") {
        return lines
    }

    const unchanged = new Map<number, number>()
    for (const row of rowsOf(diff)) {
        if (row.isUnchanged && row.deletions !== null && row.additions !== null) {
            unchanged.set(row.deletions, row.additions)
        }
    }
    const start = unchanged.get(lines.start)
    const end = unchanged.get(lines.end)
    const isAllUnchanged = run(lines.start, lines.end - lines.start + 1).every((line) => unchanged.has(line))

    return start !== undefined && end !== undefined && isAllUnchanged ? { side: "additions", start, end } : lines
}

/** Whether lines of the left column are ones the commit leaves as they are, and not ones it removes. */
export function isUnchangedOldSide(
    diff: FileDiffMetadata,
    lines: { side: LineSide; start: number; end: number },
): boolean {
    return lines.side === "deletions" && asNewLines(diff, lines).side === "additions"
}

/** Why GitHub takes no comment on some lines, as the reader is told. */
const NO_COMMENT_REASONS = {
    unchanged: "GitHub only takes a comment on a line the pull request changes, or within three lines of one.",
    addedAndRemoved:
        "The pull request adds this line and takes it away again, so GitHub has no place for a comment on it.",
}

/**
 * The lines GitHub takes a comment on, for lines picked in a chapter's diff, or the reason it takes none.
 *
 * An unchanged line is the same line in both columns, and GitHub knows it by its new number, so one picked in
 * the left column is moved to the right one. `commentable` is undefined while it is not known yet: the lines
 * are then let through, and GitHub is left to refuse them.
 */
export function commentLines(
    diff: FileDiffMetadata,
    commentable: CommentableLines | undefined,
    lines: { side: LineSide; start: number; end: number },
): { side: LineSide; start: number; end: number } | { reason: string } {
    const place = asNewLines(diff, lines)
    if (commentable === undefined || takesComment(commentable, place)) {
        return place
    }

    return { reason: place.side === "deletions" ? NO_COMMENT_REASONS.addedAndRemoved : NO_COMMENT_REASONS.unchanged }
}
