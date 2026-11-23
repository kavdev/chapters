import { describe, expect, it } from "vitest"

import { countNeeds, groupProject, reviewNeedOf, waitsOnReviewer, type Project, type ProjectTicket } from "./project"
import type { TicketStage } from "./ticket"

function ticket(
    identifier: string,
    stateName: string,
    stage: TicketStage,
    stateRank: [number, number],
    milestoneId: string | null,
): ProjectTicket {
    return {
        identifier,
        title: identifier,
        url: "",
        stateName,
        stateColor: "#000000",
        stateRank,
        stage,
        milestoneId,
        assignee: null,
        pullRequests: [],
    }
}

const inProgress = ticket("ENG-1", "In Progress", "beforeReview", [3, 1], "first")
const readyForReview = ticket("ENG-2", "Ready for Review", "beforeReview", [4, -30], "first")
const inReview = ticket("ENG-3", "In Review", "inReview", [4, -20], "first")
const readyToMerge = ticket("ENG-4", "Ready to Merge", "afterReview", [4, -10], "first")
const merged = ticket("ENG-5", "Merged", "afterReview", [4, -5], "first")
const loose = ticket("ENG-6", "Merged", "afterReview", [4, -5], null)
const later = ticket("ENG-7", "Ready for Review", "beforeReview", [4, -30], "second")

const project: Project = {
    id: "project",
    name: "Filters",
    url: "",
    color: null,
    icon: null,
    milestones: [
        { id: "second", name: "Second", sortOrder: 20 },
        { id: "first", name: "First", sortOrder: 10 },
        { id: "empty", name: "Empty", sortOrder: 30 },
    ],
    tickets: [merged, inProgress, readyToMerge, inReview, readyForReview, loose, later],
}

describe("reviewNeedOf", () => {
    it("tells the three review states from work not handed over and from what is past", () => {
        expect(reviewNeedOf(inProgress)).toBe("notReady")
        expect(reviewNeedOf(readyForReview)).toBe("readyForReview")
        expect(reviewNeedOf(inReview)).toBe("inReview")
        expect(reviewNeedOf(readyToMerge)).toBe("readyToMerge")
        expect(reviewNeedOf(merged)).toBe("past")
    })

    it("counts the three review states as waiting on the reviewer", () => {
        expect([inProgress, readyForReview, inReview, readyToMerge, merged].map(waitsOnReviewer)).toEqual([
            false,
            true,
            true,
            true,
            false,
        ])
    })
})

describe("groupProject", () => {
    const groups = groupProject(project)

    it("puts milestones in the project's order, leaves out empty ones, and ends with tickets in none", () => {
        expect(groups.map((group) => group.name)).toEqual(["First", "Second", "No milestone"])
    })

    it("puts the statuses a reviewer acts on first, then work not ready, then what is past", () => {
        expect(groups[0]?.statuses.map((status) => status.stateName)).toEqual([
            "Ready for Review",
            "In Review",
            "Ready to Merge",
            "In Progress",
            "Merged",
        ])
    })
})

describe("countNeeds", () => {
    it("counts tickets by what they ask of a reviewer", () => {
        expect(countNeeds(project.tickets)).toEqual({
            notReady: 1,
            readyForReview: 2,
            inReview: 1,
            readyToMerge: 1,
            past: 2,
        })
    })
})
