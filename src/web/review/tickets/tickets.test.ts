import { describe, expect, it } from "vitest"

import type { CommitSummary, FileChange, FileMark, ReadyReviewSnapshot } from "../../../shared/review"
import { buildMarkIndex } from "../../../shared/reviewState"
import type { Ticket } from "../../../shared/ticket"

import {
    groupedByRelation,
    offersOfMark,
    runsByTicket,
    splitAtTickets,
    ticketsCompletedBy,
    ticketsOfCommit,
} from "./tickets"

function file(path: string): FileChange {
    return { path, previousPath: null, status: "modified", additions: 1, deletions: 0, isBinary: false, diffKey: path }
}

function commit(sha: string, subject: string, paths: string[]): CommitSummary {
    return {
        sha,
        parentRevision: "parent",
        subject,
        body: "",
        authorName: "Someone",
        authoredAt: "2026-11-22T00:00:00Z",
        isMerge: false,
        files: paths.map(file),
        changeKey: `change-${sha}`,
    }
}

function ticket(identifier: string, stage: Ticket["stage"] = "inReview"): Ticket {
    return { identifier, title: "A ticket", url: "", stateName: "In Review", stateColor: "#26b5ce", stage }
}

function reviewed(reviewedCommit: CommitSummary, path: string): FileMark {
    return { path, diffKey: path, commitSubject: reviewedCommit.subject, commitSha: reviewedCommit.sha }
}

const prepared = commit("a", "Moved the helpers.", ["helpers.ts"])
const first = commit("b", "Fixed the end date. ENG-1", ["dialog.tsx", "serializers.py"])
const second = commit("c", "Fixed the start hour. ENG-1", ["create.ts"])
const other = commit("d", "Fixed the weekday. ENG-2", ["utils.py"])

const snapshot = { status: "ready", commits: [prepared, first, second, other] } as ReadyReviewSnapshot
const tickets = [ticket("ENG-1"), ticket("ENG-2")]

describe("ticketsOfCommit", () => {
    it("gives the tickets a commit names that Linear knows", () => {
        expect(ticketsOfCommit(first, tickets).map((found) => found.identifier)).toEqual(["ENG-1"])
        expect(ticketsOfCommit(prepared, tickets)).toEqual([])
        expect(ticketsOfCommit(commit("e", "Fixed it. ENG-9", []), tickets)).toEqual([])
    })
})

describe("ticketsCompletedBy", () => {
    it("is the ticket whose last unreviewed file is the one being marked", () => {
        const marks = buildMarkIndex([reviewed(first, "dialog.tsx"), reviewed(first, "serializers.py")])
        const completed = ticketsCompletedBy(snapshot, tickets, marks, { commitSha: "c", path: "create.ts" })

        expect(completed.map((found) => found.identifier)).toEqual(["ENG-1"])
    })

    it("is nothing while another of the ticket's chapters still has an unreviewed file", () => {
        const marks = buildMarkIndex([reviewed(first, "dialog.tsx")])

        expect(ticketsCompletedBy(snapshot, tickets, marks, { commitSha: "c", path: "create.ts" })).toEqual([])
    })

    it("does not wait for chapters that name no ticket", () => {
        const completed = ticketsCompletedBy(snapshot, tickets, buildMarkIndex([]), {
            commitSha: "d",
            path: "utils.py",
        })

        expect(completed.map((found) => found.identifier)).toEqual(["ENG-2"])
    })

    it("leaves out a ticket that is already past the review", () => {
        const moved = [ticket("ENG-2", "afterReview")]

        expect(ticketsCompletedBy(snapshot, moved, buildMarkIndex([]), { commitSha: "d", path: "utils.py" })).toEqual(
            [],
        )
    })
})

describe("offersOfMark", () => {
    const waiting = [ticket("ENG-1", "beforeReview"), ticket("ENG-2", "beforeReview")]

    it("offers In Review for a ticket still ahead of it", () => {
        const offers = offersOfMark(
            snapshot,
            waiting,
            buildMarkIndex([]),
            { commitSha: "c", path: "create.ts" },
            new Set(),
        )

        expect(offers).toEqual([{ identifier: "ENG-1", move: "inReview" }])
    })

    it("offers only Ready to Merge when the mark also completes the ticket", () => {
        const offers = offersOfMark(
            snapshot,
            waiting,
            buildMarkIndex([]),
            { commitSha: "d", path: "utils.py" },
            new Set(),
        )

        expect(offers).toEqual([{ identifier: "ENG-2", move: "readyToMerge" }])
    })

    it("does not offer In Review again, or for a ticket already in review", () => {
        const marked = { commitSha: "c", path: "create.ts" }

        expect(offersOfMark(snapshot, waiting, buildMarkIndex([]), marked, new Set(["ENG-1"]))).toEqual([])
        expect(offersOfMark(snapshot, tickets, buildMarkIndex([]), marked, new Set())).toEqual([])
    })
})

describe("splitAtTickets", () => {
    it("sets each ticket id apart from the text around it", () => {
        const [first, second] = tickets
        const pieces = splitAtTickets("Fixed the end date. ENG-1, with ENG-2 and ENG-10", tickets)

        expect(pieces).toEqual(["Fixed the end date. ", first, ", with ", second, " and ENG-10"])
    })

    it("leaves a text without tickets whole", () => {
        expect(splitAtTickets("Moved the helpers.", tickets)).toEqual(["Moved the helpers."])
        expect(splitAtTickets("Fixed it. ENG-1", [])).toEqual(["Fixed it. ENG-1"])
    })
})

describe("groupedByRelation", () => {
    it("puts the tickets of one relation together, in the order the relations first come", () => {
        const tied = [
            { identifier: "ENG-1", relation: "Closes" },
            { identifier: "ENG-2", relation: "Part of" },
            { identifier: "ENG-3", relation: "Closes" },
        ]

        expect(groupedByRelation(tied).map((entry) => [entry.ticket.identifier, entry.isFirstOfRelation])).toEqual([
            ["ENG-1", true],
            ["ENG-3", false],
            ["ENG-2", true],
        ])
    })
})

describe("runsByTicket", () => {
    it("puts neighbouring chapters of one ticket in a run, and keeps the chapters' own numbers", () => {
        const runs = runsByTicket([prepared, first, second, other], tickets)

        expect(
            runs.map((run) => [run.ticket?.identifier ?? null, run.chapters.map((chapter) => chapter.number)]),
        ).toEqual([
            [null, [1]],
            ["ENG-1", [2, 3]],
            ["ENG-2", [4]],
        ])
    })

    it("starts a new run when a ticket comes back after another", () => {
        const runs = runsByTicket([first, other, second], tickets)

        expect(runs.map((run) => run.ticket?.identifier)).toEqual(["ENG-1", "ENG-2", "ENG-1"])
    })
})
