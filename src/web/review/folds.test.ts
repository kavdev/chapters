import { describe, expect, it } from "vitest"

import type { CommitSummary } from "../../shared/review"
import type { Ticket } from "../../shared/ticket"

import { foldRail, type RailGroup, type RailPiece } from "./folds"

function chapter(number: number, isFoldable: boolean): RailGroup["chapters"][number] {
    return { commit: { sha: `sha-${number}`, changeKey: `change-${number}` } as CommitSummary, number, isFoldable }
}

/** Chapters numbered from `first`, foldable where the pattern has an "x" and not where it has a "-". */
function chapters(first: number, pattern: string): RailGroup["chapters"] {
    return [...pattern].map((mark, position) => chapter(first + position, mark === "x"))
}

function ticket(identifier: string): Ticket {
    return { identifier, title: "A ticket", url: "", stateName: "In Review", stateColor: "#26b5ce", stage: "inReview" }
}

/** The pieces as text: a chapter by its number, a heading by its ticket, a fold as the pieces in brackets. */
function outline(pieces: RailPiece[]): string {
    const entryText = (piece: RailPiece): string => {
        if (piece.kind === "heading") {
            return piece.group.ticket?.identifier ?? "—"
        }

        return piece.kind === "chapter" ? String(piece.chapter.number) : `[${piece.entries.map(entryText).join(" ")}]`
    }

    return pieces.map(entryText).join(" ")
}

describe("folding settled chapters", () => {
    it("folds two or more neighbours, and leaves a single one as it is", () => {
        const groups = [{ ticket: null, chapters: chapters(1, "xxx-x--xx") }]

        expect(outline(foldRail(groups, { hasHeadings: false, isFolding: true }))).toBe("[1 2 3] 4 5 6 7 [8 9]")
    })

    it("lists every chapter when folding is off", () => {
        const groups = [{ ticket: ticket("ENG-1"), chapters: chapters(1, "xx") }]

        expect(outline(foldRail(groups, { hasHeadings: true, isFolding: false }))).toBe("ENG-1 1 2")
    })

    it("takes in whole settled tickets with their headings, and stops at a ticket with a chapter to read", () => {
        const groups = [
            { ticket: ticket("ENG-1"), chapters: chapters(1, "xx") },
            { ticket: ticket("ENG-2"), chapters: chapters(3, "x") },
            { ticket: ticket("ENG-3"), chapters: chapters(4, "x-xx") },
            { ticket: null, chapters: chapters(8, "xx") },
            { ticket: ticket("ENG-4"), chapters: chapters(10, "-x") },
        ]

        expect(outline(foldRail(groups, { hasHeadings: true, isFolding: true }))).toBe(
            "[ENG-1 1 2 ENG-2 3] ENG-3 4 5 [6 7 — 8 9] ENG-4 10 11",
        )
    })

    it("folds a lone settled ticket, since its heading and chapter become one row", () => {
        const groups = [
            { ticket: ticket("ENG-1"), chapters: chapters(1, "-") },
            { ticket: ticket("ENG-2"), chapters: chapters(2, "x") },
            { ticket: ticket("ENG-3"), chapters: chapters(3, "-") },
        ]

        expect(outline(foldRail(groups, { hasHeadings: true, isFolding: true }))).toBe("ENG-1 1 [ENG-2 2] ENG-3 3")
    })
})
