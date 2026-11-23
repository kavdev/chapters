import { describe, expect, it } from "vitest"

import {
    canMove,
    linkedTicketIdentifiers,
    stageOf,
    ticketIdentifiers,
    ticketLinks,
    type Ticket,
    type WorkflowState,
} from "./ticket"

function state(name: string, type: string, position: number): WorkflowState {
    return { id: name, name, type, position }
}

// A team whose review states are all of the "completed" kind, told apart by position alone.
const inProgress = state("In Progress", "started", 1)
const changesRequested = state("Changes Requested", "unstarted", 5)
const readyForReview = state("Ready for Review", "completed", -30)
const inReview = state("In Review", "completed", -20)
const readyToMerge = state("Ready to Merge", "completed", -10)
const closed = state("Closed", "canceled", 0)
const team = [inProgress, changesRequested, readyForReview, inReview, readyToMerge, closed]

describe("ticketIdentifiers", () => {
    it("finds each ticket id once, in the order they appear", () => {
        expect(ticketIdentifiers("Fixed the dates. ENG-4785\n\nCloses WEB-12 and ENG-4785")).toEqual([
            "ENG-4785",
            "WEB-12",
        ])
    })

    it("finds nothing in a message without one", () => {
        expect(ticketIdentifiers("Added the server.")).toEqual([])
    })
})

describe("linkedTicketIdentifiers", () => {
    it("takes every id in the heading", () => {
        expect(linkedTicketIdentifiers("Fixed the end date. ENG-4785", "")).toEqual(["ENG-4785"])
    })

    it("takes an id in the body only after a linking word", () => {
        const body = [
            "The shared utils still use the plugin that ENG-4695 will replace.",
            "",
            "- Closes ENG-4785",
            "- Fixes: ENG-4804, ENG-4805 and ENG-4806",
            "Part of WEB-12",
        ].join("\n")

        expect(linkedTicketIdentifiers("Fixed job series dates", body)).toEqual([
            "ENG-4785",
            "ENG-4804",
            "ENG-4805",
            "ENG-4806",
            "WEB-12",
        ])
    })

    it("reads an id written as a Markdown link", () => {
        const body = "Closes [ENG-4785](https://linear.app/team/issue/ENG-4785) and ENG-4804"

        expect(linkedTicketIdentifiers("", body)).toEqual(["ENG-4785", "ENG-4804"])
    })

    it("does not take a word that only starts like a linking word", () => {
        expect(linkedTicketIdentifiers("", "The prefix ENG-1 is unrelated.")).toEqual([])
    })
})

describe("ticketLinks", () => {
    it("says how each ticket is tied, in the words that tied it", () => {
        const body = "- Closes ENG-1\n- PART OF ENG-2\nRelated to ENG-3"

        expect(ticketLinks("Fixed the dates. ENG-4", body, "In the title")).toEqual([
            { identifier: "ENG-4", kind: "named", label: "In the title" },
            { identifier: "ENG-1", kind: "closes", label: "Closes" },
            { identifier: "ENG-2", kind: "contributes", label: "Part of" },
            { identifier: "ENG-3", kind: "related", label: "Related to" },
        ])
    })

    it("keeps the strongest tie when a ticket is tied more than once", () => {
        const links = ticketLinks("Fixed the dates. ENG-1", "Refs ENG-1\n\nFixes ENG-1", "In a subject")

        expect(links).toEqual([{ identifier: "ENG-1", kind: "closes", label: "Fixes" }])
    })
})

describe("stageOf", () => {
    it("puts every state ahead of In Review before the review, whatever its kind", () => {
        expect(stageOf(inProgress, team)).toBe("beforeReview")
        expect(stageOf(changesRequested, team)).toBe("beforeReview")
        expect(stageOf(readyForReview, team)).toBe("beforeReview")
    })

    it("tells In Review from the states after it", () => {
        expect(stageOf(inReview, team)).toBe("inReview")
        expect(stageOf(readyToMerge, team)).toBe("afterReview")
    })

    it("sets a cancelled ticket apart", () => {
        expect(stageOf(closed, team)).toBe("closed")
    })

    it("has nothing to say for a team without an In Review state", () => {
        expect(stageOf(inProgress, [inProgress, closed])).toBe("unknown")
    })
})

describe("canMove", () => {
    const ticket = (stage: Ticket["stage"]): Ticket => ({
        identifier: "ENG-1",
        title: "A ticket",
        url: "https://linear.app/team/issue/ENG-1",
        stateName: "A state",
        stateColor: "#000000",
        stage,
    })

    it("offers In Review only from before it, and Ready to Merge up to and from In Review", () => {
        expect(canMove(ticket("beforeReview"), "inReview")).toBe(true)
        expect(canMove(ticket("inReview"), "inReview")).toBe(false)
        expect(canMove(ticket("beforeReview"), "readyToMerge")).toBe(true)
        expect(canMove(ticket("inReview"), "readyToMerge")).toBe(true)
        expect(canMove(ticket("afterReview"), "readyToMerge")).toBe(false)
        expect(canMove(ticket("closed"), "readyToMerge")).toBe(false)
    })
})
