import type { LineSide } from "./note"
import type { CommentableLines, Mentionable, ReviewThread } from "./reviewThread.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type { CommentableLines, Mentionable, NewComment, ReviewThread, ThreadPlace } from "./reviewThread.schema"

/**
 * The words of a thread in one line, for a list: its first comment's, without its code. A comment that is only
 * a suggested change says so.
 */
export function threadSummary(thread: ReviewThread): string {
    return (thread.comments[0]?.body ?? "")
        .replace(/```suggestion[\s\S]*?```/g, " Suggested change ")
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/\s+/g, " ")
        .trim()
}

/** The lines of one side of a file's diff in a commit, by number, with whether the commit changes each. */
type SideLines = Map<number, { text: string; isChanged: boolean }>
export type FileLines = Record<LineSide, SideLines>

/**
 * Reads a file's patch into its lines by number, on each side: what the commit removes and leaves on the old
 * side, what it adds and leaves on the new one.
 *
 * A hunk's header says how many lines it has on each side, and no more than that are read: what follows a hunk,
 * the empty end of the patch included, is no line of the file.
 */
export function linesOfPatch(patch: string): FileLines {
    const lines: FileLines = { additions: new Map(), deletions: new Map() }
    let oldLine = 0
    let newLine = 0
    let oldLeft = 0
    let newLeft = 0

    for (const line of patch.split("\n")) {
        const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line)
        if (header) {
            oldLine = Number(header[1])
            oldLeft = Number(header[2] ?? 1)
            newLine = Number(header[3])
            newLeft = Number(header[4] ?? 1)
            continue
        }
        if ((oldLeft <= 0 && newLeft <= 0) || line.startsWith("\\")) {
            continue
        }

        const text = line.slice(1)
        if (line.startsWith("+")) {
            lines.additions.set(newLine, { text, isChanged: true })
            newLine += 1
            newLeft -= 1
        } else if (line.startsWith("-")) {
            lines.deletions.set(oldLine, { text, isChanged: true })
            oldLine += 1
            oldLeft -= 1
        } else {
            // An unchanged line, which some tools write without the space it starts with when it is empty.
            lines.additions.set(newLine, { text, isChanged: false })
            lines.deletions.set(oldLine, { text, isChanged: false })
            oldLine += 1
            newLine += 1
            oldLeft -= 1
            newLeft -= 1
        }
    }

    return lines
}

/**
 * The lines of one side that a comment's diff hunk ends with. GitHub gives each comment the hunk it was written
 * on, cut off at the commented line, so the last of these is the line itself and the ones before lead up to it.
 */
export function linesOfHunk(diffHunk: string, side: LineSide): string[] {
    // A comment on a whole file has no hunk, and so no line.
    if (diffHunk === "") {
        return []
    }

    const other = side === "additions" ? "-" : "+"

    return diffHunk
        .split("\n")
        .filter((line) => !line.startsWith("@@") && !line.startsWith("\\") && !line.startsWith(other))
        .map((line) => line.slice(1))
}

/** How many of the lines leading up to a line are compared when a thread's line is looked for in a diff. */
const LEAD_COMPARED = 4

/**
 * Finds the chapter and the line a thread belongs to. GitHub ties a thread to a line of the whole pull request
 * and to a commit that is often gone after a rebase, so it is found by the code it was written on:
 *
 * 1. Only a line with the very same text counts.
 * 2. Among those, the one whose lines before it match the most of the lines that led up to the comment.
 * 3. Then one the chapter changes, before one it only shows unchanged.
 * 4. Then the one nearest to the line number GitHub gives, and last the later chapter.
 *
 * Null when no chapter has that line.
 */
export function placeThread(
    thread: { side: LineSide; line: number | null; lead: readonly string[] },
    chapters: readonly { changeKey: string; lines: FileLines }[],
): { changeKey: string; line: number } | null {
    const wanted = thread.lead.at(-1)
    if (wanted === undefined) {
        return null
    }

    let best: { changeKey: string; line: number; score: number[] } | null = null
    for (const [position, chapter] of chapters.entries()) {
        const side = chapter.lines[thread.side]
        for (const [line, found] of side) {
            if (found.text !== wanted) {
                continue
            }

            let matched = 1
            while (
                matched < LEAD_COMPARED &&
                matched < thread.lead.length &&
                side.get(line - matched)?.text === thread.lead.at(-1 - matched)
            ) {
                matched += 1
            }

            const distance = thread.line === null ? 0 : Math.abs(line - thread.line)
            const score = [matched, found.isChanged ? 1 : 0, -distance, position]
            if (!best || isBetter(score, best.score)) {
                best = { changeKey: chapter.changeKey, line, score }
            }
        }
    }

    return best && { changeKey: best.changeKey, line: best.line }
}

