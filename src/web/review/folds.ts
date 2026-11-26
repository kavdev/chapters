import type { CommitSummary } from "../../shared/review"
import type { Ticket } from "../../shared/ticket"

/** A chapter as the rail lists it, and whether it may be folded away: settled, and not the open one. */
export type RailChapter = { commit: CommitSummary; number: number; isFoldable: boolean }

/** Chapters next to each other about one ticket, under its heading. Ungrouped, all of the review's chapters. */
export type RailGroup = { ticket: Ticket | null; chapters: RailChapter[] }

export type RailEntry =
    { kind: "heading"; group: RailGroup } | { kind: "chapter"; chapter: RailChapter; group: RailGroup }

export type RailPiece =
    | RailEntry
    /** Foldable chapters next to each other as one row, with the headings of the tickets wholly inside them. */
    | { kind: "fold"; entries: RailEntry[] }

/**
 * The rail's rows, with foldable chapters next to each other folded into one. A fold of a single chapter would
 * take as much room as the chapter, so one is left as it is.
 *
 * Under ticket headings, a fold runs on over whole tickets whose chapters can all be folded, headings and all. It
 * never takes in the heading of a ticket with a chapter still to read, which would leave that chapter under no
 * heading: there the fold ends, and the ticket's own foldable chapters fold under its heading.
 */
export function foldRail(
    groups: readonly RailGroup[],
    options: { hasHeadings: boolean; isFolding: boolean },
): RailPiece[] {
    const pieces: RailPiece[] = []
    let held: RailEntry[] = []

    function letGo(): void {
        const chapters = held.filter((entry) => entry.kind === "chapter").length
        const hasHeading = held.some((entry) => entry.kind === "heading")
        if (chapters >= 2 || hasHeading) {
            pieces.push({ kind: "fold", entries: held })
        } else {
            pieces.push(...held)
        }
        held = []
    }

    for (const group of groups) {
        const chapterEntries = group.chapters.map((chapter): RailEntry => ({ kind: "chapter", chapter, group }))
        if (!options.isFolding) {
            pieces.push(...(options.hasHeadings ? [{ kind: "heading" as const, group }] : []), ...chapterEntries)
            continue
        }

        if (options.hasHeadings) {
            if (group.chapters.every((chapter) => chapter.isFoldable)) {
                held.push({ kind: "heading", group }, ...chapterEntries)
                continue
            }

            letGo()
            pieces.push({ kind: "heading", group })
        }

        for (const entry of chapterEntries) {
            if (entry.kind === "chapter" && entry.chapter.isFoldable) {
                held.push(entry)
            } else {
                letGo()
                pieces.push(entry)
            }
        }
    }
    letGo()

    return pieces
}

/** The chapters a piece holds: none for a heading, its own for a chapter, every one under a fold. */
export function chaptersOf(piece: RailPiece): RailChapter[] {
    switch (piece.kind) {
        case "heading":
            return []
        case "chapter":
            return [piece.chapter]
        case "fold":
            return piece.entries.flatMap(chaptersOf)
    }
}