function isBetter(score: readonly number[], than: readonly number[]): boolean {
    for (const [position, value] of score.entries()) {
        if (value !== than[position]) {
            return value > (than[position] ?? 0)
        }
    }

    return false
}

/**
 * The line of a patch's old side that a line of its new side came from unchanged, or null for a line the patch
 * adds. A line outside every hunk is unchanged too, and is found by how far the hunks before it moved it.
 */
export function oldLineOf(patch: string, newLine: number): number | null {
    /** How much further down a line is on the new side than on the old, after the hunks read so far. */
    let shift = 0
    let oldLine = 0
    let line = 0
    let isInHunk = false

    for (const text of patch.split("\n")) {
        const header = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text)
        if (header) {
            const oldCount = Number(header[2] ?? 1)
            const newCount = Number(header[4] ?? 1)
            // A hunk that holds no line of a side names the line before it, not its first.
            oldLine = Number(header[1]) + (oldCount === 0 ? 1 : 0)
            line = Number(header[3]) + (newCount === 0 ? 1 : 0)
            if (newLine < line) {
                return newLine - shift
            }

            shift = line + newCount - (oldLine + oldCount)
            isInHunk = true
            continue
        }
        if (!isInHunk || text.startsWith("\\")) {
            continue
        }

        if (text.startsWith("+")) {
            if (line === newLine) {
                return null
            }
            line += 1
        } else if (text.startsWith("-")) {
            oldLine += 1
        } else if (text.startsWith(" ") || text === "") {
            if (line === newLine) {
                return oldLine
            }
            oldLine += 1
            line += 1
        } else {
            isInHunk = false
        }
    }

    return newLine - shift
}

/** Whether GitHub takes a comment on these lines of a chapter's diff. */
export function takesComment(
    commentable: CommentableLines | undefined,
    lines: { side: LineSide; start: number; end: number },
): boolean {
    if (!commentable) {
        return false
    }

    const takes = (line: number): boolean =>
        lines.side === "additions"
            ? commentable.additions.some(([first, last]) => line >= first && line <= last)
            : String(line) in commentable.deletions

    return takes(lines.start) && takes(lines.end)
}

/**
 * A comment on a commit as a whole has no place of its own on GitHub, so it is posted under the pull request
 * with a first line that names the commit, as a person would write it: `On 37ca3f0 (Fixed the end date.):`.
 * GitHub turns the SHA into a link, and Chapters reads the line back to show the comment in its chapter.
 */
export function commitCommentBody(commit: { sha: string; subject: string }, body: string): string {
    return `On ${commit.sha.slice(0, 7)} (${commit.subject}):\n\n${body.trim()}`
}

/** The commit a comment under a pull request says it is on, with the comment's own words. Null for any other. */
export function parseCommitComment(body: string): { sha: string; subject: string; words: string } | null {
    const [first = "", ...rest] = body.replaceAll("\r", "").split("\n")
    const match = /^On ([0-9a-f]{7,40}) \((.*)\):\s*$/.exec(first)

    return match ? { sha: match[1] ?? "", subject: match[2] ?? "", words: rest.join("\n").trim() } : null
}

/** How many people and how many teams are offered for what was typed after an @. */
const PEOPLE_OFFERED = 8
const TEAMS_OFFERED = 4

/**
 * The people and teams to offer for what was typed after an @, out of everyone who can be mentioned: the ones
 * whose handle or name has it, those that start with it first. People come before teams.
 */
export function matchMentionable(everyone: readonly Mentionable[], typed: string): Mentionable[] {
    const wanted = typed.toLowerCase()
    // A team is typed as `organization/team` or as the team's own name.
    const namesOf = (each: Mentionable): string[] =>
        [each.handle, each.handle.split("/").at(-1) ?? "", ...(each.name?.split(/\s+/) ?? []), each.name ?? ""].map(
            (name) => name.toLowerCase(),
        )
    const rank = (each: Mentionable): number =>
        namesOf(each).some((name) => name.startsWith(wanted))
            ? 0
            : namesOf(each).some((name) => name.includes(wanted))
              ? 1
              : 2
    const matching = everyone
        .map((each) => ({ each, rank: rank(each) }))
        .filter((ranked) => ranked.rank < 2)
        .sort((left, right) => left.rank - right.rank)
        .map((ranked) => ranked.each)

    return [
        ...matching.filter((each) => !each.isTeam).slice(0, PEOPLE_OFFERED),
        ...matching.filter((each) => each.isTeam).slice(0, TEAMS_OFFERED),
    ]
}
